'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { CraftComparisonSlider } from '@/components/showbible/CraftComparisonSlider';
import { SafeImage } from '@/components/ui/SafeImage';
import {
  readLocalCraftComparisons,
  writeLocalCraftComparisons,
} from '@/lib/storage/finishing-storage';
import {
  CRAFT_MODIFICATION_CATEGORIES,
  type CraftComparisonCreatePayload,
  type CraftModificationCategory,
  type CraftProofManagerProps,
  type SeriesCraftComparison,
} from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

interface CraftComparisonApiResponse {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0008Required?: boolean;
  comparison?: unknown;
  data?: unknown;
  item?: unknown;
  error?: string;
}

const SAMPLE_CRAFT_COMPARISON: SeriesCraftComparison = {
  id: 'sample-craft-preview',
  series_id: 'sample',
  episode_number: 1,
  shot_number: 2,
  title: 'Sample: Rain Alley Relight & Wire Removal',
  raw_gen_image_url: 'https://i.ytimg.com/vi/eRsGyueVLvQ/1.jpg',
  crafted_final_image_url: 'https://i.ytimg.com/vi/eRsGyueVLvQ/hqdefault.jpg',
  craft_categories: [
    'Inpainting & Cleanup',
    'Relighting & Color Grade',
    'Compositing & VFX',
  ],
  human_delta_note:
    'Sample preview: hand-painted rain reflections, rotoscoped foreground coat edges, and Kodak 2383 halation look match.',
  manual_minutes_logged: 65,
  model_used: 'Kling 1.6 Pro + Resolve 19',
  sort_order: 0,
  created_at: '2026-12-18T00:00:00.000Z',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeReturnedComparison(
  raw: unknown,
  fallback: CraftComparisonCreatePayload,
  sortOrder: number
): SeriesCraftComparison {
  const now = new Date().toISOString();
  if (!isRecord(raw)) {
    return {
      id: `local-craft-${crypto.randomUUID()}`,
      series_id: fallback.seriesId,
      episode_number: fallback.episodeNumber,
      shot_number: fallback.shotNumber,
      title: fallback.title,
      raw_gen_image_url: fallback.rawGenImageUrl,
      crafted_final_image_url: fallback.craftedFinalImageUrl,
      craft_categories: [...fallback.craftCategories],
      human_delta_note: fallback.humanDeltaNote,
      manual_minutes_logged: fallback.manualMinutesLogged,
      model_used: fallback.modelUsed,
      sort_order: sortOrder,
      created_at: now,
    };
  }

  const epNum = Number(raw.episode_number ?? fallback.episodeNumber);
  const shotRaw = raw.shot_number ?? fallback.shotNumber;
  const shotNum =
    shotRaw === null || shotRaw === undefined
      ? null
      : Number(shotRaw);
  const minutesNum = Number(
    raw.manual_minutes_logged ?? fallback.manualMinutesLogged
  );

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `local-craft-${crypto.randomUUID()}`,
    series_id:
      typeof raw.series_id === 'string' && raw.series_id.trim()
        ? raw.series_id.trim()
        : fallback.seriesId,
    episode_number:
      Number.isFinite(epNum) && epNum >= 1
        ? Math.round(epNum)
        : fallback.episodeNumber,
    shot_number:
      shotNum !== null && Number.isFinite(shotNum) && shotNum >= 1
        ? Math.round(shotNum)
        : null,
    title:
      typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : fallback.title,
    raw_gen_image_url:
      typeof raw.raw_gen_image_url === 'string' && raw.raw_gen_image_url.trim()
        ? raw.raw_gen_image_url.trim()
        : fallback.rawGenImageUrl,
    crafted_final_image_url:
      typeof raw.crafted_final_image_url === 'string' &&
      raw.crafted_final_image_url.trim()
        ? raw.crafted_final_image_url.trim()
        : fallback.craftedFinalImageUrl,
    craft_categories: Array.isArray(raw.craft_categories)
      ? raw.craft_categories.filter(
          (cat): cat is string => typeof cat === 'string' && cat.trim().length > 0
        )
      : [...fallback.craftCategories],
    human_delta_note:
      typeof raw.human_delta_note === 'string'
        ? raw.human_delta_note
        : fallback.humanDeltaNote,
    manual_minutes_logged:
      Number.isFinite(minutesNum) && minutesNum >= 1 && minutesNum <= 2000
        ? Math.round(minutesNum)
        : fallback.manualMinutesLogged,
    model_used:
      typeof raw.model_used === 'string' && raw.model_used.trim()
        ? raw.model_used.trim()
        : fallback.modelUsed,
    sort_order:
      typeof raw.sort_order === 'number' && Number.isFinite(raw.sort_order)
        ? Math.round(raw.sort_order)
        : sortOrder,
    created_at:
      typeof raw.created_at === 'string' && raw.created_at.trim()
        ? raw.created_at.trim()
        : now,
  };
}

export function CraftProofManager({
  seriesId,
  episodesCount,
  activeEpisodeNumber,
  shots,
  comparisons,
  canManageCraftProof,
  onComparisonsChange,
}: CraftProofManagerProps) {
  const safeInitialEp = Math.max(1, Math.round(activeEpisodeNumber || 1));

  const [episodeNumberInput, setEpisodeNumberInput] = useState<string>(
    String(safeInitialEp)
  );
  const [selectedShotCardId, setSelectedShotCardId] = useState<string>('');
  const [shotNumberInput, setShotNumberInput] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [rawGenImageUrl, setRawGenImageUrl] = useState<string>('');
  const [craftedFinalImageUrl, setCraftedFinalImageUrl] = useState<string>('');
  const [modelUsed, setModelUsed] = useState<string>('Multi-Model Pipeline');
  const [craftCategories, setCraftCategories] = useState<
    CraftModificationCategory[]
  >(['Relighting & Color Grade']);
  const [manualMinutesInput, setManualMinutesInput] = useState<string>('45');
  const [humanDeltaNote, setHumanDeltaNote] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const hydratedLocalSeriesRef = useRef<string | null>(null);
  const prevActiveEpisodeRef = useRef<number>(safeInitialEp);

  useEffect(() => {
    if (!seriesId || hydratedLocalSeriesRef.current === seriesId) return;
    hydratedLocalSeriesRef.current = seriesId;
    if (comparisons.length > 0) return;

    const localComparisons = readLocalCraftComparisons(seriesId);
    if (localComparisons.length > 0) {
      onComparisonsChange(localComparisons);
    }
  }, [seriesId, comparisons.length, onComparisonsChange]);

  useEffect(() => {
    const nextEp = Math.max(1, Math.round(activeEpisodeNumber || 1));
    if (prevActiveEpisodeRef.current !== nextEp) {
      prevActiveEpisodeRef.current = nextEp;
      setEpisodeNumberInput(String(nextEp));
    }
  }, [activeEpisodeNumber]);

  const sortedShots = useMemo(
    () => [...shots].sort((a, b) => a.shot_number - b.shot_number),
    [shots]
  );

  const parsedEpisodeNumber = useMemo(() => {
    const n = Number.parseInt(episodeNumberInput, 10);
    return Number.isInteger(n) && n >= 1 ? n : safeInitialEp;
  }, [episodeNumberInput, safeInitialEp]);

  const parsedShotNumber = useMemo(() => {
    const trimmed = shotNumberInput.trim();
    if (!trimmed) return null;
    const n = Number.parseInt(trimmed, 10);
    return Number.isInteger(n) && n >= 1 ? n : null;
  }, [shotNumberInput]);

  const parsedManualMinutes = useMemo(() => {
    const n = Number.parseInt(manualMinutesInput, 10);
    if (!Number.isInteger(n)) return 45;
    return Math.min(2000, Math.max(1, n));
  }, [manualMinutesInput]);

  const draftPreviewComparison = useMemo<SeriesCraftComparison>(
    () => ({
      id: 'draft-craft-preview',
      series_id: seriesId,
      episode_number: parsedEpisodeNumber,
      shot_number: parsedShotNumber,
      title: title.trim() || 'Live Preview: Raw AI Base vs. Human Crafted Final',
      raw_gen_image_url: rawGenImageUrl.trim(),
      crafted_final_image_url: craftedFinalImageUrl.trim(),
      craft_categories:
        craftCategories.length > 0
          ? craftCategories
          : ['Relighting & Color Grade'],
      human_delta_note:
        humanDeltaNote.trim() ||
        'Describe your human painting, masking, VFX compositing, or color grading pass here.',
      manual_minutes_logged: parsedManualMinutes,
      model_used: modelUsed.trim() || 'Multi-Model Pipeline',
      sort_order: comparisons.length,
      created_at: '2026-12-18T00:00:00.000Z',
    }),
    [
      seriesId,
      parsedEpisodeNumber,
      parsedShotNumber,
      title,
      rawGenImageUrl,
      craftedFinalImageUrl,
      craftCategories,
      humanDeltaNote,
      parsedManualMinutes,
      modelUsed,
      comparisons.length,
    ]
  );

  const totalCraftMinutes = useMemo(
    () =>
      comparisons.reduce(
        (sum, item) =>
          sum +
          (Number.isFinite(item.manual_minutes_logged)
            ? Math.max(0, Math.round(item.manual_minutes_logged))
            : 0),
        0
      ),
    [comparisons]
  );

  const handleSelectShotCard = (shotId: string) => {
    setSelectedShotCardId(shotId);
    setErrorMessage(null);
    if (!shotId) return;

    const matchedShot = sortedShots.find((shot) => shot.id === shotId);
    if (!matchedShot) return;

    setShotNumberInput(String(matchedShot.shot_number));
    if (matchedShot.first_frame_url?.trim()) {
      setRawGenImageUrl(matchedShot.first_frame_url.trim());
    }
    if (matchedShot.target_model?.trim()) {
      setModelUsed(matchedShot.target_model.trim());
    }
    if (!title.trim()) {
      const sluglinePart = matchedShot.scene_slugline?.trim();
      setTitle(
        sluglinePart
          ? `Shot ${String(matchedShot.shot_number).padStart(2, '0')} — ${sluglinePart}`
          : `Shot ${String(matchedShot.shot_number).padStart(2, '0')} Craft Proof`
      );
    }
    if (!humanDeltaNote.trim() && matchedShot.human_craft_note?.trim()) {
      setHumanDeltaNote(matchedShot.human_craft_note.trim());
    }
  };

  const toggleCategory = (category: CraftModificationCategory) => {
    setErrorMessage(null);
    setCraftCategories((prev) =>
      prev.includes(category)
        ? prev.filter((item) => item !== category)
        : [...prev, category]
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManageCraftProof || isSubmitting) return;

    setErrorMessage(null);
    setStatusNotice(null);

    const cleanTitle = title.trim();
    const cleanRawUrl = rawGenImageUrl.trim();
    const cleanCraftedUrl = craftedFinalImageUrl.trim();
    const cleanDelta = humanDeltaNote.trim();
    const cleanModel = modelUsed.trim() || 'Multi-Model Pipeline';
    const epNum = Number.parseInt(episodeNumberInput, 10);
    const minutesNum = Number.parseInt(manualMinutesInput, 10);

    if (!Number.isInteger(epNum) || epNum < 1 || epNum > 999) {
      setErrorMessage('Episode # must be a positive whole number (1 or greater).');
      return;
    }

    if (shotNumberInput.trim()) {
      const shotNumCheck = Number.parseInt(shotNumberInput.trim(), 10);
      if (!Number.isInteger(shotNumCheck) || shotNumCheck < 1 || shotNumCheck > 9999) {
        setErrorMessage('Shot # must be blank or a positive whole number.');
        return;
      }
    }

    if (cleanTitle.length < 2) {
      setErrorMessage('Enter a descriptive comparison title (at least 2 characters).');
      return;
    }

    if (!isSafeExternalHttpUrl(cleanRawUrl)) {
      setErrorMessage(
        'Raw AI Base Image URL must be a valid external http:// or https:// image link.'
      );
      return;
    }

    if (!isSafeExternalHttpUrl(cleanCraftedUrl)) {
      setErrorMessage(
        'Human Crafted Final Image URL must be a valid external http:// or https:// image link.'
      );
      return;
    }

    if (craftCategories.length === 0) {
      setErrorMessage('Select at least one Human Craft Modification category.');
      return;
    }

    if (!Number.isInteger(minutesNum) || minutesNum < 1 || minutesNum > 2000) {
      setErrorMessage(
        'Manual Craft Minutes must be an integer between 1 and 2000.'
      );
      return;
    }

    const payload: CraftComparisonCreatePayload = {
      seriesId,
      episodeNumber: epNum,
      shotNumber: parsedShotNumber,
      title: cleanTitle,
      rawGenImageUrl: cleanRawUrl,
      craftedFinalImageUrl: cleanCraftedUrl,
      craftCategories: [...craftCategories],
      humanDeltaNote: cleanDelta,
      manualMinutesLogged: minutesNum,
      modelUsed: cleanModel,
    };

    const persistLocalFallback = (noticeText: string) => {
      const localItem = normalizeReturnedComparison(
        null,
        payload,
        comparisons.length
      );
      const nextList = [...comparisons, localItem];
      writeLocalCraftComparisons(seriesId, nextList);
      onComparisonsChange(nextList);
      setTitle('');
      setRawGenImageUrl('');
      setCraftedFinalImageUrl('');
      setHumanDeltaNote('');
      setSelectedShotCardId('');
      setShotNumberInput('');
      setStatusNotice(noticeText);
    };

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/forge/craft-comparisons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let data: CraftComparisonApiResponse | null = null;
      try {
        data = (await response.json()) as CraftComparisonApiResponse;
      } catch (parseErr) {
        console.warn('[CraftProofManager] non-JSON response on POST:', parseErr);
      }

      if (!response.ok) {
        if (response.status === 404 || response.status === 503) {
          persistLocalFallback(
            'Craft proof pair saved to this browser (waiting for Migration 0008 / API availability).'
          );
          return;
        }
        setErrorMessage(
          data?.error ||
            `Unable to save craft comparison (HTTP ${response.status}).`
        );
        return;
      }

      const rawItem = data?.comparison ?? data?.data ?? data?.item ?? null;
      const savedItem = normalizeReturnedComparison(
        rawItem,
        payload,
        comparisons.length
      );
      const nextList = [...comparisons, savedItem];

      if (
        data?.migration0008Required ||
        data?.persistedToServer === false ||
        savedItem.id.startsWith('local-')
      ) {
        writeLocalCraftComparisons(seriesId, nextList);
        setStatusNotice(
          'Saved to local browser Craft Proof storage (Migration 0008 pending on Supabase).'
        );
      } else {
        writeLocalCraftComparisons(seriesId, nextList);
        setStatusNotice(
          'Visual Authorship Proof pair saved to Show Bible & Provenance ledger.'
        );
      }

      onComparisonsChange(nextList);
      setTitle('');
      setRawGenImageUrl('');
      setCraftedFinalImageUrl('');
      setHumanDeltaNote('');
      setSelectedShotCardId('');
      setShotNumberInput('');
    } catch (err) {
      console.warn(
        '[CraftProofManager] POST /api/forge/craft-comparisons offline fallback:',
        err
      );
      persistLocalFallback(
        'Offline fallback active: Craft Proof pair saved safely in local browser storage.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteComparison = async (comparison: SeriesCraftComparison) => {
    if (!canManageCraftProof || deletingId) return;

    setErrorMessage(null);
    setStatusNotice(null);

    const removeLocally = (noticeText: string) => {
      const nextList = comparisons.filter((item) => item.id !== comparison.id);
      writeLocalCraftComparisons(seriesId, nextList);
      onComparisonsChange(nextList);
      setStatusNotice(noticeText);
    };

    if (comparison.id.startsWith('local-')) {
      removeLocally('Removed local Craft Proof pair.');
      return;
    }

    setDeletingId(comparison.id);
    try {
      const response = await fetch(
        `/api/forge/craft-comparisons?id=${encodeURIComponent(comparison.id)}&seriesId=${encodeURIComponent(seriesId)}`,
        { method: 'DELETE' }
      );

      let data: CraftComparisonApiResponse | null = null;
      try {
        data = (await response.json()) as CraftComparisonApiResponse;
      } catch (parseErr) {
        console.warn('[CraftProofManager] non-JSON response on DELETE:', parseErr);
      }

      if (!response.ok) {
        if (response.status === 404 || response.status === 503) {
          removeLocally(
            'Removed Craft Proof pair from workspace view (local fallback).'
          );
          return;
        }
        setErrorMessage(
          data?.error ||
            `Unable to delete craft comparison (HTTP ${response.status}).`
        );
        return;
      }

      removeLocally(
        data?.migration0008Required || data?.persistedToServer === false
          ? 'Removed Craft Proof pair from local storage.'
          : 'Removed Craft Proof pair from Provenance ledger.'
      );
    } catch (err) {
      console.warn(
        '[CraftProofManager] DELETE /api/forge/craft-comparisons offline fallback:',
        err
      );
      removeLocally('Removed Craft Proof pair from local workspace.');
    } finally {
      setDeletingId(null);
    }
  };

  const rawUrlValid = isSafeExternalHttpUrl(rawGenImageUrl);
  const craftedUrlValid = isSafeExternalHttpUrl(craftedFinalImageUrl);

  return (
    <section
      aria-label="Raw Gen vs. Human Craft Proof Manager"
      className="space-y-6 min-w-0"
    >
      {/* Header Summary Strip */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_4px_24px_rgba(25,24,23,0.04)] min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>USCO Visual Authorship Proof</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
                {comparisons.length} Pair{comparisons.length === 1 ? '' : 's'}{' '}
                Logged
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                <Clock className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
                <span>{totalCraftMinutes}m Manual Craft</span>
              </span>
            </div>
            <h3 className="font-serif text-xl font-medium tracking-[-0.01em] text-[#191817]">
              Raw Gen vs. Human Craft Comparison Vault
            </h3>
            <p className="text-xs leading-relaxed text-[#6E6A63] max-w-2xl">
              Pair raw AI base frames against your human-painted, rotoscoped, or
              color-graded final frames. Verified pairs publish directly into your
              Series Theater Provenance tab and printable USCO dossier.
            </p>
          </div>
        </div>
      </div>

      {/* Lv. 2 Artisan Maker Badge Unlock Banner (when !canManageCraftProof) */}
      {!canManageCraftProof ? (
        <div className="space-y-6 min-w-0">
          <div className="rounded-2xl border border-[#DCD9D0] bg-[#FFFFFF] p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-4 min-w-0">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]">
                  <Award className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                      <Lock className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
                      <span>Lv. 2 Artisan Maker Badge Required</span>
                    </span>
                    <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                      Visual Authorship Publishing
                    </span>
                  </div>
                  <h4 className="font-serif text-lg font-medium text-[#191817]">
                    Graduate to Lv. 2 Artisan to Publish Before/After Craft Sliders
                  </h4>
                  <p className="text-xs leading-relaxed text-[#6E6A63] max-w-2xl">
                    Apprentice filmmakers can inspect interactive craft proof sliders
                    below. Unlock your Lv. 2 Artisan Maker Badge by publishing a
                    complete reel or winning an Open-Canon Bounty to attach permanent
                    Raw vs. Crafted proof frames to your Show Bible.
                  </p>
                </div>
              </div>

              <Link
                href="/maker"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
              >
                <span>Unlock Lv. 2 Artisan in Maker Hub</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-serif text-lg font-medium text-[#191817]">
                {comparisons.length > 0
                  ? 'Existing Visual Authorship Pairs'
                  : 'Sample Interactive Comparison Preview'}
              </h4>
              <span className="rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-[11px] font-medium text-[#6E6A63]">
                Drag handle or use Arrow keys
              </span>
            </div>

            {comparisons.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
                {comparisons.map((item) => (
                  <CraftComparisonSlider key={item.id} comparison={item} />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
                <CraftComparisonSlider comparison={SAMPLE_CRAFT_COMPARISON} />
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Creator Editor Form + Live Interactive Preview */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 min-w-0">
            <form
              onSubmit={handleSubmit}
              className="xl:col-span-6 min-w-0 rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 space-y-4 shadow-[0_4px_24px_rgba(25,24,23,0.04)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DFD7] pb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Plus className="h-4 w-4 text-[#C84B31] shrink-0" aria-hidden="true" />
                  <h4 className="font-serif text-base sm:text-lg font-medium text-[#191817]">
                    Log Raw vs. Human Crafted Pair
                  </h4>
                </div>
                <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                  {Math.max(1, episodesCount)} Ep{Math.max(1, episodesCount) === 1 ? '' : 's'} in Series
                </span>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#FDF2EF] p-3 text-xs text-[#C84B31]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="font-medium leading-relaxed">{errorMessage}</span>
                </div>
              )}

              {statusNotice && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3 text-xs text-[#3B6E5C]"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="font-medium leading-relaxed">{statusNotice}</span>
                </div>
              )}

              {/* Episode # + Optional Shot Card Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                <label className="block space-y-1.5 min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Episode #
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    required
                    value={episodeNumberInput}
                    onChange={(e) => setEpisodeNumberInput(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5 min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Link Shot Card (Optional)
                  </span>
                  <select
                    value={selectedShotCardId}
                    onChange={(e) => handleSelectShotCard(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                  >
                    <option value="">Custom / Unlinked Shot</option>
                    {sortedShots.map((shot) => (
                      <option key={shot.id} value={shot.id}>
                        Shot {String(shot.shot_number).padStart(2, '0')} ·{' '}
                        {shot.scene_slugline?.trim() || shot.target_model}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Shot # + Manual Craft Minutes + Model */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
                <label className="block space-y-1.5 min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Shot # (Optional)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    placeholder="e.g. 4"
                    value={shotNumberInput}
                    onChange={(e) => setShotNumberInput(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-sm text-[#191817] tabular-nums placeholder:text-[#6E6A63]/65 focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5 min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Craft Minutes (1–2000)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    required
                    value={manualMinutesInput}
                    onChange={(e) => setManualMinutesInput(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5 min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Base AI Model
                  </span>
                  <input
                    type="text"
                    maxLength={100}
                    placeholder="Kling 1.6 Pro"
                    value={modelUsed}
                    onChange={(e) => setModelUsed(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-sm text-[#191817] placeholder:text-[#6E6A63]/65 focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              {/* Title */}
              <label className="block space-y-1.5 min-w-0">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Comparison Title
                </span>
                <input
                  type="text"
                  required
                  maxLength={160}
                  placeholder="e.g. Rain Alley Relight, Rotoscope & Wire Cleanup"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-sm text-[#191817] placeholder:text-[#6E6A63]/65 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              {/* Raw vs Crafted Image URLs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                <label className="block space-y-1.5 min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Raw AI Base Image URL
                  </span>
                  <input
                    type="url"
                    required
                    placeholder="https://..."
                    value={rawGenImageUrl}
                    onChange={(e) => setRawGenImageUrl(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-sm text-[#191817] placeholder:text-[#6E6A63]/65 focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5 min-w-0">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Human Crafted Final Image URL
                  </span>
                  <input
                    type="url"
                    required
                    placeholder="https://..."
                    value={craftedFinalImageUrl}
                    onChange={(e) => setCraftedFinalImageUrl(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-sm text-[#191817] placeholder:text-[#6E6A63]/65 focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              {/* Multi-Select Craft Modification Categories */}
              <div className="space-y-2 min-w-0">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Human Craft Modification Categories
                </span>
                <div className="flex flex-wrap gap-2 min-w-0">
                  {CRAFT_MODIFICATION_CATEGORIES.map((category) => {
                    const active = craftCategories.includes(category);
                    return (
                      <button
                        key={category}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleCategory(category)}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        {active ? (
                          <Check className="h-3.5 w-3.5 text-[#FAF9F6]" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                        )}
                        <span>{category}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Human Authorship Delta Note */}
              <label className="block space-y-1.5 min-w-0">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Human Authorship Delta Note
                </span>
                <textarea
                  rows={3}
                  maxLength={1000}
                  placeholder="Document manual rotoscoping, overpainting, object removal, custom LUT nodes, and sound/compositing decisions..."
                  value={humanDeltaNote}
                  onChange={(e) => setHumanDeltaNote(e.target.value)}
                  className="w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-sm leading-relaxed text-[#191817] placeholder:text-[#6E6A63]/65 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-[#6E6A63]">
                  Validates external HTTPS image URLs (zero raw video blobs).
                </span>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-50 transition-colors"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Saving Craft Proof…</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      <span>Save Visual Craft Pair</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Live Side-by-Side & Interactive Slider Preview */}
            <div className="xl:col-span-6 min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Layers className="h-4 w-4 text-[#C84B31] shrink-0" aria-hidden="true" />
                  <h4 className="font-serif text-base sm:text-lg font-medium text-[#191817]">
                    Live Before / After Preview
                  </h4>
                </div>
                <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                  Interactive Draft
                </span>
              </div>

              {/* Side-by-Side Source Frame Check */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                <div className="rounded-xl border border-[#E2DFD7] bg-white p-2.5 space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                      Raw AI Base
                    </span>
                    <span
                      className={`text-[10px] font-semibold ${
                        rawUrlValid ? 'text-[#3B6E5C]' : 'text-[#6E6A63]'
                      }`}
                    >
                      {rawUrlValid ? 'URL Valid' : 'Awaiting URL'}
                    </span>
                  </div>
                  <div className="aspect-video w-full overflow-hidden rounded-lg bg-[#161514]">
                    <SafeImage
                      src={rawGenImageUrl}
                      alt="Raw AI base frame thumbnail preview"
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center gap-1.5 px-2 text-center text-[11px] text-[#FAF9F6]/65">
                          <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Paste Raw Base URL</span>
                        </div>
                      }
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-[#E2DFD7] bg-white p-2.5 space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#3B6E5C]">
                      Human Crafted Final
                    </span>
                    <span
                      className={`text-[10px] font-semibold ${
                        craftedUrlValid ? 'text-[#3B6E5C]' : 'text-[#6E6A63]'
                      }`}
                    >
                      {craftedUrlValid ? 'URL Valid' : 'Awaiting URL'}
                    </span>
                  </div>
                  <div className="aspect-video w-full overflow-hidden rounded-lg bg-[#161514]">
                    <SafeImage
                      src={craftedFinalImageUrl}
                      alt="Human crafted final frame thumbnail preview"
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center gap-1.5 px-2 text-center text-[11px] text-[#FAF9F6]/65">
                          <ImageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Paste Crafted Final URL</span>
                        </div>
                      }
                    />
                  </div>
                </div>
              </div>

              <CraftComparisonSlider comparison={draftPreviewComparison} />
            </div>
          </div>

          {/* Saved Comparisons List */}
          <div className="space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-serif text-lg font-medium text-[#191817]">
                Published &amp; Saved Comparison Pairs
              </h4>
              <span className="text-xs text-[#6E6A63] tabular-nums">
                {comparisons.length} saved pair{comparisons.length === 1 ? '' : 's'}
              </span>
            </div>

            {comparisons.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#F1EFEA] p-8 text-center space-y-2">
                <p className="font-serif text-base font-medium text-[#191817]">
                  No Raw Gen vs. Human Craft pairs logged yet
                </p>
                <p className="text-xs text-[#6E6A63] max-w-lg mx-auto">
                  Select any Shot Card above (or paste custom Raw &amp; Crafted
                  frame URLs) to prove human authorship in your Show Bible.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
                {comparisons.map((item) => {
                  const isLocalOnly = item.id.startsWith('local-');
                  const isDeleting = deletingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="space-y-2 min-w-0"
                    >
                      <CraftComparisonSlider comparison={item} />
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            isLocalOnly
                              ? 'border-[#DCD9D0] bg-[#ECE9E1] text-[#6E6A63]'
                              : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                          }`}
                        >
                          {isLocalOnly
                            ? 'Local Browser Fallback'
                            : 'Synced to Provenance Ledger'}
                        </span>

                        <button
                          type="button"
                          disabled={isDeleting || Boolean(deletingId)}
                          onClick={() => void handleDeleteComparison(item)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-semibold text-[#C84B31] hover:bg-[#FDF2EF] disabled:opacity-50 transition-colors"
                        >
                          {isDeleting ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{isDeleting ? 'Removing…' : 'Remove'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export default CraftProofManager;
