'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  Download,
  Eye,
  Film,
  Frame,
  Loader2,
  Lock,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
} from 'lucide-react';
import { TierUnlockCard } from '@/components/shared/TierUnlockCard';
import {
  calculateEpisodeAssembleSparkCost,
  extractMasterSha256Entries,
  mapLookIdToWorkerLut,
  mapRoomToneIdToWorkerPreset,
  resolveWorkerLookMapping,
  shouldEnableWorkerGrain,
  upsertMasterSha256InNotes,
  type AssembleJobStatus,
  type AssembleResolution,
  type EpisodeRenderJobSummary,
} from '@/lib/forge/ffmpeg-worker-pricing';
import {
  buildFinishingLookSummaryText,
  clampLutParameters,
  computeEffectiveShotDuration,
  computeLookCssFilter,
  FINISHING_LOOK_PRESETS,
  LOOK_PRESET_MAP,
  ROOM_TONE_PRESETS,
} from '@/lib/forge/finishing-look-engine';
import {
  resolveTakeProxyRequest,
  selectPrimaryTakeForShot,
} from '@/lib/forge/gemini-media-preview-cache';
import {
  exportEpisodeToCmx3600Edl,
  exportEpisodeToOpenTimelineIO,
  exportEpisodeToPremiereResolveXml,
  formatSmpteTimecode,
} from '@/lib/forge/nle-exporter';
import {
  ODIN_LYRIA_CLIP_SPARK_COST,
  ODIN_LYRIA_FULL_SPARK_COST,
  ODIN_MAX_UPLOAD_AUDIO_BYTES,
  ODIN_OST_PRESETS,
  type OdinLyriaModelSlug,
  type OdinOstPreset,
} from '@/lib/forge/odin-audio-studio';
import { selectPostProductionGuidanceRunes } from '@/lib/forge/odin-directory-guardrails';
import {
  useForgeTakeMedia,
  useShotPosterUrl,
} from '@/lib/forge/use-forge-take-media';
import { getByokHeaderForProvider } from '@/lib/storage/byok-vault';
import type { AspectRatio } from '@/lib/types/database.types';
import type { ForgeShotCard } from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeShotTake,
  SequenceBeatTimecode,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  FinishingAudioPolicy,
  FinishingFps,
  FinishingTimelineRoomProps,
  ForgeFinishingProfile,
  ImpactFlashMarker,
  LookPresetSlug,
  LutGradeParameters,
  NleExportArtifact,
  NleExportFormat,
  RoomTonePresetSlug,
  ShotEditDecision,
  ShotTransitionKind,
  SilenceGateWindow,
  SpotFoleyCue,
  SpotFoleyPresetSlug,
} from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface RoomToneAudioEngine {
  ctx: AudioContext;
  source: AudioBufferSourceNode;
  lfo: OscillatorNode | null;
  lfoGain: GainNode | null;
  filter: BiquadFilterNode;
  masterGain: GainNode;
}

interface TimelineShotSlot {
  shot: ForgeShotCard;
  index: number;
  decision: ShotEditDecision | null;
  rawDuration: number;
  trimInSeconds: number;
  trimOutSeconds: number;
  effectiveDuration: number;
  startSec: number;
  endSec: number;
  jlOffsetSeconds: number;
  transition: ShotTransitionKind;
  annotationCount: number;
  posterUrl: string | null;
  winningTake: ForgeShotTake | null;
}

const ASPECT_RATIO_METRICS: Record<
  AspectRatio,
  { cssRatio: string; numeric: number }
> = {
  '2.35:1': { cssRatio: '2.35 / 1', numeric: 2.35 },
  '16:9': { cssRatio: '16 / 9', numeric: 16 / 9 },
  '4:3': { cssRatio: '4 / 3', numeric: 4 / 3 },
  '9:16': { cssRatio: '9 / 16', numeric: 9 / 16 },
  '1:1': { cssRatio: '1 / 1', numeric: 1 },
};

const TRANSITION_LABELS: Record<ShotTransitionKind, string> = {
  hard_cut: 'Hard Cut',
  match_cut: 'Match Cut',
  cross_dissolve: 'Cross Dissolve',
  dip_to_espresso: 'Dip to Espresso',
};

const TRANSITION_SHORT_LABELS: Record<ShotTransitionKind, string> = {
  hard_cut: 'Hard',
  match_cut: 'Match',
  cross_dissolve: 'Dissolve',
  dip_to_espresso: 'Dip',
};

const LUT_SLIDER_DEFS: ReadonlyArray<{
  key: keyof LutGradeParameters;
  label: string;
  min: number;
  max: number;
}> = [
  { key: 'contrast', label: 'Contrast', min: 75, max: 145 },
  { key: 'warmth', label: 'Warmth', min: 80, max: 130 },
  { key: 'saturation', label: 'Saturation', min: 40, max: 140 },
  { key: 'halation', label: 'Halation', min: 0, max: 50 },
  { key: 'grain', label: '35mm Grain', min: 0, max: 60 },
];

const FPS_OPTIONS: ReadonlyArray<FinishingFps> = [24, 25, 30];

const AUDIO_POLICY_OPTIONS: ReadonlyArray<{
  value: FinishingAudioPolicy;
  label: string;
  hint: string;
}> = [
  {
    value: 'preserve_native',
    label: 'Preserve Native',
    hint: 'Keep native clip audio; apply 15ms silence gates across mix.',
  },
  {
    value: 'foley_score_only',
    label: 'Foley + Score Only',
    hint: 'Mute native clip audio; play room tone, A3 score, and spot-Foley cues.',
  },
  {
    value: 'mute_bed_under_gates',
    label: 'Mute Bed Under Gates',
    hint: 'Keep native clip audio while gating A2/A3 beds inside silence windows.',
  },
];

const SPOT_FOLEY_CHIP_DEFS: ReadonlyArray<{
  preset: Exclude<SpotFoleyPresetSlug, 'custom_url'>;
  chipLabel: string;
  defaultLabel: string;
  defaultGainDb: number;
}> = [
  { preset: 'blink_pop', chipLabel: 'Blink', defaultLabel: 'Blink Pop', defaultGainDb: -4 },
  { preset: 'dry_cough', chipLabel: 'Cough', defaultLabel: 'Dry Cough', defaultGainDb: -3 },
  { preset: 'boxing_bell', chipLabel: 'Ring Bell', defaultLabel: 'Boxing Bell', defaultGainDb: -2 },
  { preset: 'sub_punch_crack', chipLabel: 'Sub Crack', defaultLabel: 'Sub Punch Crack', defaultGainDb: -1 },
];

const DRY_BRUSH_PAPER_SVG_URL =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">' +
      '<filter id="p"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="11" stitchTiles="stitch"/>' +
      '<feColorMatrix values="0 0 0 0 0.94  0 0 0 0 0.91  0 0 0 0 0.85  0 0 0 0.55 0"/></filter>' +
      '<rect width="240" height="240" filter="url(#p)"/>' +
      '<path d="M0 44H240M0 128H240M0 202H240M38 0V240M152 0V240" stroke="#191817" stroke-opacity="0.16" stroke-width="0.6"/>' +
      '</svg>'
  );

function createClientControlId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

function sanitizeTimelineBeats(raw: unknown): SequenceBeatTimecode[] {
  if (!Array.isArray(raw)) return [];
  const valid: SequenceBeatTimecode[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Partial<SequenceBeatTimecode>;
    const startSec = Number(rec.startSec);
    const endSec = Number(rec.endSec);
    const shotNumber = Number(rec.shotNumber);
    if (
      !Number.isFinite(startSec) ||
      !Number.isFinite(endSec) ||
      startSec < 0 ||
      endSec <= startSec ||
      !Number.isFinite(shotNumber)
    ) {
      continue;
    }
    valid.push({
      shotId: typeof rec.shotId === 'string' ? rec.shotId : '',
      shotNumber: Math.max(1, Math.round(shotNumber)),
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      durationSec: Number(
        (
          Number.isFinite(Number(rec.durationSec)) && Number(rec.durationSec) > 0
            ? Number(rec.durationSec)
            : endSec - startSec
        ).toFixed(2)
      ),
      beatRole: rec.beatRole ?? 'standard',
      ...(typeof rec.characterCode === 'string' && rec.characterCode.trim()
        ? { characterCode: rec.characterCode.trim() }
        : {}),
    });
  }
  return valid.sort((a, b) => a.startSec - b.startSec || a.shotNumber - b.shotNumber);
}

function computeSilenceGateInfo(
  playheadSec: number,
  windows: ReadonlyArray<SilenceGateWindow>
): { multiplier: number; activeWindow: SilenceGateWindow | null } {
  let multiplier = 1;
  let activeWindow: SilenceGateWindow | null = null;
  for (const win of windows) {
    if (!Number.isFinite(win.startSec) || !Number.isFinite(win.endSec) || win.endSec <= win.startSec) {
      continue;
    }
    if (playheadSec < win.startSec || playheadSec > win.endSec) {
      continue;
    }
    const span = win.endSec - win.startSec;
    const rawFadeSec = Math.max(0.005, (Number.isFinite(win.fadeMs) ? win.fadeMs : 15) / 1000);
    const fadeSec = Math.min(rawFadeSec, span * 0.45);
    let winMult = 0;
    if (fadeSec > 0 && playheadSec - win.startSec < fadeSec) {
      winMult = 1 - (playheadSec - win.startSec) / fadeSec;
    } else if (fadeSec > 0 && win.endSec - playheadSec < fadeSec) {
      winMult = 1 - (win.endSec - playheadSec) / fadeSec;
    }
    if (winMult < multiplier) {
      multiplier = Math.max(0, Math.min(1, winMult));
      activeWindow = win;
    }
  }
  return { multiplier, activeWindow };
}

function resolveActiveImpactFlash(
  playheadSec: number,
  markers: ReadonlyArray<ImpactFlashMarker>,
  fps: FinishingFps
): ImpactFlashMarker | null {
  for (const marker of markers) {
    const durationSec = Math.max(0.083, marker.durationFrames / fps);
    if (playheadSec >= marker.atSec && playheadSec <= marker.atSec + durationSec) {
      return marker;
    }
  }
  return null;
}

function synthesizeSpotFoleyCue(
  ctx: AudioContext,
  preset: SpotFoleyPresetSlug,
  gainDb: number
): void {
  const now = ctx.currentTime;
  const level = Math.max(0.05, Math.min(1, Math.pow(10, Math.max(-30, Math.min(6, gainDb)) / 20) * 0.7));

  if (preset === 'blink_pop') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.065);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level * 0.55, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
    return;
  }

  if (preset === 'dry_cough') {
    const buffer = createPinkBrownNoiseBuffer(ctx, 0.35);
    for (const offset of [0, 0.11]) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(offset === 0 ? 920 : 1280, now + offset);
      bp.Q.value = 1.8;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(level * 0.85, now + offset + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + offset + 0.085);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start(now + offset);
      src.stop(now + offset + 0.1);
    }
    return;
  }

  if (preset === 'boxing_bell') {
    const freqs = [1180, 2490, 3720];
    freqs.forEach((hz, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(hz, now);
      const amp = level * (idx === 0 ? 0.42 : idx === 1 ? 0.22 : 0.12);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 1.15 - idx * 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.2);
    });
    return;
  }

  if (preset === 'sub_punch_crack') {
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(level * 0.95, now + 0.008);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.28);

    const crackSrc = ctx.createBufferSource();
    crackSrc.buffer = createPinkBrownNoiseBuffer(ctx, 0.12);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1600, now);
    const crackGain = ctx.createGain();
    crackGain.gain.setValueAtTime(0.001, now);
    crackGain.gain.linearRampToValueAtTime(level * 0.7, now + 0.004);
    crackGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.045);
    crackSrc.connect(hp);
    hp.connect(crackGain);
    crackGain.connect(ctx.destination);
    crackSrc.start(now);
    crackSrc.stop(now + 0.055);
  }
}

const ANIME_LOOK_PRESETS = FINISHING_LOOK_PRESETS.filter(
  (preset) => preset.group === 'anime_25d'
);
const CINEMA_LOOK_PRESETS = FINISHING_LOOK_PRESETS.filter(
  (preset) => preset.group === 'cinema_film'
);

const MIN_MUSIC_DB = -28;
const MAX_MUSIC_DB = -6;
const DEFAULT_MUSIC_DB = -14;
const AUTO_DUCK_DELTA_DB = -10;
const DEFAULT_BROADCAST_MIX_TARGETS =
  '-14 dB A3 bed · -10 dB speech ducking · -0.3s J-cut lead · -16 LUFS web ceiling';
const LYRIA_POLL_INTERVAL_MS = 3500;
const LYRIA_MAX_POLLS = 60;
const ALLOWED_MUSIC_EXT_RE = /\.(mp3|wav|ogg)$/i;
const ALLOWED_MUSIC_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
]);

interface LyriaPollJobState {
  interactionId: string;
  seriesId: string;
  episodeNumber: number;
  episodePlanId: string;
  title: string;
  lyriaModel: OdinLyriaModelSlug;
  holdId: string | null;
}

const SAFE_AUDIO_DATA_URL_RE =
  /^data:audio\/(?:wav|x-wav|mpeg|mp3|ogg);base64,[A-Za-z0-9+/=]+$/;
const MAX_AUDIO_DATA_URL_CHARS = 22_000_000;

function isValidSafeAudioDataUrl(raw: string | null | undefined): boolean {
  const trimmed = raw?.trim() ?? '';
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_AUDIO_DATA_URL_CHARS &&
    SAFE_AUDIO_DATA_URL_RE.test(trimmed)
  );
}

interface ParsedMusicApiResponse {
  status: string;
  interactionId: string | null;
  holdId: string | null;
  trackUrl: string | null;
  ephemeralDataUrl: string | null;
  title: string | null;
  errorMessage: string | null;
  billingMode: string | null;
}

function clampMusicVolumeDb(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_MUSIC_DB;
  }
  return Math.min(MAX_MUSIC_DB, Math.max(MIN_MUSIC_DB, Math.round(raw)));
}

function dbToLinearGain(db: number): number {
  if (!Number.isFinite(db)) return 0.2;
  return Math.max(0, Math.min(1, Math.pow(10, db / 20)));
}

function isShotTtsLocked(shot: ForgeShotCard): boolean {
  return Boolean(
    shot.dialogue_audio_mode !== 'native_video' &&
      isSafeExternalHttpUrl(shot.override_dialogue_audio_url)
  );
}

function readFirstNonEmptyString(
  record: Record<string, unknown>,
  keys: ReadonlyArray<string>
): string | null {
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function parseMusicApiResponse(payload: unknown): ParsedMusicApiResponse {
  if (!isPlainRecord(payload)) {
    return {
      status: '',
      interactionId: null,
      holdId: null,
      trackUrl: null,
      ephemeralDataUrl: null,
      title: null,
      errorMessage: null,
      billingMode: null,
    };
  }
  const nestedAsset = isPlainRecord(payload.asset) ? payload.asset : null;
  const nestedMusic = isPlainRecord(payload.music) ? payload.music : null;
  const sources: Record<string, unknown>[] = [payload];
  if (nestedAsset) sources.push(nestedAsset);
  if (nestedMusic) sources.push(nestedMusic);

  let trackUrl: string | null = null;
  let interactionId: string | null = null;
  let holdId: string | null = null;
  let title: string | null = null;
  let billingMode: string | null = null;
  for (const src of sources) {
    if (!trackUrl) {
      trackUrl = readFirstNonEmptyString(src, [
        'musicTrackUrl',
        'music_track_url',
        'audioUrl',
        'audio_url',
        'publicUrl',
        'public_url',
        'url',
      ]);
    }
    if (!interactionId) {
      interactionId = readFirstNonEmptyString(src, [
        'interactionId',
        'interaction_id',
        'musicInteractionId',
        'music_interaction_id',
        'external_interaction_id',
      ]);
    }
    if (!holdId) {
      holdId = readFirstNonEmptyString(src, ['holdId', 'hold_id']);
    }
    if (!title) {
      title = readFirstNonEmptyString(src, ['musicTitle', 'music_title', 'title']);
    }
    if (!billingMode) {
      billingMode = readFirstNonEmptyString(src, ['billingMode', 'billing_mode']);
    }
  }

  const rawStatus = readFirstNonEmptyString(payload, ['status']) ?? '';
  const errorMessage = readFirstNonEmptyString(payload, ['error', 'message']);

  return {
    status: rawStatus.toLowerCase(),
    interactionId,
    holdId,
    trackUrl: trackUrl && isSafeExternalHttpUrl(trackUrl) ? trackUrl : null,
    ephemeralDataUrl:
      trackUrl && isValidSafeAudioDataUrl(trackUrl) ? trackUrl : null,
    title,
    errorMessage,
    billingMode,
  };
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.warn('[FinishingTimelineRoom] navigator.clipboard failed:', err);
    }
  }
  if (typeof document === 'undefined') return false;

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch (err) {
    console.warn('[FinishingTimelineRoom] Fallback clipboard copy failed:', err);
    return false;
  }
}

function resolveShotPosterUrl(
  shot: ForgeShotCard,
  takesForShot: ForgeShotTake[]
): { posterUrl: string | null; winningTake: ForgeShotTake | null } {
  const winningTake =
    selectPrimaryTakeForShot(takesForShot) ??
    takesForShot.find((t) => t.is_winning_take) ??
    takesForShot[0] ??
    null;

  if (isSafeExternalHttpUrl(shot.first_frame_url)) {
    return { posterUrl: shot.first_frame_url!.trim(), winningTake };
  }
  if (isSafeExternalHttpUrl(shot.last_frame_url)) {
    return { posterUrl: shot.last_frame_url!.trim(), winningTake };
  }
  if (
    winningTake &&
    winningTake.embed_provider === 'youtube' &&
    winningTake.embed_external_id
  ) {
    return {
      posterUrl: `https://i.ytimg.com/vi/${encodeURIComponent(
        winningTake.embed_external_id
      )}/hqdefault.jpg`,
      winningTake,
    };
  }
  return { posterUrl: null, winningTake };
}

interface V1PictureTrackClipProps {
  slot: TimelineShotSlot;
  safeTotalDuration: number;
  isSelected: boolean;
  onSeek: (startSec: number, shotId: string) => void;
}

function V1PictureTrackClip({
  slot,
  safeTotalDuration,
  isSelected,
  onSeek,
}: V1PictureTrackClipProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const clipPosterUrl = useShotPosterUrl(
    slot.shot.id,
    slot.posterUrl,
    slot.winningTake?.id ?? null
  );
  const showThumb = Boolean(clipPosterUrl && !thumbFailed);
  const leftPct = (slot.startSec / safeTotalDuration) * 100;
  const widthPct = (slot.effectiveDuration / safeTotalDuration) * 100;

  return (
    <button
      type="button"
      onClick={() => onSeek(slot.startSec, slot.shot.id)}
      style={{
        left: `${leftPct}%`,
        width: `${Math.max(2, widthPct)}%`,
      }}
      className={`absolute top-1.5 bottom-1.5 flex min-h-[44px] min-w-[56px] flex-col justify-between overflow-hidden rounded-lg border px-2 py-1.5 text-left transition-colors ${
        showThumb
          ? isSelected
            ? 'border-[#C84B31] bg-[#161514] text-[#FAF9F6] z-[5]'
            : 'border-[#191817]/30 bg-[#161514] text-[#FAF9F6] hover:border-[#C84B31]'
          : isSelected
            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6] z-[5]'
            : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
      }`}
    >
      {showThumb && clipPosterUrl && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={clipPosterUrl}
            alt=""
            aria-hidden="true"
            loading="lazy"
            onError={() => setThumbFailed(true)}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-85"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161514]/88 via-[#161514]/35 to-[#161514]/45"
          />
        </>
      )}
      <div className="relative z-10 flex items-center justify-between gap-1 text-[11px] font-semibold tabular-nums">
        <span className="truncate">
          Sh.{String(slot.shot.shot_number).padStart(2, '0')}
        </span>
        <span className="shrink-0">
          {slot.effectiveDuration.toFixed(1)}s
        </span>
      </div>
      <div
        className={`relative z-10 flex items-center justify-between gap-1 text-[10px] ${
          showThumb || isSelected ? 'text-[#FAF9F6]/85' : 'text-[#57534E]'
        }`}
      >
        <span className="truncate">
          {TRANSITION_SHORT_LABELS[slot.transition]}
        </span>
        {slot.annotationCount > 0 && (
          <span className="shrink-0 rounded-full bg-[#3B6E5C] px-1.5 py-0.5 text-[9px] font-semibold text-[#E6EFEA] tabular-nums">
            {slot.annotationCount}B
          </span>
        )}
      </div>
    </button>
  );
}

function createPinkBrownNoiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const output = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
    b6 = white * 0.115926;
    output[i] = Math.max(-0.95, Math.min(0.95, pink));
  }

  return buffer;
}

function buildDefaultShotDecision(shot: ForgeShotCard): ShotEditDecision {
  return {
    shotCardId: shot.id,
    trimInSeconds: 0,
    trimOutSeconds: 0,
    jlAudioOffsetSeconds: 0,
    transition: 'hard_cut',
    canvasAnnotations: [],
  };
}

function triggerArtifactDownload(artifact: NleExportArtifact): void {
  const blob = new Blob([artifact.content], { type: artifact.mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = artifact.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
}

const VALID_ASSEMBLE_STATUSES = new Set<AssembleJobStatus>([
  'queued',
  'processing',
  'succeeded',
  'failed',
]);

function emitSparkWalletUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('fableforge:spark-wallet-updated'));
  }
}

function sanitizeUiErrorMessage(
  raw: string | null | undefined,
  fallback: string
): string {
  if (!raw || typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return fallback;
  }
  if (/\b(?:FFMPEG|BIFROST|SUPABASE|STRIPE|GEMINI|FAL|OPENAI|R2)_[A-Z0-9_]{2,}\b/.test(trimmed)) {
    return fallback;
  }
  return trimmed.slice(0, 260);
}

function isHtmlWatchEmbedUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'youtu.be' ||
      host === 'm.youtube.com' ||
      host === 'vimeo.com' ||
      host === 'www.vimeo.com' ||
      host === 'player.vimeo.com'
    );
  } catch (err) {
    console.warn('[FinishingTimelineRoom] Invalid clip URL skipped:', err);
    return true;
  }
}

function resolveCloudAssembleClipInfo(take: ForgeShotTake | null): {
  ready: boolean;
  safeDirectClipUrl: string | null;
} {
  if (!take) {
    return { ready: false, safeDirectClipUrl: null };
  }
  const rawPreviewUrl = take.preview_video_url?.trim() ?? '';
  const hasDirectSafePreviewUrl =
    isSafeExternalHttpUrl(rawPreviewUrl) && !isHtmlWatchEmbedUrl(rawPreviewUrl);
  const isHtmlOnlyEmbed =
    take.embed_provider === 'youtube' || take.embed_provider === 'vimeo';

  if (isHtmlOnlyEmbed && !hasDirectSafePreviewUrl) {
    return { ready: false, safeDirectClipUrl: null };
  }

  const isGeminiProxyTake =
    Boolean(resolveTakeProxyRequest(take)) ||
    Boolean(take.provider_job_id?.trim().startsWith('v1_')) ||
    take.dialect_payload?.requiresMediaProxy === 'true';

  const safeDirectClipUrl =
    hasDirectSafePreviewUrl && !isGeminiProxyTake ? rawPreviewUrl : null;

  const isReady =
    take.status === 'succeeded' ||
    hasDirectSafePreviewUrl ||
    Boolean(take.provider_job_id?.trim().startsWith('v1_'));

  return {
    ready: isReady,
    safeDirectClipUrl,
  };
}

function isRenderJobExpired(job: EpisodeRenderJobSummary): boolean {
  if (!job.expiresAt) return false;
  const expMs = Date.parse(job.expiresAt);
  return Number.isFinite(expMs) && expMs <= Date.now();
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEpisodeRenderJobSummary(
  payload: unknown,
  defaults: {
    seriesId: string;
    episodeNumber: number;
    fallbackTokenHint?: string | null;
  }
): EpisodeRenderJobSummary | null {
  if (!isPlainRecord(payload)) return null;
  const topFallbackToken =
    typeof payload.fallbackToken === 'string' && payload.fallbackToken.trim()
      ? payload.fallbackToken.trim()
      : null;
  const candidate = isPlainRecord(payload.render)
    ? payload.render
    : isPlainRecord(payload.job)
      ? payload.job
      : payload;

  const jobId = typeof candidate.jobId === 'string' ? candidate.jobId.trim() : '';
  const rawStatus =
    typeof candidate.status === 'string' ? candidate.status.trim().toLowerCase() : '';
  if (!jobId || !VALID_ASSEMBLE_STATUSES.has(rawStatus as AssembleJobStatus)) {
    return null;
  }

  const status = rawStatus as AssembleJobStatus;
  const resolution: AssembleResolution =
    candidate.resolution === '1080p' ? '1080p' : '720p';
  const progressRaw =
    typeof candidate.progressPct === 'number' && Number.isFinite(candidate.progressPct)
      ? candidate.progressPct
      : status === 'succeeded'
        ? 100
        : 0;
  const progressPct = Math.max(0, Math.min(100, Math.round(progressRaw)));
  const jobFallbackToken =
    typeof candidate.fallbackToken === 'string' && candidate.fallbackToken.trim()
      ? candidate.fallbackToken.trim()
      : (topFallbackToken ?? defaults.fallbackTokenHint ?? null);

  return {
    jobId,
    seriesId:
      typeof candidate.seriesId === 'string' && candidate.seriesId.trim()
        ? candidate.seriesId.trim()
        : defaults.seriesId,
    episodeNumber:
      typeof candidate.episodeNumber === 'number' &&
      Number.isFinite(candidate.episodeNumber)
        ? Math.trunc(candidate.episodeNumber)
        : defaults.episodeNumber,
    aspectRatio:
      typeof candidate.aspectRatio === 'string' && candidate.aspectRatio.trim()
        ? candidate.aspectRatio.trim()
        : '16:9',
    resolution,
    lutPreset:
      typeof candidate.lutPreset === 'string'
        ? (candidate.lutPreset as EpisodeRenderJobSummary['lutPreset'])
        : 'none',
    roomTonePreset:
      typeof candidate.roomTonePreset === 'string'
        ? (candidate.roomTonePreset as EpisodeRenderJobSummary['roomTonePreset'])
        : 'none',
    shotCount:
      typeof candidate.shotCount === 'number' && Number.isFinite(candidate.shotCount)
        ? Math.max(0, Math.trunc(candidate.shotCount))
        : 0,
    sparkCreditsCharged:
      typeof candidate.sparkCreditsCharged === 'number' &&
      Number.isFinite(candidate.sparkCreditsCharged)
        ? Math.max(0, Math.trunc(candidate.sparkCreditsCharged))
        : typeof candidate.creditsHeld === 'number' &&
            Number.isFinite(candidate.creditsHeld)
          ? Math.max(0, Math.trunc(candidate.creditsHeld))
          : 0,
    status,
    stage: typeof candidate.stage === 'string' ? candidate.stage : null,
    progressPct,
    downloadUrl:
      typeof candidate.downloadUrl === 'string' && candidate.downloadUrl.trim()
        ? candidate.downloadUrl.trim()
        : null,
    masterSha256:
      typeof candidate.masterSha256 === 'string' && candidate.masterSha256.trim()
        ? candidate.masterSha256.trim().toLowerCase()
        : null,
    durationSeconds:
      typeof candidate.durationSeconds === 'number' &&
      Number.isFinite(candidate.durationSeconds)
        ? candidate.durationSeconds
        : null,
    fileSizeBytes:
      typeof candidate.fileSizeBytes === 'number' &&
      Number.isFinite(candidate.fileSizeBytes)
        ? candidate.fileSizeBytes
        : null,
    errorMessage:
      typeof candidate.errorMessage === 'string' && candidate.errorMessage.trim()
        ? candidate.errorMessage.trim()
        : null,
    expiresAt:
      typeof candidate.expiresAt === 'string' && candidate.expiresAt.trim()
        ? candidate.expiresAt.trim()
        : null,
    createdAt:
      typeof candidate.createdAt === 'string' && candidate.createdAt.trim()
        ? candidate.createdAt.trim()
        : new Date().toISOString(),
    updatedAt:
      typeof candidate.updatedAt === 'string' && candidate.updatedAt.trim()
        ? candidate.updatedAt.trim()
        : new Date().toISOString(),
    fallbackToken: jobFallbackToken,
  };
}

function formatRenderStageLabel(job: EpisodeRenderJobSummary): string {
  if (job.status === 'succeeded') return 'Master Ready';
  if (job.status === 'failed') return 'Assembly Failed';
  const raw = (job.stage ?? '').trim().toLowerCase();
  if (!raw || raw.includes('queue')) return 'Queued';
  if (raw.includes('download') || raw.includes('fetch') || raw.includes('ingest')) {
    return 'Downloading takes';
  }
  if (
    raw.includes('grad') ||
    raw.includes('mix') ||
    raw.includes('audio') ||
    raw.includes('lut') ||
    raw.includes('encod') ||
    raw.includes('stitch') ||
    raw.includes('concat') ||
    raw.includes('render')
  ) {
    return 'Grading & J/L-Cut Audio Mix';
  }
  if (raw.includes('upload') || raw.includes('r2') || raw.includes('final')) {
    return 'Uploading Master';
  }
  if (raw.includes('ready') || raw.includes('done') || raw.includes('complete')) {
    return 'Master Ready';
  }
  return job.status === 'queued' ? 'Queued' : 'Grading & J/L-Cut Audio Mix';
}

function formatMasterExpiryLabel(expiresAt: string | null): string {
  if (!expiresAt) return '48h R2 window';
  const expMs = Date.parse(expiresAt);
  if (!Number.isFinite(expMs)) return '48h R2 window';
  const diffMs = expMs - Date.now();
  if (diffMs <= 0) return 'Expired';
  const hours = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60)));
  return `Expires in ${hours}h`;
}

function formatFileSizeMb(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type FinishingMobileDeck = 'look' | 'timeline' | 'soundstage' | 'export';

const FINISHING_MOBILE_DECKS: ReadonlyArray<{
  id: FinishingMobileDeck;
  label: string;
}> = [
  { id: 'look', label: 'Look & LUTs' },
  { id: 'timeline', label: 'V1 Timeline' },
  { id: 'soundstage', label: 'Soundstage & A3' },
  { id: 'export', label: 'Export & Proof' },
];

export function FinishingTimelineRoom({
  seriesId,
  seriesTitle,
  seriesSlug,
  episodePlan,
  shots,
  takesByShotId,
  finishingProfile,
  canExportNle,
  isSavingProfile = false,
  onUpdateProfile,
  onPersistProfile,
  onOpenShotKeyframeCanvas,
  isCurator = false,
  activeRunes,
  mediumTag,
}: FinishingTimelineRoomProps) {
  const rawGrainId = useId();
  const grainFilterId = `ff-grain-${rawGrainId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const postProdGuidanceRunes = useMemo(
    () => selectPostProductionGuidanceRunes(activeRunes ?? [], mediumTag ?? 'all'),
    [activeRunes, mediumTag]
  );

  const orderedShots = useMemo(() => {
    const scoped = episodePlan
      ? shots.filter((s) => s.episode_plan_id === episodePlan.id)
      : shots;
    return [...scoped].sort((a, b) => a.shot_number - b.shot_number);
  }, [episodePlan, shots]);

  const timelineData = useMemo<{
    slots: TimelineShotSlot[];
    totalDurationSeconds: number;
  }>(() => {
    const slots: TimelineShotSlot[] = [];
    let cursor = 0;
    for (let i = 0; i < orderedShots.length; i += 1) {
      const shot = orderedShots[i];
      const decision = finishingProfile.shot_edit_decisions[shot.id] ?? null;
      const rawDuration =
        typeof shot.duration_seconds === 'number' &&
        Number.isFinite(shot.duration_seconds)
          ? Math.max(0.5, shot.duration_seconds)
          : 4;
      const trimInSeconds = Math.max(0, decision?.trimInSeconds ?? 0);
      const trimOutSeconds = Math.max(0, decision?.trimOutSeconds ?? 0);
      const effectiveDuration = computeEffectiveShotDuration(shot, decision);
      const jlOffsetSeconds = Math.min(
        3,
        Math.max(-3, decision?.jlAudioOffsetSeconds ?? 0)
      );
      const transition: ShotTransitionKind = decision?.transition ?? 'hard_cut';
      const annotationCount = Array.isArray(decision?.canvasAnnotations)
        ? decision.canvasAnnotations.length
        : 0;

      const takesForShot = takesByShotId[shot.id] ?? [];
      const { posterUrl, winningTake } = resolveShotPosterUrl(shot, takesForShot);

      slots.push({
        shot,
        index: i,
        decision,
        rawDuration,
        trimInSeconds,
        trimOutSeconds,
        effectiveDuration,
        startSec: cursor,
        endSec: cursor + effectiveDuration,
        jlOffsetSeconds,
        transition,
        annotationCount,
        posterUrl,
        winningTake,
      });
      cursor += effectiveDuration;
    }
    return {
      slots,
      totalDurationSeconds: Number(cursor.toFixed(2)),
    };
  }, [orderedShots, finishingProfile.shot_edit_decisions, takesByShotId]);

  const [selectedShotId, setSelectedShotId] = useState<string | null>(
    orderedShots[0]?.id ?? null
  );
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playheadSeconds, setPlayheadSeconds] = useState<number>(0);
  const [isRoomToneMuted, setIsRoomToneMuted] = useState<boolean>(false);
  const [bypassLook, setBypassLook] = useState<boolean>(false);
  const [mobileDeck, setMobileDeck] = useState<FinishingMobileDeck>('look');
  const [failedPosterUrls, setFailedPosterUrls] = useState<Record<string, boolean>>(
    {}
  );
  const [failedVideoUrls, setFailedVideoUrls] = useState<Record<string, boolean>>(
    {}
  );
  const [copiedRecipe, setCopiedRecipe] = useState<boolean>(false);
  const [soundstageGuidanceOpen, setSoundstageGuidanceOpen] =
    useState<boolean>(false);
  const [localSaving, setLocalSaving] = useState<boolean>(false);
  const [assembleResolution, setAssembleResolution] =
    useState<AssembleResolution>('720p');
  const [renderJob, setRenderJob] = useState<EpisodeRenderJobSummary | null>(
    null
  );
  const [isDispatchingAssemble, setIsDispatchingAssemble] =
    useState<boolean>(false);
  const [assembleError, setAssembleError] = useState<string | null>(null);
  const [isLockingMasterSha, setIsLockingMasterSha] = useState<boolean>(false);
  const [musicPrompt, setMusicPrompt] = useState<string>('');
  const [musicTitleInput, setMusicTitleInput] = useState<string>(
    finishingProfile.music_title ?? ''
  );
  const [selectedOstPresetId, setSelectedOstPresetId] = useState<string | null>(
    null
  );
  const [lyriaModelSelection, setLyriaModelSelection] = useState<{
    episodeKey: string;
    model: OdinLyriaModelSlug;
  } | null>(null);
  const [stemEditInstruction, setStemEditInstruction] = useState<string>('');
  const [isGeneratingMusic, setIsGeneratingMusic] = useState<boolean>(false);
  const [isUploadingMusic, setIsUploadingMusic] = useState<boolean>(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [musicStatusMessage, setMusicStatusMessage] = useState<string | null>(
    null
  );
  const [lyriaPollJob, setLyriaPollJob] = useState<LyriaPollJobState | null>(
    null
  );
  const [ephemeralMusicDataUrl, setEphemeralMusicDataUrl] = useState<
    string | null
  >(null);
  const [manualPreviewFlash, setManualPreviewFlash] =
    useState<ImpactFlashMarker | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    tone: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const playheadRef = useRef<number>(0);
  const audioEngineRef = useRef<RoomToneAudioEngine | null>(null);
  const foleyAudioCtxRef = useRef<AudioContext | null>(null);
  const firedFoleyIdsRef = useRef<Set<string>>(new Set());
  const roomToneGatedRef = useRef<boolean>(false);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lyriaPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const finishingVideoRef = useRef<HTMLVideoElement | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const musicFileInputRef = useRef<HTMLInputElement | null>(null);
  const wasTimelinePlayingRef = useRef<boolean>(false);
  const finishingProfileRef = useRef<ForgeFinishingProfile>(finishingProfile);

  useEffect(() => {
    finishingProfileRef.current = finishingProfile;
  }, [finishingProfile]);

  const activeSilenceWindows = useMemo<SilenceGateWindow[]>(
    () =>
      Array.isArray(finishingProfile.silence_windows_json)
        ? finishingProfile.silence_windows_json
        : [],
    [finishingProfile.silence_windows_json]
  );
  const activeImpactFlashes = useMemo<ImpactFlashMarker[]>(
    () =>
      Array.isArray(finishingProfile.impact_flash_markers_json)
        ? finishingProfile.impact_flash_markers_json
        : [],
    [finishingProfile.impact_flash_markers_json]
  );
  const activeSpotFoleyCues = useMemo<SpotFoleyCue[]>(
    () =>
      Array.isArray(finishingProfile.spot_foley_cues_json)
        ? finishingProfile.spot_foley_cues_json
        : [],
    [finishingProfile.spot_foley_cues_json]
  );
  const activeAudioPolicy: FinishingAudioPolicy =
    finishingProfile.audio_policy ?? 'preserve_native';
  const staticPaperTextureEnabled = Boolean(
    finishingProfile.static_paper_texture_enabled
  );

  // Detect Phase 23 Sequence Master Spine (Shot 01 winning take covers unbroken V1 spine)
  const shot01Slot = useMemo(
    () =>
      timelineData.slots.find((s) => s.shot.shot_number === 1) ??
      timelineData.slots[0] ??
      null,
    [timelineData.slots]
  );
  const shot01MasterTake = useMemo(() => {
    if (!shot01Slot) return null;
    const takes = takesByShotId[shot01Slot.shot.id] ?? [];
    return (
      takes.find(
        (t) => t.is_winning_take && t.is_sequence_master_take === true
      ) ?? null
    );
  }, [shot01Slot, takesByShotId]);
  const isSequenceMasterSpine = Boolean(shot01Slot && shot01MasterTake);
  const masterSpineBeats = useMemo<SequenceBeatTimecode[]>(
    () =>
      shot01MasterTake
        ? sanitizeTimelineBeats(shot01MasterTake.beat_timecodes_json)
        : [],
    [shot01MasterTake]
  );
  const masterSpineMetrics = useMemo(() => {
    if (!isSequenceMasterSpine || !shot01Slot || !shot01MasterTake) {
      return { rawDuration: 0, trimIn: 0, effectiveDuration: 0 };
    }
    const lastBeatEnd =
      masterSpineBeats.length > 0
        ? Math.max(...masterSpineBeats.map((b) => b.endSec))
        : 0;
    const rawDuration =
      typeof shot01MasterTake.duration_seconds === 'number' &&
      Number.isFinite(shot01MasterTake.duration_seconds) &&
      shot01MasterTake.duration_seconds > 0
        ? Math.min(60, Math.max(0.5, shot01MasterTake.duration_seconds))
        : lastBeatEnd > 0
          ? Math.min(60, Math.max(0.5, lastBeatEnd))
          : Math.min(60, Math.max(0.5, timelineData.totalDurationSeconds || 4));
    const trimIn = Math.max(
      0,
      Math.min(rawDuration - 0.5, shot01Slot.trimInSeconds)
    );
    const trimOut = Math.max(
      0,
      Math.min(rawDuration - trimIn - 0.5, shot01Slot.trimOutSeconds)
    );
    return {
      rawDuration: Number(rawDuration.toFixed(2)),
      trimIn: Number(trimIn.toFixed(2)),
      effectiveDuration: Number(
        Math.min(60, Math.max(0.5, rawDuration - trimIn - trimOut)).toFixed(2)
      ),
    };
  }, [
    isSequenceMasterSpine,
    masterSpineBeats,
    shot01MasterTake,
    shot01Slot,
    timelineData.totalDurationSeconds,
  ]);
  const effectiveTotalDuration = isSequenceMasterSpine
    ? masterSpineMetrics.effectiveDuration
    : timelineData.totalDurationSeconds;

  const resolvedSelectedShotId = useMemo(() => {
    if (
      selectedShotId &&
      timelineData.slots.some((slot) => slot.shot.id === selectedShotId)
    ) {
      return selectedShotId;
    }
    return timelineData.slots[0]?.shot.id ?? null;
  }, [selectedShotId, timelineData.slots]);

  const selectedSlot = useMemo(
    () =>
      timelineData.slots.find((s) => s.shot.id === resolvedSelectedShotId) ??
      timelineData.slots[0] ??
      null,
    [resolvedSelectedShotId, timelineData.slots]
  );

  const isSelectedSlotMasterSpine = Boolean(
    isSequenceMasterSpine &&
      selectedSlot &&
      shot01Slot &&
      selectedSlot.shot.id === shot01Slot.shot.id
  );
  const selectedSlotRawDuration = isSelectedSlotMasterSpine
    ? masterSpineMetrics.rawDuration
    : (selectedSlot?.rawDuration ?? 0);
  const selectedSlotEffectiveDuration = isSelectedSlotMasterSpine
    ? masterSpineMetrics.effectiveDuration
    : (selectedSlot?.effectiveDuration ?? 0);

  const clampedPlayhead = useMemo(() => {
    if (effectiveTotalDuration <= 0) return 0;
    return Math.min(effectiveTotalDuration, Math.max(0, playheadSeconds));
  }, [playheadSeconds, effectiveTotalDuration]);

  const activeMasterBeat = useMemo(() => {
    if (!isSequenceMasterSpine || masterSpineBeats.length === 0) return null;
    for (const beat of masterSpineBeats) {
      if (clampedPlayhead < beat.endSec) {
        return beat;
      }
    }
    return masterSpineBeats[masterSpineBeats.length - 1] ?? null;
  }, [clampedPlayhead, isSequenceMasterSpine, masterSpineBeats]);

  const activePlaybackSlot = useMemo(() => {
    if (timelineData.slots.length === 0) return null;
    if (isSequenceMasterSpine && shot01Slot) {
      return shot01Slot;
    }
    for (const slot of timelineData.slots) {
      if (clampedPlayhead < slot.endSec) {
        return slot;
      }
    }
    return timelineData.slots[timelineData.slots.length - 1];
  }, [clampedPlayhead, isSequenceMasterSpine, shot01Slot, timelineData.slots]);

  const activePrimaryTake = useMemo(() => {
    if (isSequenceMasterSpine && shot01MasterTake) {
      return shot01MasterTake;
    }
    return activePlaybackSlot
      ? selectPrimaryTakeForShot(takesByShotId[activePlaybackSlot.shot.id] ?? [])
      : null;
  }, [activePlaybackSlot, isSequenceMasterSpine, shot01MasterTake, takesByShotId]);

  const nextPlaybackSlot = useMemo(() => {
    if (!activePlaybackSlot) return null;
    return timelineData.slots[activePlaybackSlot.index + 1] ?? null;
  }, [activePlaybackSlot, timelineData.slots]);

  const nextPrimaryTake = useMemo(
    () =>
      nextPlaybackSlot
        ? selectPrimaryTakeForShot(takesByShotId[nextPlaybackSlot.shot.id] ?? [])
        : null,
    [nextPlaybackSlot, takesByShotId]
  );

  const activeMedia = useForgeTakeMedia({
    shotKey: activePlaybackSlot?.shot.id ?? null,
    take: activePrimaryTake,
    autoLoad: Boolean(activePrimaryTake),
  });
  // Pre-warm the next timeline slot for seamless graded playback
  useForgeTakeMedia({
    shotKey: nextPlaybackSlot?.shot.id ?? null,
    take: nextPrimaryTake,
    autoLoad: Boolean(nextPrimaryTake),
  });

  const activeStagePosterUrl = useShotPosterUrl(
    activePlaybackSlot?.shot.id ?? null,
    activePlaybackSlot?.posterUrl ?? null,
    activePrimaryTake?.id ?? null
  );

  const teardownRoomToneAudio = useCallback(() => {
    const active = audioEngineRef.current;
    if (!active) return;
    audioEngineRef.current = null;

    try {
      active.source.stop();
      active.source.disconnect();
    } catch (err) {
      console.warn('[FinishingTimelineRoom] Room-tone source stop warning:', err);
    }

    if (active.lfo) {
      try {
        active.lfo.stop();
        active.lfo.disconnect();
      } catch (err) {
        console.warn('[FinishingTimelineRoom] Room-tone LFO stop warning:', err);
      }
    }

    if (active.lfoGain) {
      try {
        active.lfoGain.disconnect();
      } catch (err) {
        console.warn('[FinishingTimelineRoom] Room-tone LFO gain disconnect warning:', err);
      }
    }

    try {
      active.filter.disconnect();
      active.masterGain.disconnect();
    } catch (err) {
      console.warn('[FinishingTimelineRoom] Room-tone node disconnect warning:', err);
    }

    void active.ctx.close().catch((err) => {
      console.warn('[FinishingTimelineRoom] AudioContext close warning:', err);
    });
  }, []);

  const startOrSyncRoomToneAudio = useCallback(
    (presetSlug: RoomTonePresetSlug, muted: boolean) => {
      if (typeof window === 'undefined') return;
      if (presetSlug === 'none' || presetSlug === 'custom_url') {
        teardownRoomToneAudio();
        return;
      }

      const presetMeta =
        ROOM_TONE_PRESETS.find((r) => r.slug === presetSlug) ??
        ROOM_TONE_PRESETS[0];
      if (!presetMeta || presetMeta.gainLevel <= 0) {
        teardownRoomToneAudio();
        return;
      }

      const existing = audioEngineRef.current;
      if (existing && existing.ctx.state !== 'closed') {
        const now = existing.ctx.currentTime;
        existing.filter.type = presetMeta.filterType;
        existing.filter.frequency.setTargetAtTime(presetMeta.frequencyHz, now, 0.08);
        existing.filter.Q.setTargetAtTime(presetMeta.qFactor, now, 0.08);
        existing.masterGain.gain.setTargetAtTime(
          muted ? 0 : presetMeta.gainLevel,
          now,
          0.08
        );
        if (existing.lfo) {
          existing.lfo.frequency.setTargetAtTime(presetMeta.modulationHz, now, 0.08);
        }
        if (existing.ctx.state === 'suspended') {
          void existing.ctx.resume().catch((err) => {
            console.warn('[FinishingTimelineRoom] AudioContext resume failed:', err);
          });
        }
        return;
      }

      const win = window as WindowWithWebkitAudio;
      const AudioCtxCtor = window.AudioContext ?? win.webkitAudioContext;
      if (!AudioCtxCtor) {
        return;
      }

      try {
        const ctx = new AudioCtxCtor();
        const noiseBuffer = createPinkBrownNoiseBuffer(ctx, 3);
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer;
        source.loop = true;

        const filter = ctx.createBiquadFilter();
        filter.type = presetMeta.filterType;
        filter.frequency.value = presetMeta.frequencyHz;
        filter.Q.value = presetMeta.qFactor;

        const masterGain = ctx.createGain();
        masterGain.gain.value = muted ? 0 : presetMeta.gainLevel;

        let lfo: OscillatorNode | null = null;
        let lfoGain: GainNode | null = null;
        if (presetMeta.modulationHz > 0) {
          lfo = ctx.createOscillator();
          lfo.type = 'sine';
          lfo.frequency.value = presetMeta.modulationHz;
          lfoGain = ctx.createGain();
          lfoGain.gain.value = Math.max(12, presetMeta.frequencyHz * 0.09);
          lfo.connect(lfoGain);
          lfoGain.connect(filter.frequency);
          lfo.start();
        }

        source.connect(filter);
        filter.connect(masterGain);
        masterGain.connect(ctx.destination);
        source.start();

        if (ctx.state === 'suspended') {
          void ctx.resume().catch((err) => {
            console.warn('[FinishingTimelineRoom] AudioContext initial resume warning:', err);
          });
        }

        audioEngineRef.current = {
          ctx,
          source,
          lfo,
          lfoGain,
          filter,
          masterGain,
        };
      } catch (err) {
        console.warn('[FinishingTimelineRoom] Failed initializing WebAudio room tone:', err);
        teardownRoomToneAudio();
      }
    },
    [teardownRoomToneAudio]
  );

  const ensureFoleyAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const existing = foleyAudioCtxRef.current;
    if (existing && existing.state !== 'closed') {
      if (existing.state === 'suspended') {
        void existing.resume().catch((err) => {
          console.warn('[FinishingTimelineRoom] Foley AudioContext resume failed:', err);
        });
      }
      return existing;
    }
    const win = window as WindowWithWebkitAudio;
    const AudioCtxCtor = window.AudioContext ?? win.webkitAudioContext;
    if (!AudioCtxCtor) return null;
    try {
      const ctx = new AudioCtxCtor();
      foleyAudioCtxRef.current = ctx;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch((err) => {
          console.warn('[FinishingTimelineRoom] Foley AudioContext initial resume warning:', err);
        });
      }
      return ctx;
    } catch (err) {
      console.warn('[FinishingTimelineRoom] Failed creating Foley AudioContext:', err);
      return null;
    }
  }, []);

  const playSpotFoleyPreview = useCallback(
    (preset: SpotFoleyPresetSlug, gainDb: number) => {
      if (preset === 'custom_url' || isRoomToneMuted) return;
      const ctx = ensureFoleyAudioContext();
      if (!ctx) return;
      try {
        synthesizeSpotFoleyCue(ctx, preset, gainDb);
      } catch (err) {
        console.warn('[FinishingTimelineRoom] Spot-Foley preview warning:', err);
      }
    },
    [ensureFoleyAudioContext, isRoomToneMuted]
  );

  // Unmount cleanup for WebAudio & copy feedback timers
  useEffect(() => {
    return () => {
      teardownRoomToneAudio();
      if (foleyAudioCtxRef.current) {
        const ctx = foleyAudioCtxRef.current;
        foleyAudioCtxRef.current = null;
        void ctx.close().catch((err) => {
          console.warn('[FinishingTimelineRoom] Foley AudioContext close warning:', err);
        });
      }
      if (flashTimerRef.current) {
        clearTimeout(flashTimerRef.current);
      }
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      if (lyriaPollTimerRef.current) {
        clearInterval(lyriaPollTimerRef.current);
        lyriaPollTimerRef.current = null;
      }
    };
  }, [teardownRoomToneAudio]);

  // Sequential playback rAF loop (supports single-V1 spine + 15ms silence ramp + spot-Foley triggers)
  useEffect(() => {
    if (!isPlaying || effectiveTotalDuration <= 0) {
      roomToneGatedRef.current = false;
      firedFoleyIdsRef.current.clear();
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const delta = Math.min(0.2, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      const prevTime = playheadRef.current;
      const nextTime = prevTime + delta;

      if (nextTime >= effectiveTotalDuration) {
        playheadRef.current = effectiveTotalDuration;
        setPlayheadSeconds(effectiveTotalDuration);
        setIsPlaying(false);
        roomToneGatedRef.current = false;
        firedFoleyIdsRef.current.clear();
        teardownRoomToneAudio();
        return;
      }

      // Live WebAudio 15ms trapezoidal gain ramp for Silence Drop gates
      const activeAudio = audioEngineRef.current;
      if (activeAudio && activeAudio.ctx.state !== 'closed') {
        const presetMeta =
          ROOM_TONE_PRESETS.find((r) => r.slug === finishingProfileRef.current.room_tone_preset) ??
          ROOM_TONE_PRESETS[0];
        const baseGain = isRoomToneMuted ? 0 : presetMeta.gainLevel;
        const gateInfo = computeSilenceGateInfo(nextTime, activeSilenceWindows);
        const shouldGate = gateInfo.activeWindow !== null;
        if (shouldGate !== roomToneGatedRef.current) {
          roomToneGatedRef.current = shouldGate;
          const rampSec = Math.max(
            0.005,
            ((gateInfo.activeWindow?.fadeMs ?? 15) / 1000)
          );
          const audioNow = activeAudio.ctx.currentTime;
          try {
            activeAudio.masterGain.gain.cancelScheduledValues(audioNow);
            activeAudio.masterGain.gain.setValueAtTime(
              activeAudio.masterGain.gain.value,
              audioNow
            );
            activeAudio.masterGain.gain.linearRampToValueAtTime(
              shouldGate ? 0 : baseGain,
              audioNow + rampSec
            );
          } catch (err) {
            console.warn('[FinishingTimelineRoom] Silence gate ramp warning:', err);
          }
        }
      }

      // Trigger timestamped Spot-Foley cues once per playback pass
      if (!isRoomToneMuted && activeSpotFoleyCues.length > 0) {
        for (const cue of activeSpotFoleyCues) {
          if (firedFoleyIdsRef.current.has(cue.id)) continue;
          if (cue.atSec >= prevTime - 0.02 && cue.atSec <= nextTime + 0.02) {
            firedFoleyIdsRef.current.add(cue.id);
            playSpotFoleyPreview(cue.preset, cue.gainDb);
          }
        }
      }

      playheadRef.current = nextTime;
      setPlayheadSeconds(nextTime);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    activeSilenceWindows,
    activeSpotFoleyCues,
    effectiveTotalDuration,
    isPlaying,
    isRoomToneMuted,
    playSpotFoleyPreview,
    teardownRoomToneAudio,
  ]);

  const handleTogglePlay = () => {
    if (timelineData.slots.length === 0) return;

    if (isPlaying) {
      setIsPlaying(false);
      teardownRoomToneAudio();
      return;
    }

    if (playheadRef.current >= effectiveTotalDuration - 0.05) {
      playheadRef.current = 0;
      setPlayheadSeconds(0);
    }
    firedFoleyIdsRef.current.clear();
    roomToneGatedRef.current = false;
    startOrSyncRoomToneAudio(finishingProfile.room_tone_preset, isRoomToneMuted);
    setIsPlaying(true);
  };

  const handleSeekSeconds = (targetSec: number, selectShotId?: string) => {
    const safeSec = Math.min(effectiveTotalDuration, Math.max(0, targetSec));
    playheadRef.current = safeSec;
    firedFoleyIdsRef.current.clear();
    setPlayheadSeconds(safeSec);
    if (selectShotId) {
      setSelectedShotId(selectShotId);
    }
  };

  const handleStepShot = (direction: -1 | 1) => {
    if (timelineData.slots.length === 0) return;
    if (isSequenceMasterSpine && masterSpineBeats.length > 0) {
      const currentBeatIdx = activeMasterBeat
        ? masterSpineBeats.findIndex(
            (b) => b.shotNumber === activeMasterBeat.shotNumber && b.startSec === activeMasterBeat.startSec
          )
        : 0;
      const nextBeatIdx = Math.min(
        masterSpineBeats.length - 1,
        Math.max(0, currentBeatIdx + direction)
      );
      const targetBeat = masterSpineBeats[nextBeatIdx];
      if (targetBeat) {
        handleSeekSeconds(targetBeat.startSec, targetBeat.shotId || undefined);
      }
      return;
    }
    const currentIndex = activePlaybackSlot?.index ?? 0;
    const nextIndex = Math.min(
      timelineData.slots.length - 1,
      Math.max(0, currentIndex + direction)
    );
    const targetSlot = timelineData.slots[nextIndex];
    if (targetSlot) {
      handleSeekSeconds(targetSlot.startSec, targetSlot.shot.id);
    }
  };

  const handleRestart = () => {
    const firstSlot = timelineData.slots[0] ?? null;
    handleSeekSeconds(0, firstSlot?.shot.id);
  };

  const handleToggleMute = () => {
    const nextMuted = !isRoomToneMuted;
    setIsRoomToneMuted(nextMuted);
    if (isPlaying) {
      startOrSyncRoomToneAudio(finishingProfile.room_tone_preset, nextMuted);
    }
  };

  const patchProfile = useCallback(
    (patch: Partial<ForgeFinishingProfile>) => {
      onUpdateProfile({
        ...finishingProfile,
        ...patch,
        updated_at: new Date().toISOString(),
      });
    },
    [finishingProfile, onUpdateProfile]
  );

  const handleSelectLookPreset = (presetSlug: LookPresetSlug) => {
    const presetMeta =
      LOOK_PRESET_MAP[presetSlug] ?? FINISHING_LOOK_PRESETS[0];
    const workerMapping = resolveWorkerLookMapping(presetSlug);
    patchProfile({
      look_preset_slug: presetSlug,
      lut_parameters: workerMapping.forceGrainDisabled
        ? {
            ...presetMeta.parameters,
            grain: 0,
            ...(presetSlug === 'anime_cel_broadcast' ||
            presetSlug === 'swiss_commercial_macro'
              ? { halation: 0 }
              : {}),
          }
        : { ...presetMeta.parameters },
    });
  };

  const handleSliderChange = (key: keyof LutGradeParameters, rawValue: number) => {
    const nextParams = clampLutParameters({
      ...finishingProfile.lut_parameters,
      [key]: rawValue,
    });
    patchProfile({ lut_parameters: nextParams });
  };

  const handleRoomTonePresetChange = (nextPreset: RoomTonePresetSlug) => {
    patchProfile({ room_tone_preset: nextPreset });
    if (isPlaying) {
      startOrSyncRoomToneAudio(nextPreset, isRoomToneMuted);
    }
  };

  const handleAddSilenceDrop = () => {
    const safeDur = Math.max(0.5, effectiveTotalDuration);
    const startSec = Number(
      Math.max(0, Math.min(safeDur - 0.25, clampedPlayhead)).toFixed(2)
    );
    const endSec = Number(Math.min(safeDur, Math.max(startSec + 0.2, startSec + 0.8)).toFixed(2));
    const nextWindow: SilenceGateWindow = {
      id: createClientControlId('sil'),
      startSec,
      endSec,
      fadeMs: 15,
      label: `Silence Drop ${activeSilenceWindows.length + 1}`,
    };
    patchProfile({
      silence_windows_json: [...activeSilenceWindows, nextWindow].sort(
        (a, b) => a.startSec - b.startSec
      ),
    });
  };

  const handleUpdateSilenceDrop = (
    id: string,
    patch: Partial<Pick<SilenceGateWindow, 'startSec' | 'endSec' | 'label'>>
  ) => {
    const maxSec = Math.max(0.5, effectiveTotalDuration);
    const next = activeSilenceWindows.map((win) => {
      if (win.id !== id) return win;
      let startSec = patch.startSec !== undefined && Number.isFinite(patch.startSec)
        ? Math.max(0, Math.min(maxSec - 0.1, Number(patch.startSec.toFixed(2))))
        : win.startSec;
      let endSec = patch.endSec !== undefined && Number.isFinite(patch.endSec)
        ? Math.max(0.1, Math.min(maxSec, Number(patch.endSec.toFixed(2))))
        : win.endSec;
      if (endSec <= startSec) {
        if (patch.startSec !== undefined) {
          startSec = Math.max(0, Number((endSec - 0.1).toFixed(2)));
        } else {
          endSec = Math.min(maxSec, Number((startSec + 0.1).toFixed(2)));
        }
      }
      return {
        ...win,
        startSec,
        endSec,
        fadeMs: 15,
        label: patch.label !== undefined ? patch.label : win.label,
      };
    });
    patchProfile({ silence_windows_json: next });
  };

  const handleRemoveSilenceDrop = (id: string) => {
    patchProfile({
      silence_windows_json: activeSilenceWindows.filter((win) => win.id !== id),
    });
  };

  const handlePreviewImpactFlash = (marker: ImpactFlashMarker) => {
    setManualPreviewFlash(marker);
    if (flashTimerRef.current) {
      clearTimeout(flashTimerRef.current);
    }
    const ms = Math.max(83, Math.round((marker.durationFrames / finishingProfile.fps) * 1000));
    flashTimerRef.current = setTimeout(() => {
      setManualPreviewFlash(null);
      flashTimerRef.current = null;
    }, ms);
  };

  const handleAddImpactFlash = () => {
    const safeDur = Math.max(0.5, effectiveTotalDuration);
    const atSec = Number(Math.max(0, Math.min(safeDur, clampedPlayhead)).toFixed(2));
    const nextMarker: ImpactFlashMarker = {
      id: createClientControlId('flash'),
      atSec,
      durationFrames: 2,
      contrastMode: 'bw_high_contrast',
      label: `Impact Flash ${activeImpactFlashes.length + 1}`,
    };
    patchProfile({
      impact_flash_markers_json: [...activeImpactFlashes, nextMarker].sort(
        (a, b) => a.atSec - b.atSec
      ),
    });
    handlePreviewImpactFlash(nextMarker);
  };

  const handleUpdateImpactFlash = (
    id: string,
    patch: Partial<Pick<ImpactFlashMarker, 'atSec' | 'durationFrames' | 'contrastMode'>>
  ) => {
    const maxSec = Math.max(0.5, effectiveTotalDuration);
    const next = activeImpactFlashes.map((marker) => {
      if (marker.id !== id) return marker;
      return {
        ...marker,
        ...(patch.atSec !== undefined && Number.isFinite(patch.atSec)
          ? { atSec: Math.max(0, Math.min(maxSec, Number(patch.atSec.toFixed(2)))) }
          : {}),
        ...(patch.durationFrames ? { durationFrames: patch.durationFrames } : {}),
        ...(patch.contrastMode ? { contrastMode: patch.contrastMode } : {}),
      };
    });
    patchProfile({ impact_flash_markers_json: next });
  };

  const handleRemoveImpactFlash = (id: string) => {
    patchProfile({
      impact_flash_markers_json: activeImpactFlashes.filter((m) => m.id !== id),
    });
  };

  const handleAddSpotFoleyCue = (
    presetDef: (typeof SPOT_FOLEY_CHIP_DEFS)[number]
  ) => {
    const safeDur = Math.max(0.5, effectiveTotalDuration);
    const atSec = Number(Math.max(0, Math.min(safeDur, clampedPlayhead)).toFixed(2));
    const nextCue: SpotFoleyCue = {
      id: createClientControlId('foley'),
      preset: presetDef.preset,
      atSec,
      gainDb: presetDef.defaultGainDb,
      label: presetDef.defaultLabel,
    };
    patchProfile({
      spot_foley_cues_json: [...activeSpotFoleyCues, nextCue].sort(
        (a, b) => a.atSec - b.atSec
      ),
    });
    playSpotFoleyPreview(nextCue.preset, nextCue.gainDb);
  };

  const handleUpdateSpotFoleyCue = (
    id: string,
    patch: Partial<Pick<SpotFoleyCue, 'atSec' | 'gainDb'>>
  ) => {
    const maxSec = Math.max(0.5, effectiveTotalDuration);
    const next = activeSpotFoleyCues.map((cue) => {
      if (cue.id !== id) return cue;
      return {
        ...cue,
        ...(patch.atSec !== undefined && Number.isFinite(patch.atSec)
          ? { atSec: Math.max(0, Math.min(maxSec, Number(patch.atSec.toFixed(2)))) }
          : {}),
        ...(patch.gainDb !== undefined && Number.isFinite(patch.gainDb)
          ? { gainDb: Math.max(-24, Math.min(6, Number(patch.gainDb.toFixed(1)))) }
          : {}),
      };
    });
    patchProfile({ spot_foley_cues_json: next });
  };

  const handleRemoveSpotFoleyCue = (id: string) => {
    patchProfile({
      spot_foley_cues_json: activeSpotFoleyCues.filter((cue) => cue.id !== id),
    });
  };

  const updateShotDecision = (
    shot: ForgeShotCard,
    patch: Partial<ShotEditDecision>
  ) => {
    const current =
      finishingProfile.shot_edit_decisions[shot.id] ??
      buildDefaultShotDecision(shot);
    const isEditingMasterSpine =
      isSequenceMasterSpine && shot01Slot?.shot.id === shot.id;
    const rawDuration = isEditingMasterSpine
      ? masterSpineMetrics.rawDuration
      : typeof shot.duration_seconds === 'number' &&
          Number.isFinite(shot.duration_seconds)
        ? Math.max(0.5, shot.duration_seconds)
        : 4;

    let trimIn =
      patch.trimInSeconds !== undefined
        ? patch.trimInSeconds
        : current.trimInSeconds;
    let trimOut =
      patch.trimOutSeconds !== undefined
        ? patch.trimOutSeconds
        : current.trimOutSeconds;

    trimIn = Math.max(0, Number(trimIn.toFixed(1)));
    trimOut = Math.max(0, Number(trimOut.toFixed(1)));

    const maxConsumable = Math.max(0, rawDuration - 0.5);
    if (trimIn + trimOut > maxConsumable) {
      if (patch.trimInSeconds !== undefined) {
        trimIn = Math.max(0, Number((maxConsumable - trimOut).toFixed(1)));
      } else {
        trimOut = Math.max(0, Number((maxConsumable - trimIn).toFixed(1)));
      }
    }

    const jlOffset =
      patch.jlAudioOffsetSeconds !== undefined
        ? Math.min(3, Math.max(-3, Number(patch.jlAudioOffsetSeconds.toFixed(1))))
        : current.jlAudioOffsetSeconds;

    const nextDecision: ShotEditDecision = {
      ...current,
      ...patch,
      shotCardId: shot.id,
      trimInSeconds: trimIn,
      trimOutSeconds: trimOut,
      jlAudioOffsetSeconds: jlOffset,
    };

    patchProfile({
      shot_edit_decisions: {
        ...finishingProfile.shot_edit_decisions,
        [shot.id]: nextDecision,
      },
    });
  };

  const activeLookMeta =
    LOOK_PRESET_MAP[finishingProfile.look_preset_slug] ??
    FINISHING_LOOK_PRESETS[0];
  const activeLookMapping = useMemo(
    () => resolveWorkerLookMapping(finishingProfile.look_preset_slug),
    [finishingProfile.look_preset_slug]
  );
  const activeRoomToneMeta =
    ROOM_TONE_PRESETS.find((r) => r.slug === finishingProfile.room_tone_preset) ??
    ROOM_TONE_PRESETS[0];
  const effectiveLutForPreview = useMemo(
    () =>
      activeLookMapping.forceGrainDisabled
        ? { ...finishingProfile.lut_parameters, grain: 0 }
        : finishingProfile.lut_parameters,
    [activeLookMapping.forceGrainDisabled, finishingProfile.lut_parameters]
  );
  const lookVisuals = useMemo(
    () => computeLookCssFilter(effectiveLutForPreview),
    [effectiveLutForPreview]
  );

  const activeAspectRatio: AspectRatio =
    activePlaybackSlot?.shot.aspect_ratio ??
    episodePlan?.target_aspect_ratio ??
    '16:9';
  const activeAspectMetrics =
    ASPECT_RATIO_METRICS[activeAspectRatio] ?? ASPECT_RATIO_METRICS['16:9'];

  const activeShotElapsed = activePlaybackSlot
    ? isSequenceMasterSpine
      ? Math.max(0, clampedPlayhead)
      : Math.max(0, clampedPlayhead - activePlaybackSlot.startSec)
    : 0;

  const activeSilenceGateInfo = useMemo(
    () => computeSilenceGateInfo(clampedPlayhead, activeSilenceWindows),
    [activeSilenceWindows, clampedPlayhead]
  );

  const activeImpactFlash = useMemo(
    () =>
      manualPreviewFlash ??
      resolveActiveImpactFlash(
        clampedPlayhead,
        activeImpactFlashes,
        finishingProfile.fps
      ),
    [activeImpactFlashes, clampedPlayhead, finishingProfile.fps, manualPreviewFlash]
  );

  const activeMonitorFilterCss = useMemo(() => {
    if (bypassLook) return 'none';
    if (!activeImpactFlash) return lookVisuals.filterCss;
    return activeImpactFlash.contrastMode === 'inverted_ink'
      ? 'grayscale(1) contrast(2.4) invert(1)'
      : 'grayscale(1) contrast(2.4)';
  }, [activeImpactFlash, bypassLook, lookVisuals.filterCss]);

  // Sync graded <video> preview element to playhead, trim offset, silence gate & audio policy
  useEffect(() => {
    const video = finishingVideoRef.current;
    if (!video || !activePlaybackSlot || !activeMedia.playableUrl) return;
    if (failedVideoUrls[activeMedia.playableUrl]) return;

    const nativeMutedByPolicy = activeAudioPolicy === 'foley_score_only';
    const nativeMutedByGate =
      activeAudioPolicy === 'preserve_native' &&
      activeSilenceGateInfo.activeWindow !== null &&
      activeSilenceGateInfo.multiplier <= 0.05;
    video.muted = isRoomToneMuted || nativeMutedByPolicy || nativeMutedByGate;
    if (!video.muted) {
      const gateVol =
        activeAudioPolicy === 'preserve_native'
          ? activeSilenceGateInfo.multiplier
          : 1;
      video.volume = Math.max(0, Math.min(1, gateVol));
    }
    const trimBase = isSequenceMasterSpine
      ? masterSpineMetrics.trimIn
      : activePlaybackSlot.trimInSeconds;
    const targetSec = Math.max(0, trimBase + activeShotElapsed);
    if (Number.isFinite(video.duration) && video.duration > 0) {
      const clampedTarget = Math.min(video.duration - 0.05, targetSec);
      if (clampedTarget >= 0 && Math.abs(video.currentTime - clampedTarget) > 0.35) {
        try {
          video.currentTime = clampedTarget;
        } catch (err) {
          console.warn('[FinishingTimelineRoom] Video seek warning:', err);
        }
      }
    }

    if (isPlaying) {
      void video.play().catch((err) => {
        console.warn('[FinishingTimelineRoom] Video play interrupted:', err);
      });
    } else {
      video.pause();
    }
  }, [
    activeAudioPolicy,
    activeMedia.playableUrl,
    activePlaybackSlot,
    activeShotElapsed,
    activeSilenceGateInfo.activeWindow,
    activeSilenceGateInfo.multiplier,
    failedVideoUrls,
    isPlaying,
    isRoomToneMuted,
    isSequenceMasterSpine,
    masterSpineMetrics.trimIn,
  ]);

  // Transition opacity feel for cross_dissolve / dip_to_espresso during preview
  const activeTransitionOpacity = useMemo(() => {
    if (!activePlaybackSlot) return 1;
    const { transition, effectiveDuration } = activePlaybackSlot;
    if (transition !== 'cross_dissolve' && transition !== 'dip_to_espresso') {
      return 1;
    }
    const fadeWindow = Math.min(0.45, effectiveDuration * 0.25);
    if (fadeWindow <= 0) return 1;
    if (activeShotElapsed < fadeWindow) {
      return Math.max(0.18, activeShotElapsed / fadeWindow);
    }
    const remaining = effectiveDuration - activeShotElapsed;
    if (remaining < fadeWindow) {
      return Math.max(0.18, remaining / fadeWindow);
    }
    return 1;
  }, [activePlaybackSlot, activeShotElapsed]);

  // Detect any A1 dialogue clips overlapping the playhead due to J/L-cut shifts
  const activeDialogueAudioLabel = useMemo(() => {
    if (timelineData.slots.length === 0) return null;
    for (const slot of timelineData.slots) {
      const audioStart = Math.max(0, slot.startSec + slot.jlOffsetSeconds);
      const audioEnd = audioStart + slot.effectiveDuration;
      if (clampedPlayhead >= audioStart && clampedPlayhead <= audioEnd) {
        const line = slot.shot.dialogue_line.trim();
        const speaker = slot.shot.speaker_name.trim();
        if (line || speaker) {
          return {
            shotNumber: slot.shot.shot_number,
            speaker,
            line,
            jlOffset: slot.jlOffsetSeconds,
          };
        }
      }
    }
    return null;
  }, [clampedPlayhead, timelineData.slots]);

  const activeMusicTrackUrl = isSafeExternalHttpUrl(
    finishingProfile.music_track_url
  )
    ? finishingProfile.music_track_url!.trim()
    : null;
  const playableMusicPreviewUrl = activeMusicTrackUrl ?? ephemeralMusicDataUrl;
  const effectiveMusicVolumeDb = clampMusicVolumeDb(
    finishingProfile.music_volume_db
  );
  const effectiveMusicAutoDuck = finishingProfile.music_auto_duck !== false;
  const activeMusicInteractionId =
    finishingProfile.music_interaction_id?.trim() || null;
  const activeMusicTitle =
    finishingProfile.music_title?.trim() || 'Untitled Score';

  const effectiveEpisodeKey = episodePlan?.id ?? finishingProfile.episode_plan_id;
  useEffect(() => {
    setEphemeralMusicDataUrl(null);
  }, [seriesId, effectiveEpisodeKey]);
  const defaultLyriaModel: OdinLyriaModelSlug =
    timelineData.totalDurationSeconds >= 35
      ? 'lyria-4'
      : 'lyria-3-clip-preview';
  const activeLyriaModel: OdinLyriaModelSlug =
    lyriaModelSelection?.episodeKey === effectiveEpisodeKey
      ? lyriaModelSelection.model
      : defaultLyriaModel;

  const isPlaybackDialogueActive = useMemo(() => {
    if (activeDialogueAudioLabel !== null) return true;
    if (!activePlaybackSlot) return false;
    if (activePlaybackSlot.shot.dialogue_line.trim().length > 0) return true;
    return isShotTtsLocked(activePlaybackSlot.shot);
  }, [activeDialogueAudioLabel, activePlaybackSlot]);

  const isLiveMusicDucked =
    Boolean(playableMusicPreviewUrl) &&
    effectiveMusicAutoDuck &&
    isPlaying &&
    isPlaybackDialogueActive;
  const livePreviewMusicDb =
    effectiveMusicVolumeDb + (isLiveMusicDucked ? AUTO_DUCK_DELTA_DB : 0);

  // Sync A3 music <audio> element volume, -10 dB live auto-ducking & timeline playhead
  useEffect(() => {
    const audio = musicAudioRef.current;
    if (!audio || !playableMusicPreviewUrl) {
      wasTimelinePlayingRef.current = isPlaying;
      return;
    }

    audio.muted = isRoomToneMuted;
    const bedGateMultiplier =
      activeSilenceGateInfo.activeWindow !== null &&
      (activeAudioPolicy === 'preserve_native' ||
        activeAudioPolicy === 'mute_bed_under_gates' ||
        activeAudioPolicy === 'foley_score_only')
        ? activeSilenceGateInfo.multiplier
        : 1;
    audio.volume = dbToLinearGain(livePreviewMusicDb) * bedGateMultiplier;

    const wasPlaying = wasTimelinePlayingRef.current;
    wasTimelinePlayingRef.current = isPlaying;

    if (isPlaying) {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        const targetSec =
          clampedPlayhead < audio.duration - 0.1
            ? clampedPlayhead
            : clampedPlayhead % audio.duration;
        if (Math.abs(audio.currentTime - targetSec) > 0.45) {
          try {
            audio.currentTime = targetSec;
          } catch (err) {
            console.warn('[FinishingTimelineRoom] Music audio seek warning:', err);
          }
        }
      }
      if (audio.paused) {
        void audio.play().catch((err) => {
          console.warn(
            '[FinishingTimelineRoom] Music audio play interrupted:',
            err
          );
        });
      }
    } else if (wasPlaying && !audio.paused) {
      audio.pause();
    }
  }, [
    activeAudioPolicy,
    activeSilenceGateInfo.activeWindow,
    activeSilenceGateInfo.multiplier,
    playableMusicPreviewUrl,
    clampedPlayhead,
    isPlaying,
    isRoomToneMuted,
    livePreviewMusicDb,
  ]);

  const applyLoadedMusicTrack = useCallback(
    async (params: {
      trackUrl: string;
      title: string;
      interactionId: string | null;
      successMessage: string;
    }) => {
      const currentProfile = finishingProfileRef.current;
      const nextProfile: ForgeFinishingProfile = {
        ...currentProfile,
        music_track_url: params.trackUrl,
        music_title: params.title,
        music_volume_db: clampMusicVolumeDb(currentProfile.music_volume_db),
        music_auto_duck: currentProfile.music_auto_duck !== false,
        music_interaction_id: params.interactionId,
        updated_at: new Date().toISOString(),
      };
      onUpdateProfile(nextProfile);
      setEphemeralMusicDataUrl(null);
      setMusicTitleInput(params.title);
      setMusicError(null);
      try {
        await onPersistProfile(nextProfile);
        setMusicStatusMessage(
          `${params.successMessage} Saved to episode profile.`
        );
      } catch (err) {
        console.warn(
          '[FinishingTimelineRoom] Music track loaded locally; profile save warning:',
          err
        );
        setMusicStatusMessage(
          `${params.successMessage} Click Save Finishing Profile to persist.`
        );
      }
    },
    [onPersistProfile, onUpdateProfile]
  );

  // Poll async Lyria 202 jobs cleanly until completed or failed
  useEffect(() => {
    if (!lyriaPollJob) {
      if (lyriaPollTimerRef.current) {
        clearInterval(lyriaPollTimerRef.current);
        lyriaPollTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let pollCount = 0;
    const controller = new AbortController();

    const stopPolling = () => {
      if (lyriaPollTimerRef.current) {
        clearInterval(lyriaPollTimerRef.current);
        lyriaPollTimerRef.current = null;
      }
    };

    const pollOnce = async () => {
      pollCount += 1;
      if (pollCount > LYRIA_MAX_POLLS) {
        stopPolling();
        if (!cancelled) {
          setLyriaPollJob(null);
          setIsGeneratingMusic(false);
          setMusicError(
            'Lyria score generation timed out. Check your connection or try generating again.'
          );
        }
        return;
      }

      try {
        const byokHeaders = getByokHeaderForProvider('gemini_veo');
        const params = new URLSearchParams({
          interactionId: lyriaPollJob.interactionId,
          seriesId: lyriaPollJob.seriesId,
          episodeNumber: String(lyriaPollJob.episodeNumber),
          title: lyriaPollJob.title,
        });
        if (lyriaPollJob.episodePlanId) {
          params.set('episodePlanId', lyriaPollJob.episodePlanId);
        }
        if (lyriaPollJob.holdId) {
          params.set('holdId', lyriaPollJob.holdId);
        }
        const res = await fetch(`/api/forge/audio/music?${params.toString()}`, {
          method: 'GET',
          headers: byokHeaders,
          cache: 'no-store',
          signal: controller.signal,
        });
        if (cancelled) return;

        const payload: unknown = await res.json().catch((err: unknown) => {
          console.warn(
            '[FinishingTimelineRoom] Non-JSON Lyria poll response:',
            err
          );
          return null;
        });
        if (cancelled) return;

        const parsed = parseMusicApiResponse(payload);
        if (!res.ok) {
          stopPolling();
          setLyriaPollJob(null);
          setIsGeneratingMusic(false);
          setMusicError(
            sanitizeUiErrorMessage(
              parsed.errorMessage,
              'Lyria score generation failed while polling status.'
            )
          );
          return;
        }

        if (parsed.status === 'failed' || parsed.status === 'error') {
          stopPolling();
          setLyriaPollJob(null);
          setIsGeneratingMusic(false);
          setMusicError(
            sanitizeUiErrorMessage(
              parsed.errorMessage,
              'Lyria could not finish generating this score.'
            )
          );
          emitSparkWalletUpdated();
          return;
        }

        if (parsed.trackUrl) {
          stopPolling();
          setLyriaPollJob(null);
          setIsGeneratingMusic(false);
          emitSparkWalletUpdated();
          const finalInteractionId =
            lyriaPollJob.lyriaModel === 'lyria-4'
              ? (parsed.interactionId ?? lyriaPollJob.interactionId)
              : null;
          await applyLoadedMusicTrack({
            trackUrl: parsed.trackUrl,
            title: parsed.title ?? lyriaPollJob.title,
            interactionId: finalInteractionId,
            successMessage: `Generated "${parsed.title ?? lyriaPollJob.title}".`,
          });
        } else if (parsed.ephemeralDataUrl) {
          stopPolling();
          setLyriaPollJob(null);
          setIsGeneratingMusic(false);
          emitSparkWalletUpdated();
          setEphemeralMusicDataUrl(parsed.ephemeralDataUrl);
          setMusicTitleInput(parsed.title ?? lyriaPollJob.title);
          setMusicError(null);
          setMusicStatusMessage(
            `Local score preview ready for "${parsed.title ?? lyriaPollJob.title}". Cloud persistence and FFmpeg mix activate once Migration 0018 is applied.`
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (!cancelled) {
          console.warn('[FinishingTimelineRoom] Lyria polling warning:', err);
        }
      }
    };

    lyriaPollTimerRef.current = setInterval(() => {
      void pollOnce();
    }, LYRIA_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      controller.abort();
      stopPolling();
    };
  }, [applyLoadedMusicTrack, lyriaPollJob]);

  const handleSelectOstPreset = (preset: OdinOstPreset) => {
    setSelectedOstPresetId(preset.id);
    setMusicPrompt(preset.prompt);
    setMusicTitleInput(preset.label);
    setLyriaModelSelection({
      episodeKey: effectiveEpisodeKey,
      model: preset.recommendedModel,
    });
    setMusicError(null);
    setMusicStatusMessage(
      `Loaded "${preset.label}" (${preset.bpm} BPM · ${preset.musicalKey}).`
    );
  };

  const handleGenerateLyriaScore = async (options?: {
    promptOverride?: string;
    modelOverride?: OdinLyriaModelSlug;
    previousInteractionId?: string | null;
  }) => {
    if (isGeneratingMusic || isUploadingMusic || lyriaPollJob) return;

    const targetPrompt = (options?.promptOverride ?? musicPrompt).trim();
    if (!targetPrompt) {
      setMusicError(
        options?.previousInteractionId
          ? 'Enter a stem edit instruction (for example, "Drop drums in the first 5 seconds").'
          : 'Pick a quick-mood preset or write a music prompt before generating.'
      );
      return;
    }

    const targetModel: OdinLyriaModelSlug =
      options?.modelOverride ?? activeLyriaModel;
    const episodeNumber = episodePlan?.episode_number ?? 1;
    const fallbackTitle = options?.previousInteractionId
      ? `${activeMusicTitle} (Stem Edit)`
      : `Ep.${String(episodeNumber).padStart(2, '0')} Score`;
    const cleanTitle = (musicTitleInput.trim() || fallbackTitle).slice(0, 120);

    setIsGeneratingMusic(true);
    setMusicError(null);
    setMusicStatusMessage(
      options?.previousInteractionId
        ? 'Applying Lyria 4 stem edit...'
        : targetModel === 'lyria-4'
          ? 'Composing full Lyria 4 score...'
          : 'Composing 30s Lyria clip...'
    );

    try {
      const byokHeaders = getByokHeaderForProvider('gemini_veo');
      const hasLocalDeviceKey = Boolean(byokHeaders['x-ff-byok-key']);

      // Omit billingMode when no local device key header is attached so the server
      // auto-resolves encrypted cloud BYOK keys at $0 before falling back to Spark Credits.
      const res = await fetch('/api/forge/audio/music', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...byokHeaders,
        },
        body: JSON.stringify({
          mode: 'generate_lyria',
          seriesId,
          episodeNumber,
          episodePlanId: effectiveEpisodeKey,
          title: cleanTitle,
          prompt: targetPrompt,
          lyriaModel: targetModel,
          ...(options?.previousInteractionId
            ? { previousInteractionId: options.previousInteractionId }
            : {}),
          ...(hasLocalDeviceKey ? { billingMode: 'byok' as const } : {}),
        }),
      });

      const payload: unknown = await res.json().catch((err: unknown) => {
        console.warn('[FinishingTimelineRoom] Non-JSON music response:', err);
        return null;
      });
      const parsed = parseMusicApiResponse(payload);

      if (!res.ok) {
        setIsGeneratingMusic(false);
        setMusicStatusMessage(null);
        setMusicError(
          sanitizeUiErrorMessage(
            parsed.errorMessage,
            'Unable to compose score right now. Check your key or Spark balance and try again.'
          )
        );
        return;
      }

      if (
        (res.status === 202 || parsed.status === 'running') &&
        parsed.interactionId
      ) {
        setLyriaPollJob({
          interactionId: parsed.interactionId,
          seriesId,
          episodeNumber,
          episodePlanId: episodePlan?.id ?? '',
          title: parsed.title ?? cleanTitle,
          lyriaModel: targetModel,
          holdId: parsed.holdId,
        });
        setMusicStatusMessage(
          'Lyria is composing your score — polling automatically...'
        );
        if (options?.previousInteractionId) {
          setStemEditInstruction('');
        }
        return;
      }

      if (parsed.trackUrl) {
        setIsGeneratingMusic(false);
        emitSparkWalletUpdated();
        if (options?.previousInteractionId) {
          setStemEditInstruction('');
        }
        const savedInteractionId =
          targetModel === 'lyria-4'
            ? (parsed.interactionId ?? options?.previousInteractionId ?? null)
            : null;
        await applyLoadedMusicTrack({
          trackUrl: parsed.trackUrl,
          title: parsed.title ?? cleanTitle,
          interactionId: savedInteractionId,
          successMessage: options?.previousInteractionId
            ? `Updated stem "${parsed.title ?? cleanTitle}".`
            : `Generated "${parsed.title ?? cleanTitle}".`,
        });
        return;
      }

      if (parsed.ephemeralDataUrl) {
        setIsGeneratingMusic(false);
        emitSparkWalletUpdated();
        if (options?.previousInteractionId) {
          setStemEditInstruction('');
        }
        setEphemeralMusicDataUrl(parsed.ephemeralDataUrl);
        setMusicTitleInput(parsed.title ?? cleanTitle);
        setMusicError(null);
        setMusicStatusMessage(
          `Local score preview ready for "${parsed.title ?? cleanTitle}". Cloud persistence and FFmpeg mix activate once Migration 0018 is applied.`
        );
        return;
      }

      setIsGeneratingMusic(false);
      setMusicStatusMessage(null);
      setMusicError(
        sanitizeUiErrorMessage(
          parsed.errorMessage,
          'Lyria finished without returning an audio track.'
        )
      );
    } catch (err) {
      console.error('[FinishingTimelineRoom] Lyria generation error:', err);
      setIsGeneratingMusic(false);
      setMusicStatusMessage(null);
      setMusicError(
        sanitizeUiErrorMessage(
          err instanceof Error ? err.message : null,
          'Network error while contacting the music studio.'
        )
      );
    }
  };

  const handleUploadCustomMusic = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;

    const resetInput = () => {
      if (musicFileInputRef.current) {
        musicFileInputRef.current.value = '';
      }
    };

    const normalizedMime = file.type.trim().toLowerCase();
    if (
      !ALLOWED_MUSIC_EXT_RE.test(file.name) &&
      !ALLOWED_MUSIC_MIMES.has(normalizedMime)
    ) {
      setMusicError('Upload a valid .mp3, .wav, or .ogg audio file.');
      setMusicStatusMessage(null);
      resetInput();
      return;
    }

    if (file.size <= 0) {
      setMusicError('Selected audio file is empty.');
      setMusicStatusMessage(null);
      resetInput();
      return;
    }

    if (file.size > ODIN_MAX_UPLOAD_AUDIO_BYTES) {
      setMusicError('Audio file exceeds the 15 MB custom score upload limit.');
      setMusicStatusMessage(null);
      resetInput();
      return;
    }

    const cleanTitle = (
      musicTitleInput.trim() ||
      file.name.replace(/\.[^.]+$/, '').trim() ||
      'Custom Score'
    ).slice(0, 120);

    setIsUploadingMusic(true);
    setMusicError(null);
    setMusicStatusMessage(`Uploading "${cleanTitle}"...`);

    try {
      const formData = new FormData();
      formData.append('mode', 'upload_custom');
      formData.append('file', file);
      formData.append('seriesId', seriesId);
      formData.append('episodeNumber', String(episodePlan?.episode_number ?? 1));
      formData.append('title', cleanTitle);

      const res = await fetch('/api/forge/audio/music', {
        method: 'POST',
        body: formData,
      });
      const payload: unknown = await res.json().catch((err: unknown) => {
        console.warn(
          '[FinishingTimelineRoom] Non-JSON custom music upload response:',
          err
        );
        return null;
      });
      const parsed = parseMusicApiResponse(payload);

      if (!res.ok || (!parsed.trackUrl && !parsed.ephemeralDataUrl)) {
        setMusicStatusMessage(null);
        setMusicError(
          sanitizeUiErrorMessage(
            parsed.errorMessage,
            'Unable to upload custom score. Ensure the file is a valid MP3, WAV, or OGG under 15 MB.'
          )
        );
        return;
      }

      if (!parsed.trackUrl && parsed.ephemeralDataUrl) {
        setEphemeralMusicDataUrl(parsed.ephemeralDataUrl);
        setMusicTitleInput(parsed.title ?? cleanTitle);
        setMusicError(null);
        setMusicStatusMessage(
          `Local preview loaded for "${parsed.title ?? cleanTitle}". Cloud persistence and FFmpeg mix activate once Migration 0018 is applied.`
        );
        return;
      }

      if (parsed.trackUrl) {
        await applyLoadedMusicTrack({
          trackUrl: parsed.trackUrl,
          title: parsed.title ?? cleanTitle,
          interactionId: null,
          successMessage: `Uploaded "${parsed.title ?? cleanTitle}".`,
        });
      }
    } catch (err) {
      console.error('[FinishingTimelineRoom] Custom score upload error:', err);
      setMusicStatusMessage(null);
      setMusicError(
        sanitizeUiErrorMessage(
          err instanceof Error ? err.message : null,
          'Network error while uploading custom audio.'
        )
      );
    } finally {
      setIsUploadingMusic(false);
      resetInput();
    }
  };

  const handleClearMusicTrack = () => {
    if (musicAudioRef.current && !musicAudioRef.current.paused) {
      musicAudioRef.current.pause();
    }
    setEphemeralMusicDataUrl(null);
    patchProfile({
      music_track_url: null,
      music_title: null,
      music_interaction_id: null,
    });
    setMusicError(null);
    setMusicStatusMessage('Cleared A3 score track from timeline.');
  };

  const handleCopyNodeRecipe = async () => {
    const p = finishingProfile.lut_parameters;
    const recipeText = `${activeLookMeta.label} (${finishingProfile.fps}fps) — ${activeLookMeta.resolveNodeRecipe} | Settings: Contrast ${p.contrast}%, Warmth ${p.warmth}%, Saturation ${p.saturation}%, Halation ${p.halation}%, 35mm Grain ${p.grain}%`;
    const ok = await copyTextWithFallback(recipeText);
    if (ok) {
      setCopiedRecipe(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedRecipe(false), 2400);
    } else {
      setFeedbackBanner({
        tone: 'error',
        message: 'Clipboard permission denied; copy the DaVinci node recipe manually.',
      });
    }
  };

  const handlePersist = async () => {
    if (localSaving || isSavingProfile) return;
    setLocalSaving(true);
    setFeedbackBanner(null);
    try {
      await onPersistProfile(finishingProfile);
      setFeedbackBanner({
        tone: 'success',
        message:
          'Finishing LUT grade, J/L-cut timeline trims, and room-tone mix saved.',
      });
    } catch (err) {
      console.error('[FinishingTimelineRoom] Failed persisting finishing profile:', err);
      setFeedbackBanner({
        tone: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to save finishing profile right now.',
      });
    } finally {
      setLocalSaving(false);
    }
  };

  const handleDownloadNle = (format: NleExportFormat) => {
    if (!canExportNle) {
      setFeedbackBanner({
        tone: 'info',
        message:
          'Unlock Pro NLE exports (.otio, .xml, .edl) by earning the Maker Lv. 2 Artisan Badge.',
      });
      return;
    }
    if (!episodePlan || orderedShots.length === 0) {
      setFeedbackBanner({
        tone: 'error',
        message: 'Add an episode plan and at least one shot card before exporting.',
      });
      return;
    }

    const flattenedTakes = Object.values(takesByShotId).flat();
    const exportInput = {
      seriesTitle,
      seriesSlug,
      episodePlan,
      shots: orderedShots,
      takes: flattenedTakes,
      finishing: finishingProfile,
    };

    try {
      const artifact =
        format === 'otio'
          ? exportEpisodeToOpenTimelineIO(exportInput)
          : format === 'fcpxml_xmeml'
            ? exportEpisodeToPremiereResolveXml(exportInput)
            : exportEpisodeToCmx3600Edl(exportInput);
      triggerArtifactDownload(artifact);
      setFeedbackBanner({
        tone: 'success',
        message: `Downloaded ${artifact.filename} (${artifact.clipCount} clips · ${artifact.totalDurationSeconds}s @ ${finishingProfile.fps} fps).`,
      });
    } catch (err) {
      console.error('[FinishingTimelineRoom] NLE export failed:', err);
      setFeedbackBanner({
        tone: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Failed generating NLE timeline export.',
      });
    }
  };

  const safeTotalDuration = Math.max(0.5, effectiveTotalDuration);
  const trackWidthPx = Math.max(640, Math.round(safeTotalDuration * 88));
  const playheadPct = Math.min(
    100,
    Math.max(0, (clampedPlayhead / safeTotalDuration) * 100)
  );
  const isCustomRoomToneUrlSafe = isSafeExternalHttpUrl(
    finishingProfile.room_tone_url
  );
  const isBusySaving = localSaving || isSavingProfile;
  const hasAnyDialogue = useMemo(
    () =>
      timelineData.slots.some(
        (slot) =>
          Boolean(slot.shot.dialogue_line.trim()) ||
          isShotTtsLocked(slot.shot)
      ),
    [timelineData.slots]
  );

  const readySlots = useMemo(() => {
    if (isSequenceMasterSpine && shot01Slot && shot01MasterTake) {
      return resolveCloudAssembleClipInfo(shot01MasterTake).ready
        ? [shot01Slot]
        : [];
    }
    return timelineData.slots.filter(
      (slot) => resolveCloudAssembleClipInfo(slot.winningTake).ready
    );
  }, [isSequenceMasterSpine, shot01MasterTake, shot01Slot, timelineData.slots]);

  const assembleShots = useMemo(() => {
    if (isSequenceMasterSpine && shot01Slot && shot01MasterTake) {
      const clipInfo = resolveCloudAssembleClipInfo(shot01MasterTake);
      if (!clipInfo.ready) return [];
      return [
        {
          shotNumber: shot01Slot.shot.shot_number,
          takeId: shot01MasterTake.id,
          clipUrl: clipInfo.safeDirectClipUrl,
          trimStartSec: masterSpineMetrics.trimIn,
          trimDurationSec: Math.min(
            60,
            Math.max(0.5, masterSpineMetrics.effectiveDuration)
          ),
          audioOffsetSec: 0,
          muteClipAudio: activeAudioPolicy === 'foley_score_only',
        },
      ];
    }
    return readySlots.slice(0, 16).map((slot) => {
      const clipInfo = resolveCloudAssembleClipInfo(slot.winningTake);
      const lockedDialogueUrl = isShotTtsLocked(slot.shot)
        ? slot.shot.override_dialogue_audio_url!.trim()
        : null;
      return {
        shotNumber: slot.shot.shot_number,
        takeId: slot.winningTake?.id ?? null,
        clipUrl: clipInfo.safeDirectClipUrl,
        trimStartSec: slot.trimInSeconds,
        trimDurationSec: Math.min(60, Math.max(0.5, slot.effectiveDuration)),
        audioOffsetSec: slot.jlOffsetSeconds,
        muteClipAudio: activeAudioPolicy === 'foley_score_only',
        ...(lockedDialogueUrl
          ? {
              dialogueAudioUrl: lockedDialogueUrl,
              replaceClipAudioWithDialogue:
                slot.shot.dialogue_audio_mode === 'tts_replace_audio',
            }
          : {}),
      };
    });
  }, [
    activeAudioPolicy,
    isSequenceMasterSpine,
    masterSpineMetrics.effectiveDuration,
    masterSpineMetrics.trimIn,
    readySlots,
    shot01MasterTake,
    shot01Slot,
  ]);

  const cost720 = useMemo(
    () => calculateEpisodeAssembleSparkCost('720p', assembleShots.length),
    [assembleShots.length]
  );
  const cost1080 = useMemo(
    () => calculateEpisodeAssembleSparkCost('1080p', assembleShots.length),
    [assembleShots.length]
  );

  const activeEpisodeNumber = episodePlan?.episode_number ?? null;
  const visibleRenderJob = useMemo(() => {
    if (!renderJob || activeEpisodeNumber === null) return null;
    if (
      renderJob.seriesId !== seriesId ||
      renderJob.episodeNumber !== activeEpisodeNumber
    ) {
      return null;
    }
    return renderJob;
  }, [activeEpisodeNumber, renderJob, seriesId]);

  const isJobActive = Boolean(
    visibleRenderJob &&
      (visibleRenderJob.status === 'queued' ||
        visibleRenderJob.status === 'processing')
  );

  const lockedMasterEntries = useMemo(
    () => extractMasterSha256Entries(finishingProfile.leitmotif_notes),
    [finishingProfile.leitmotif_notes]
  );

  const isCurrentMasterShaLocked = useMemo(() => {
    const hash = visibleRenderJob?.masterSha256?.trim().toLowerCase();
    if (!hash) return false;
    return lockedMasterEntries.some((entry) => entry.sha256 === hash);
  }, [lockedMasterEntries, visibleRenderJob?.masterSha256]);

  const activeRoomToneDisplayLabel =
    finishingProfile.room_tone_preset === 'custom_url'
      ? 'Custom Room Tone Bed'
      : activeRoomToneMeta.label;

  // Mount / episode auto-sync for cross-device Cloud Master status
  useEffect(() => {
    if (!seriesId || activeEpisodeNumber === null) {
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    const syncLatestJob = async () => {
      try {
        const res = await fetch(
          `/api/forge/finish/status?seriesId=${encodeURIComponent(
            seriesId
          )}&episodeNumber=${activeEpisodeNumber}`,
          {
            cache: 'no-store',
            signal: controller.signal,
          }
        );
        if (cancelled) return;
        if (res.status === 401 || res.status === 404) {
          setRenderJob((prev) =>
            prev &&
            prev.seriesId === seriesId &&
            prev.episodeNumber === activeEpisodeNumber
              ? null
              : prev
          );
          return;
        }
        if (!res.ok) return;

        const data: unknown = await res.json();
        if (cancelled) return;
        const job = parseEpisodeRenderJobSummary(data, {
          seriesId,
          episodeNumber: activeEpisodeNumber,
        });
        if (job && !isRenderJobExpired(job)) {
          setRenderJob(job);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (!cancelled) {
          console.warn(
            '[FinishingTimelineRoom] Cloud master status sync skipped:',
            err
          );
        }
      }
    };

    void syncLatestJob();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeEpisodeNumber, seriesId]);

  // Live polling every 3s while queued or processing
  const pollingJobId =
    visibleRenderJob && isJobActive ? visibleRenderJob.jobId : null;
  const pollingFallbackToken =
    visibleRenderJob && isJobActive
      ? (visibleRenderJob.fallbackToken ?? null)
      : null;

  useEffect(() => {
    if (!pollingJobId || activeEpisodeNumber === null) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    const query = new URLSearchParams({ jobId: pollingJobId });
    if (pollingFallbackToken) {
      query.set('fallbackToken', pollingFallbackToken);
    }

    let cancelled = false;

    const pollOnce = async () => {
      try {
        const res = await fetch(`/api/forge/finish/status?${query.toString()}`, {
          cache: 'no-store',
        });
        if (cancelled || !res.ok) {
          return;
        }
        const data: unknown = await res.json();
        if (cancelled) return;
        const nextJob = parseEpisodeRenderJobSummary(data, {
          seriesId,
          episodeNumber: activeEpisodeNumber,
          fallbackTokenHint: pollingFallbackToken,
        });
        if (!nextJob) return;

        setRenderJob(nextJob);
        if (nextJob.status === 'succeeded' || nextJob.status === 'failed') {
          if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          emitSparkWalletUpdated();
        }
      } catch (err) {
        if (!cancelled) {
          console.warn(
            '[FinishingTimelineRoom] Cloud master polling warning:',
            err
          );
        }
      }
    };

    pollTimerRef.current = setInterval(() => {
      void pollOnce();
    }, 3000);

    return () => {
      cancelled = true;
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [activeEpisodeNumber, pollingFallbackToken, pollingJobId, seriesId]);

  const handleAssembleMaster = async () => {
    if (
      !episodePlan ||
      assembleShots.length === 0 ||
      isDispatchingAssemble ||
      isJobActive
    ) {
      return;
    }

    setIsDispatchingAssemble(true);
    setAssembleError(null);
    setFeedbackBanner(null);

    try {
      const response = await fetch('/api/forge/finish/assemble', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          seriesId,
          episodeNumber: episodePlan.episode_number,
          aspectRatio: episodePlan.target_aspect_ratio,
          resolution: assembleResolution,
          lookPresetSlug: finishingProfile.look_preset_slug,
          lutPreset: mapLookIdToWorkerLut(finishingProfile.look_preset_slug),
          grainEnabled: shouldEnableWorkerGrain(
            finishingProfile.look_preset_slug,
            finishingProfile.lut_parameters.grain
          ),
          roomTonePreset: mapRoomToneIdToWorkerPreset(
            finishingProfile.room_tone_preset
          ),
          ...(activeMusicTrackUrl
            ? {
                musicTrackUrl: activeMusicTrackUrl,
                musicVolumeDb: effectiveMusicVolumeDb,
                musicAutoDuck: effectiveMusicAutoDuck,
              }
            : {}),
          silenceWindows: activeSilenceWindows,
          impactFlashes: activeImpactFlashes,
          spotFoleyCues: activeSpotFoleyCues,
          audioPolicy: activeAudioPolicy,
          staticPaperTexture: staticPaperTextureEnabled,
          shots: assembleShots,
        }),
      });

      const payload: unknown = await response.json().catch((err) => {
        console.warn('[FinishingTimelineRoom] Non-JSON assemble response:', err);
        return null;
      });

      if (!response.ok) {
        const messageCandidate = isPlainRecord(payload)
          ? typeof payload.error === 'string'
            ? payload.error
            : typeof payload.message === 'string'
              ? payload.message
              : null
          : null;
        setAssembleError(
          sanitizeUiErrorMessage(
            messageCandidate,
            'Cloud assembly could not start right now. Please try again in a moment.'
          )
        );
        return;
      }

      const job = parseEpisodeRenderJobSummary(payload, {
        seriesId,
        episodeNumber: episodePlan.episode_number,
      });

      if (!job) {
        setAssembleError(
          'Cloud assembly started, but status details were incomplete. Refresh shortly to sync.'
        );
        emitSparkWalletUpdated();
        return;
      }

      setRenderJob(job);
      emitSparkWalletUpdated();
    } catch (err) {
      console.error('[FinishingTimelineRoom] Cloud assembly dispatch failed:', err);
      setAssembleError(
        sanitizeUiErrorMessage(
          err instanceof Error ? err.message : null,
          'Unable to reach Cloud Master press right now.'
        )
      );
    } finally {
      setIsDispatchingAssemble(false);
    }
  };

  const handleLockMasterSha256 = async () => {
    const hash = visibleRenderJob?.masterSha256;
    if (
      !visibleRenderJob ||
      !hash ||
      isLockingMasterSha ||
      isCurrentMasterShaLocked
    ) {
      return;
    }

    const nextNotes = upsertMasterSha256InNotes(
      finishingProfile.leitmotif_notes,
      hash,
      visibleRenderJob.resolution,
      visibleRenderJob.episodeNumber
    );
    const nextProfile: ForgeFinishingProfile = {
      ...finishingProfile,
      leitmotif_notes: nextNotes,
      updated_at: new Date().toISOString(),
    };

    setIsLockingMasterSha(true);
    setAssembleError(null);
    try {
      onUpdateProfile(nextProfile);
      await onPersistProfile(nextProfile);
      setFeedbackBanner({
        tone: 'success',
        message: 'Master MP4 SHA-256 provenance locked to Show Bible.',
      });
    } catch (err) {
      console.error('[FinishingTimelineRoom] Failed locking master SHA-256:', err);
      setFeedbackBanner({
        tone: 'error',
        message: sanitizeUiErrorMessage(
          err instanceof Error ? err.message : null,
          'Unable to lock Master SHA-256 right now.'
        ),
      });
    } finally {
      setIsLockingMasterSha(false);
    }
  };

  return (
    <section
      aria-label="Multi-Track Finishing & NLE Export Room"
      className="space-y-1 sm:space-y-5 min-w-0 text-[#191817]"
    >
      {/* Inline SVG <feTurbulence> Definition for Optical 35mm Grain */}
      <svg
        aria-hidden="true"
        className="pointer-events-none fixed h-0 w-0 overflow-hidden"
      >
        <defs>
          <filter id={grainFilterId}>
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.82"
              numOctaves="2"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
          </filter>
        </defs>
      </svg>

      {/* 1. Top Unified Film Grade Screening Stage (#161514 Selective Cinema Frame) */}
      <div className="flex flex-col gap-2 sm:gap-4 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-0.5 sm:p-5 min-w-0 shadow-[0_6px_24px_rgba(25,24,23,0.05)]">
        <div className="order-2 sm:order-1 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2 sm:gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] whitespace-nowrap">
                <Clapperboard className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span className="sm:hidden">Film Grade</span>
                <span className="hidden sm:inline">Unified Film Grade Stage</span>
              </span>
              {isCurator && (
                <span className="hidden sm:inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                  Curator View
                </span>
              )}
              {episodePlan && (
                <span className="truncate text-[11px] sm:text-xs font-semibold text-[#57534E] tabular-nums">
                  S{String(episodePlan.season_number).padStart(2, '0')}E
                  {String(episodePlan.episode_number).padStart(2, '0')}
                  <span className="hidden sm:inline"> · {episodePlan.title}</span>
                </span>
              )}
            </div>
            <h3 className="hidden sm:block font-serif text-lg sm:text-xl font-medium text-[#191817]">
              Cross-Model Optical Print &amp; Room-Tone Preview
            </h3>
          </div>

          <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setBypassLook((prev) => !prev)}
              aria-pressed={bypassLook}
              className={`inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-full border px-2.5 sm:px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                bypassLook
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                  : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
              }`}
            >
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">{bypassLook ? 'Raw Ungraded' : 'A/B Bypass'}</span>
              <span className="hidden sm:inline">{bypassLook ? 'Viewing Raw Ungraded' : 'A/B Bypass LUT'}</span>
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              aria-pressed={isRoomToneMuted}
              className="inline-flex min-h-[44px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-2.5 sm:px-3.5 text-xs font-semibold text-[#191817] whitespace-nowrap transition-colors hover:bg-[#ECE9E1]"
            >
              {isRoomToneMuted || finishingProfile.room_tone_preset === 'none' ? (
                <VolumeX className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
              )}
              <span className="sm:hidden">
                {finishingProfile.room_tone_preset === 'none'
                  ? 'Dry Audio'
                  : isRoomToneMuted
                    ? 'Muted'
                    : 'Room Tone'}
              </span>
              <span className="hidden sm:inline">
                {finishingProfile.room_tone_preset === 'none'
                  ? 'Dry Audio'
                  : isRoomToneMuted
                    ? 'Room Tone Muted'
                    : 'Room Tone Live'}
              </span>
            </button>
          </div>
        </div>

        {/* Matted Espresso Stage */}
        {!activePlaybackSlot ? (
          <div
            data-primary-work-stage="true"
            className="order-1 sm:order-2 flex aspect-video max-h-[220px] sm:max-h-[340px] w-full flex-col items-center justify-center rounded-xl border border-[#FAF9F6]/15 bg-[#161514] px-4 py-6 text-center space-y-2"
          >
            <Film className="mx-auto h-7 w-7 text-[#C7C2B8]" aria-hidden="true" />
            <p className="font-serif text-base font-medium text-[#FAF9F6]">
              No Sequenced Shots for This Episode Yet
            </p>
            <p className="mx-auto max-w-md text-xs text-[#C7C2B8]">
              Add shot cards in the Shot Sequencer room to unlock real-time LUT look matching, J/L-cut timeline trims, and DaVinci / Premiere / EDL exports.
            </p>
          </div>
        ) : (
          <div className="order-1 sm:order-2 rounded-2xl border border-[#DCD9D0] bg-[#ECEAE4] p-0.5 sm:p-3">
            <div className="rounded-xl bg-[#161514] p-1 sm:p-5 space-y-2 sm:space-y-3">
              {/* Viewport Frame */}
              <div className="flex items-center justify-center">
                <div
                  data-primary-work-stage="true"
                  style={{
                    aspectRatio: activeAspectMetrics.cssRatio,
                    maxWidth: `min(100%, ${Math.round(340 * activeAspectMetrics.numeric)}px)`,
                  }}
                  className={`relative aspect-video max-h-[220px] sm:max-h-[340px] max-w-full overflow-hidden rounded-lg border border-[#FAF9F6]/15 bg-[#161514] shadow-[0_18px_48px_rgba(0,0,0,0.45)] ${
                    activeAspectMetrics.numeric < 1
                      ? 'h-[220px] sm:h-[340px] w-auto'
                      : 'w-full'
                  }`}
                >
                  {/* Picture Layer with CSS Optical Grade + Live 83ms B&W Impact Flash */}
                  <div
                    style={{
                      filter: activeMonitorFilterCss,
                      opacity: activeTransitionOpacity,
                    }}
                    className="h-full w-full transition-opacity duration-75"
                  >
                    {activeMedia.playableUrl &&
                    !failedVideoUrls[activeMedia.playableUrl] ? (
                      <video
                        ref={finishingVideoRef}
                        key={activePrimaryTake?.id ?? activePlaybackSlot.shot.id}
                        src={activeMedia.playableUrl}
                        playsInline
                        muted={isRoomToneMuted}
                        poster={activeStagePosterUrl ?? undefined}
                        onError={() => {
                          const brokenUrl = activeMedia.playableUrl;
                          if (!brokenUrl) return;
                          setFailedVideoUrls((prev) => ({
                            ...prev,
                            [brokenUrl]: true,
                          }));
                        }}
                        className="h-full w-full object-cover"
                      />
                    ) : activeStagePosterUrl &&
                      !failedPosterUrls[activeStagePosterUrl] ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={activeStagePosterUrl}
                        alt={`Shot ${activePlaybackSlot.shot.shot_number} screening frame`}
                        onError={() => {
                          const broken = activeStagePosterUrl;
                          setFailedPosterUrls((prev) => ({
                            ...prev,
                            [broken]: true,
                          }));
                        }}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col justify-between bg-[#161514] p-4 sm:p-6 text-[#FAF9F6]">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#FAF9F6]/15 pb-2">
                          <span className="rounded-full bg-[#FAF9F6]/10 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums">
                            Sh. {String(activePlaybackSlot.shot.shot_number).padStart(2, '0')} ·{' '}
                            {activePlaybackSlot.shot.aspect_ratio}
                          </span>
                          <span className="text-[11px] text-[#FAF9F6]/70">
                            {activePlaybackSlot.shot.target_model}
                          </span>
                        </div>
                        <div className="my-auto space-y-1.5 text-center">
                          <p className="font-serif text-base sm:text-lg font-medium text-[#FAF9F6]">
                            {activePlaybackSlot.shot.scene_slugline ||
                              `Shot ${activePlaybackSlot.shot.shot_number}`}
                          </p>
                          <p className="mx-auto max-w-md line-clamp-2 text-xs text-[#FAF9F6]/70">
                            {activePlaybackSlot.shot.visual_prompt}
                          </p>
                        </div>
                        <div className="text-[11px] text-[#C7C2B8] tabular-nums">
                          Attach a First Frame URL or Winning Take to preview live film pixels
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Warm Paper / Film Toe Overlay */}
                  {!bypassLook && lookVisuals.warmOverlayOpacity > 0 && (
                    <div
                      aria-hidden="true"
                      style={{
                        backgroundColor: '#E59D5C',
                        opacity: lookVisuals.warmOverlayOpacity,
                        mixBlendMode: 'soft-light',
                      }}
                      className="pointer-events-none absolute inset-0"
                    />
                  )}

                  {/* SVG <feTurbulence> 35mm Optical Grain Overlay */}
                  {!bypassLook && lookVisuals.grainOpacity > 0 && (
                    <svg
                      aria-hidden="true"
                      style={{
                        opacity: lookVisuals.grainOpacity,
                        mixBlendMode: 'overlay',
                      }}
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    >
                      <rect
                        width="100%"
                        height="100%"
                        filter={`url(#${grainFilterId})`}
                      />
                    </svg>
                  )}

                  {/* Optical Halation Box-Shadow Glow */}
                  {!bypassLook && lookVisuals.halationGlowCss !== 'none' && (
                    <div
                      aria-hidden="true"
                      style={{ boxShadow: lookVisuals.halationGlowCss }}
                      className="pointer-events-none absolute inset-0"
                    />
                  )}

                  {/* Static Dry-Brush Paper Texture Overlay */}
                  {!bypassLook && staticPaperTextureEnabled && (
                    <div
                      aria-hidden="true"
                      data-testid="static-paper-texture-overlay"
                      style={{
                        backgroundImage: `url("${DRY_BRUSH_PAPER_SVG_URL}")`,
                        backgroundRepeat: 'repeat',
                        opacity: 0.16,
                        mixBlendMode: 'multiply',
                      }}
                      className="pointer-events-none absolute inset-0"
                    />
                  )}

                  {/* Top HUD Badges: Shot/Spine + Beat/J/L Offset + Soundstage Indicators + Look Badge */}
                  <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isSequenceMasterSpine ? (
                        <span className="rounded-full bg-[#191817]/90 px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6] tabular-nums">
                          🎞 Master Spine
                          {activeMasterBeat
                            ? ` · Sh.${String(activeMasterBeat.shotNumber).padStart(2, '0')} (${activeMasterBeat.beatRole})`
                            : ` · ${effectiveTotalDuration.toFixed(1)}s`}
                        </span>
                      ) : (
                        <span className="rounded-full bg-[#191817]/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6] tabular-nums">
                          Sh. {String(activePlaybackSlot.shot.shot_number).padStart(2, '0')} ·{' '}
                          {activePlaybackSlot.effectiveDuration.toFixed(1)}s
                        </span>
                      )}

                      {!isSequenceMasterSpine && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            activePlaybackSlot.jlOffsetSeconds < -0.05
                              ? 'bg-[#3B6E5C] text-[#E6EFEA]'
                              : activePlaybackSlot.jlOffsetSeconds > 0.05
                                ? 'border border-[#C84B31]/40 bg-[#FBF1EE] text-[#A63A22]'
                                : 'bg-[#191817]/80 text-[#FAF9F6]/85'
                          }`}
                        >
                          {activePlaybackSlot.jlOffsetSeconds < -0.05
                            ? `A1 J-Cut ${activePlaybackSlot.jlOffsetSeconds.toFixed(1)}s`
                            : activePlaybackSlot.jlOffsetSeconds > 0.05
                              ? `A1 L-Cut +${activePlaybackSlot.jlOffsetSeconds.toFixed(1)}s`
                              : 'A1 Audio Sync 0.0s'}
                        </span>
                      )}

                      {activeSilenceGateInfo.activeWindow && (
                        <span className="rounded-full border border-[#FAF9F6]/30 bg-[#191817]/90 px-2.5 py-0.5 text-[10px] font-semibold text-[#FAF9F6]">
                          Silence Gate
                        </span>
                      )}

                      {!bypassLook && activeImpactFlash && (
                        <span className="rounded-full border border-[#C84B31]/50 bg-[#FBF1EE] px-2.5 py-0.5 text-[10px] font-semibold text-[#A63A22]">
                          {activeImpactFlash.contrastMode === 'inverted_ink'
                            ? `Impact ${activeImpactFlash.durationFrames}f Invert`
                            : `Impact ${activeImpactFlash.durationFrames}f B&W`}
                        </span>
                      )}
                    </div>

                    <span className="rounded-full bg-[#191817]/85 px-2.5 py-0.5 text-[11px] font-medium text-[#FAF9F6]/90">
                      {bypassLook ? 'RAW BYPASS' : activeLookMeta.shortLabel} ·{' '}
                      {TRANSITION_LABELS[activePlaybackSlot.transition]}
                    </span>
                  </div>

                  {/* Loading / Retry Status Chip for Protected Gemini Clips */}
                  {activeMedia.isLoading && (
                    <div className="pointer-events-none absolute bottom-12 left-3 inline-flex items-center gap-1.5 rounded-full bg-[#191817]/85 px-2.5 py-1 text-[10px] font-semibold text-[#FAF9F6]">
                      <Loader2 className="h-3 w-3 animate-spin text-[#C84B31]" aria-hidden="true" />
                      <span>Streaming clip…</span>
                    </div>
                  )}
                  {!activeMedia.isLoading && activeMedia.errorMessage && (
                    <div className="absolute bottom-3 right-3 z-10">
                      <button
                        type="button"
                        onClick={() => {
                          setFailedVideoUrls({});
                          activeMedia.retryLoad();
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FAF9F6]/25 bg-[#191817]/90 px-3.5 text-[11px] font-semibold text-[#FAF9F6] hover:bg-[#191817]"
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        <span>Retry Clip</span>
                      </button>
                    </div>
                  )}

                  {/* Bottom Subtitle / Active A1 Dialogue Bridge Readout */}
                  {activeDialogueAudioLabel && (
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
                      <div className="max-w-lg rounded-xl bg-[#191817]/88 px-3 py-1.5 text-center text-xs text-[#FAF9F6] shadow">
                        <span className="font-semibold text-[#FAF9F6]">
                          {activeDialogueAudioLabel.speaker
                            ? `${activeDialogueAudioLabel.speaker}: `
                            : `Sh. ${activeDialogueAudioLabel.shotNumber} A1: `}
                        </span>
                        <span className="text-[#FAF9F6]/90">
                          {activeDialogueAudioLabel.line}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Cinema Transport Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 border-t border-[#FAF9F6]/10 pt-2 sm:pt-3 text-[#FAF9F6]">
                <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => handleStepShot(-1)}
                    aria-label="Previous shot"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#FAF9F6]/20 bg-[#191817] text-[#FAF9F6] transition-colors hover:bg-[#FAF9F6]/15"
                  >
                    <SkipBack className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    className="inline-flex min-h-[44px] items-center gap-1.5 sm:gap-2 rounded-full bg-[#FAF9F6] px-3.5 sm:px-5 text-xs font-semibold text-[#191817] whitespace-nowrap transition-colors hover:bg-[#ECE9E1]"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="sm:hidden">Pause</span>
                        <span className="hidden sm:inline">Pause Cut</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="sm:hidden">Play Cut</span>
                        <span className="hidden sm:inline">Play Graded Cut</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleStepShot(1)}
                    aria-label="Next shot"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#FAF9F6]/20 bg-[#191817] text-[#FAF9F6] transition-colors hover:bg-[#FAF9F6]/15"
                  >
                    <SkipForward className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={handleRestart}
                    aria-label="Restart sequence"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#FAF9F6]/20 bg-[#191817] text-[#FAF9F6] transition-colors hover:bg-[#FAF9F6]/15"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs tabular-nums">
                  <span className="rounded-full border border-[#FAF9F6]/15 bg-[#191817] px-3 py-1.5 font-semibold text-[#FAF9F6]">
                    {formatSmpteTimecode(
                      Math.round(clampedPlayhead * finishingProfile.fps),
                      finishingProfile.fps
                    )}{' '}
                    <span className="text-[#FAF9F6]/75">/</span>{' '}
                    {formatSmpteTimecode(
                      Math.round(
                        effectiveTotalDuration * finishingProfile.fps
                      ),
                      finishingProfile.fps
                    )}
                  </span>
                  <span className="hidden sm:inline text-[#FAF9F6]/80">
                    {finishingProfile.fps} fps ·{' '}
                    {finishingProfile.room_tone_preset === 'custom_url'
                      ? 'Custom Audio Bed'
                      : activeRoomToneMeta.label}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Segmented Tool Deck Switcher (< md; all 4 decks stack visibly on md:+) */}
      <nav aria-label="Finishing tool decks" className="md:hidden min-w-0">
        <div
          role="tablist"
          aria-label="Finishing tool decks"
          className="flex min-w-0 flex-nowrap items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-full border border-[#DCD9D0] bg-[#ECE9E1] p-1"
        >
          {FINISHING_MOBILE_DECKS.map((deck) => {
            const isActive = mobileDeck === deck.id;
            return (
              <button
                key={deck.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setMobileDeck(deck.id)}
                className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-[#191817] text-[#FAF9F6] shadow-[0_1px_3px_rgba(25,24,23,0.12)]'
                    : 'text-[#57534E] hover:bg-[#FFFFFF]/70 hover:text-[#191817]'
                }`}
              >
                {deck.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* 2. Cross-Model Unified Film Grade & Grain Matcher Panel */}
      <div className={`rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-4 min-w-0 ${mobileDeck === 'look' ? 'block' : 'hidden md:block'}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
              <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              <span>{canExportNle ? 'Cross-Model Unified Film Grade & Grain Matcher' : 'Film Look Preset'}</span>
            </span>
            <h3 className="mt-0.5 flex flex-wrap items-center gap-2 font-serif text-lg font-medium text-[#191817]">
              <span>{activeLookMeta.label}</span>
              {activeLookMapping.forceGrainDisabled && (
                <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 font-sans text-[11px] font-semibold text-[#3B6E5C]">
                  Zero Grain
                </span>
              )}
            </h3>
            <p className="text-xs text-[#57534E]">{activeLookMeta.description}</p>
          </div>
          {!canExportNle && (
            <button
              type="button"
              onClick={handlePersist}
              disabled={isBusySaving}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 disabled:opacity-60"
            >
              {isBusySaving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isBusySaving ? 'Saving...' : 'Save Look'}</span>
            </button>
          )}
        </div>

        {/* Optical LUT Preset Groups (20 Grades: Anime & 2.5D + 35mm & 70mm Cinema) */}
        <div className="space-y-3.5 min-w-0">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                Anime &amp; 2.5D ({ANIME_LOOK_PRESETS.length})
              </span>
              <span className="text-[11px] text-[#3B6E5C] font-medium">
                Clean cel &amp; gouache grades default to Zero Grain
              </span>
            </div>
            <div className="flex flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap items-center gap-2 min-w-0 pb-0.5 sm:pb-0">
              {ANIME_LOOK_PRESETS.map((preset) => {
                const isSelected = finishingProfile.look_preset_slug === preset.slug;
                const isZeroGrain = resolveWorkerLookMapping(preset.slug).forceGrainDisabled;
                return (
                  <button
                    key={preset.slug}
                    type="button"
                    aria-pressed={isSelected}
                    title={preset.label}
                    onClick={() => handleSelectLookPreset(preset.slug)}
                    className={`inline-flex min-h-[44px] shrink-0 sm:max-w-full items-center gap-2 rounded-full border px-4 text-xs font-semibold whitespace-nowrap transition-colors ${
                      isSelected
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                    }`}
                  >
                    {isSelected && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                        aria-hidden="true"
                      />
                    )}
                    <span>{preset.shortLabel}</span>
                    {isZeroGrain && (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isSelected
                            ? 'bg-[#FAF9F6]/15 text-[#FAF9F6]'
                            : 'bg-[#E6EFEA] text-[#3B6E5C]'
                        }`}
                      >
                        Zero Grain
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 min-w-0 border-t border-[#E2DFD7] pt-3">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
              35mm &amp; 70mm Cinema ({CINEMA_LOOK_PRESETS.length})
            </span>
            <div className="flex flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap items-center gap-2 min-w-0 pb-0.5 sm:pb-0">
              {CINEMA_LOOK_PRESETS.map((preset) => {
                const isSelected = finishingProfile.look_preset_slug === preset.slug;
                const isZeroGrain = resolveWorkerLookMapping(preset.slug).forceGrainDisabled;
                return (
                  <button
                    key={preset.slug}
                    type="button"
                    aria-pressed={isSelected}
                    title={preset.label}
                    onClick={() => handleSelectLookPreset(preset.slug)}
                    className={`inline-flex min-h-[44px] shrink-0 sm:max-w-full items-center gap-2 rounded-full border px-4 text-xs font-semibold whitespace-nowrap transition-colors ${
                      isSelected
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                    }`}
                  >
                    {isSelected && (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                        aria-hidden="true"
                      />
                    )}
                    <span>{preset.shortLabel}</span>
                    {isZeroGrain && (
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isSelected
                            ? 'bg-[#FAF9F6]/15 text-[#FAF9F6]'
                            : 'bg-[#E6EFEA] text-[#3B6E5C]'
                        }`}
                      >
                        Zero Grain
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {activeLookMapping.forceGrainDisabled &&
          finishingProfile.room_tone_preset !== 'none' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 min-w-0">
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold text-[#191817]">
                  Recommendation: Set Procedural Room Tone to{' '}
                  <span className="text-[#3B6E5C]">None</span>
                </p>
                <p className="text-xs leading-relaxed text-[#57534E]">
                  {activeLookMeta.shortLabel} uses Zero Grain and clean digital contrast—switch room tone to None for zero static hiss over cel animation or studio macro audio.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleRoomTonePresetChange('none')}
                className="inline-flex min-h-[44px] w-full sm:w-auto shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
              >
                Set Room Tone: None
              </button>
            </div>
          )}

        {canExportNle && (
          <>
            {/* 5 Crisp Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 min-w-0">
              {LUT_SLIDER_DEFS.map((slider) => {
                const isGrainLockedZero =
                  slider.key === 'grain' && activeLookMapping.forceGrainDisabled;
                const val = isGrainLockedZero
                  ? 0
                  : finishingProfile.lut_parameters[slider.key];
                return (
                  <label
                    key={slider.key}
                    className="flex min-w-0 flex-col justify-between gap-1.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#191817]">
                        {slider.label}
                      </span>
                      <span
                        className={`font-semibold tabular-nums ${
                          isGrainLockedZero ? 'text-[#3B6E5C]' : 'text-[#A63A22]'
                        }`}
                      >
                        {isGrainLockedZero ? 'Zero Grain' : `${val}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={slider.min}
                      max={slider.max}
                      step={1}
                      value={val}
                      disabled={isGrainLockedZero}
                      onChange={(e) =>
                        handleSliderChange(slider.key, Number(e.target.value))
                      }
                      aria-label={`${slider.label} grade slider`}
                      className="min-h-[44px] w-full cursor-pointer accent-[#C84B31] disabled:cursor-not-allowed disabled:opacity-45"
                    />
                  </label>
                );
              })}
            </div>

            {/* Copyable DaVinci Resolve Node Recipe */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F1EFEA] p-3.5">
              <div className="min-w-0 space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  DaVinci Resolve Node Recipe
                </span>
                <p className="text-xs leading-relaxed text-[#191817]">
                  {activeLookMeta.resolveNodeRecipe}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyNodeRecipe}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
              >
                {copiedRecipe ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                    <span>Copied Recipe</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Node Recipe</span>
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </div>

      {/* 3. 4-Lane Soundstage Timeline (V1 Picture, A1 Dialogue J/L-Cut, A2 Room-Tone, A3 Music / OST Score) */}
      <div className={`rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-4 min-w-0 ${mobileDeck === 'timeline' ? 'block' : 'hidden md:block'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
              <Sliders className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              <span>4-Lane Soundstage Timeline</span>
            </span>
            <h3 className="mt-0.5 font-serif text-lg font-medium text-[#191817]">
              V1 Picture · A1 Dialogue · A2 Room Tone · A3 Music / OST
            </h3>
          </div>
          <span className="rounded-full bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817] tabular-nums">
            {isSequenceMasterSpine
              ? `🎞 Sequence Master Spine · 1 V1 Clip · ${masterSpineBeats.length} Beats · ${effectiveTotalDuration.toFixed(1)}s`
              : `${timelineData.slots.length} Clips · ${timelineData.totalDurationSeconds.toFixed(1)}s Master`}
          </span>
        </div>

        {/* Collapsible Odin Soundstage & Editorial Guidance Strip */}
        <div className="min-w-0 overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]">
          <button
            type="button"
            aria-expanded={soundstageGuidanceOpen}
            onClick={() => setSoundstageGuidanceOpen((prev) => !prev)}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors hover:bg-[#ECE9E1]"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <ShieldCheck
                  className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                  aria-hidden="true"
                />
                <span className="font-sans text-xs font-semibold text-[#191817] break-words">
                  Odin Soundstage &amp; Editorial Guidance
                </span>
                {postProdGuidanceRunes.length > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#3B6E5C]">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#3B6E5C]"
                      aria-hidden="true"
                    />
                    <span>
                      {postProdGuidanceRunes.length}{' '}
                      {postProdGuidanceRunes.length === 1 ? 'Rune' : 'Runes'}
                    </span>
                  </span>
                )}
              </span>

              {!soundstageGuidanceOpen && (
                <span className="inline-flex min-w-0 max-w-full items-center overflow-hidden rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 font-sans text-[10px] font-semibold tabular-nums text-[#57534E]">
                  <span className="truncate">{DEFAULT_BROADCAST_MIX_TARGETS}</span>
                </span>
              )}
            </span>

            {soundstageGuidanceOpen ? (
              <ChevronUp
                className="h-4 w-4 shrink-0 text-[#57534E]"
                aria-hidden="true"
              />
            ) : (
              <ChevronDown
                className="h-4 w-4 shrink-0 text-[#57534E]"
                aria-hidden="true"
              />
            )}
          </button>

          {soundstageGuidanceOpen && (
            <div className="min-w-0 space-y-3 border-t border-[#E2DFD7] bg-[#FFFFFF] px-3.5 py-3">
              <div className="min-w-0 space-y-1.5">
                <p className="font-sans text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Default Broadcast Mix Targets
                </p>
                <p className="rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 font-sans text-xs font-medium tabular-nums text-[#191817] break-words">
                  {DEFAULT_BROADCAST_MIX_TARGETS}
                </p>
              </div>

              {postProdGuidanceRunes.length > 0 ? (
                <div className="min-w-0 space-y-2">
                  <p className="font-sans text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                    Active Post-Production Runes ({postProdGuidanceRunes.length})
                  </p>
                  <ul className="grid min-w-0 grid-cols-1 gap-2">
                    {postProdGuidanceRunes.map((rune) => {
                      const directiveSnippet = [
                        rune.rule_payload.prependDirective?.trim(),
                        rune.rule_payload.appendMotionRule?.trim(),
                        rune.rule_payload.audioDeliveryDirective?.trim(),
                      ]
                        .filter(
                          (part): part is string =>
                            Boolean(part && part.length > 0)
                        )
                        .join(' · ');

                      return (
                        <li
                          key={rune.id}
                          className="min-w-0 space-y-1 rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2.5"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#3B6E5C]"
                              aria-hidden="true"
                            />
                            <span className="font-sans text-xs font-semibold text-[#191817] break-words [overflow-wrap:anywhere]">
                              {rune.title}
                            </span>
                            <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 font-sans text-[10px] font-semibold text-[#3B6E5C]">
                              {rune.scope}
                            </span>
                          </div>
                          {directiveSnippet && (
                            <p className="font-sans text-xs leading-relaxed text-[#57534E] break-words [overflow-wrap:anywhere]">
                              {directiveSnippet}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : (
                <p className="font-sans text-xs text-[#57534E] break-words">
                  No active post-production or audio-mix Runes matched for this medium. Standard broadcast targets remain active.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Scrollable Horizontal Multi-Track Container */}
        <div className="min-w-0 overflow-x-auto rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]">
          <div
            style={{ width: `${trackWidthPx + 140}px` }}
            className="min-w-full"
          >
            {/* Time Ruler Row */}
            <div className="flex border-b border-[#E2DFD7] bg-[#ECE9E1]/80">
              <div className="sticky left-0 z-20 w-32 sm:w-36 shrink-0 border-r border-[#E2DFD7] bg-[#FAF9F6] px-3 py-2 text-[11px] font-semibold text-[#57534E] flex items-center">
                Track / Time
              </div>
              <div
                role="button"
                tabIndex={0}
                aria-label="Timeline playhead scrubber"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  if (rect.width <= 0) return;
                  const ratio = Math.min(
                    1,
                    Math.max(0, (e.clientX - rect.left) / rect.width)
                  );
                  handleSeekSeconds(ratio * safeTotalDuration);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    handleSeekSeconds(clampedPlayhead + 0.5);
                  } else if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    handleSeekSeconds(clampedPlayhead - 0.5);
                  }
                }}
                className="relative flex-1 min-h-[44px] cursor-pointer px-0 flex items-center"
              >
                <div className="flex w-full items-center justify-between px-2 text-[10px] font-semibold text-[#57534E] tabular-nums">
                  <span>00:00:00:00</span>
                  <span>
                    {formatSmpteTimecode(
                      Math.round((safeTotalDuration / 2) * finishingProfile.fps),
                      finishingProfile.fps
                    )}
                  </span>
                  <span>
                    {formatSmpteTimecode(
                      Math.round(safeTotalDuration * finishingProfile.fps),
                      finishingProfile.fps
                    )}
                  </span>
                </div>
                {/* Impact Flash Tick Markers on Ruler */}
                {activeImpactFlashes.map((marker) => {
                  const pct = Math.min(100, Math.max(0, (marker.atSec / safeTotalDuration) * 100));
                  return (
                    <span
                      key={marker.id}
                      aria-hidden="true"
                      style={{ left: `${pct}%` }}
                      title={`${marker.label} @ ${marker.atSec.toFixed(2)}s (${marker.durationFrames}f)`}
                      className="pointer-events-none absolute bottom-0 z-10 h-2.5 w-1 -translate-x-1/2 rounded-t bg-[#C84B31]"
                    />
                  );
                })}
                {/* Playhead Cap */}
                <div
                  aria-hidden="true"
                  style={{ left: `${playheadPct}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 z-20 -translate-x-1/2"
                >
                  <div className="mx-auto h-2.5 w-2.5 rotate-45 bg-[#C84B31]" />
                </div>
              </div>
            </div>

            {/* Track Area with Shared Vertical Terracotta Playhead */}
            <div className="relative">
              {/* Lane 1: V1 Picture (Single-V1 Sequence Master Spine OR Atomic Clips) */}
              <div className="flex border-b border-[#E2DFD7]">
                <div className="sticky left-0 z-20 w-32 sm:w-36 shrink-0 border-r border-[#E2DFD7] bg-[#FAF9F6] px-3 py-3 flex flex-col justify-center">
                  <span className="text-xs font-semibold text-[#191817]">
                    V1 Picture
                  </span>
                  <span className="text-[10px] text-[#57534E]">
                    {isSequenceMasterSpine ? 'Single Master Spine' : 'Trimmed Clips'}
                  </span>
                </div>
                <div className="relative min-h-[72px] flex-1 p-1.5">
                  {isSequenceMasterSpine && shot01Slot ? (
                    <div className="relative flex h-[60px] w-full flex-col justify-between overflow-hidden rounded-lg border border-[#191817] bg-[#191817] px-3 py-1.5 text-[#FAF9F6]">
                      <div className="relative z-10 flex items-center justify-between gap-2 text-[11px] font-semibold tabular-nums">
                        <span className="truncate">
                          🎞 Sequence Master Spine
                        </span>
                        <span className="shrink-0 rounded-full bg-[#FAF9F6]/15 px-2 py-0.5 text-[10px] font-semibold">
                          1 Unbroken V1 · {effectiveTotalDuration.toFixed(1)}s
                        </span>
                      </div>
                      <div className="relative h-6 w-full">
                        {masterSpineBeats.length === 0 ? (
                          <span className="text-[10px] text-[#FAF9F6]/70">
                            Continuous spine clip ready for finishing &amp; export
                          </span>
                        ) : (
                          masterSpineBeats.map((beat) => {
                            const leftPct = Math.min(
                              98,
                              Math.max(0, (beat.startSec / safeTotalDuration) * 100)
                            );
                            const widthPct = Math.max(
                              2,
                              Math.min(
                                100 - leftPct,
                                ((beat.endSec - beat.startSec) / safeTotalDuration) * 100
                              )
                            );
                            return (
                              <button
                                key={`${beat.shotId || beat.shotNumber}-${beat.startSec}`}
                                type="button"
                                onClick={() =>
                                  handleSeekSeconds(beat.startSec, beat.shotId || undefined)
                                }
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                }}
                                title={`Sh.${String(beat.shotNumber).padStart(2, '0')} · ${beat.beatRole} (${beat.startSec.toFixed(2)}s–${beat.endSec.toFixed(2)}s)`}
                                className="absolute top-0 bottom-0 flex min-w-[28px] items-center overflow-hidden border-l border-[#FAF9F6]/50 bg-[#FAF9F6]/10 px-1.5 text-left text-[10px] font-semibold text-[#FAF9F6] transition-colors hover:bg-[#FAF9F6]/20"
                              >
                                <span className="truncate tabular-nums">
                                  Sh.{String(beat.shotNumber).padStart(2, '0')} · {beat.beatRole}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ) : (
                    timelineData.slots.map((slot) => (
                      <V1PictureTrackClip
                        key={slot.shot.id}
                        slot={slot}
                        safeTotalDuration={safeTotalDuration}
                        isSelected={slot.shot.id === resolvedSelectedShotId}
                        onSeek={handleSeekSeconds}
                      />
                    ))
                  )}
                </div>
              </div>

              {/* Lane 2: A1 Dialogue J/L-Cut */}
              <div className="flex border-b border-[#E2DFD7]">
                <div className="sticky left-0 z-20 w-32 sm:w-36 shrink-0 border-r border-[#E2DFD7] bg-[#FAF9F6] px-3 py-3 flex flex-col justify-center">
                  <span className="text-xs font-semibold text-[#191817]">
                    A1 Dialogue
                  </span>
                  <span className="text-[10px] text-[#57534E]">
                    J/L-Cut Offset
                  </span>
                </div>
                <div className="relative min-h-[64px] flex-1 p-1.5">
                  {!hasAnyDialogue ? (
                    <div className="flex h-full min-h-[44px] w-full items-center rounded-lg border border-dashed border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs text-[#57534E]">
                      No dialogue lines scripted yet — add lines in Shots
                    </div>
                  ) : (
                    timelineData.slots.map((slot) => {
                      const shiftedStart = Math.max(
                        0,
                        slot.startSec + slot.jlOffsetSeconds
                      );
                      const leftPct = Math.min(
                        96,
                        (shiftedStart / safeTotalDuration) * 100
                      );
                      const rawWidthPct =
                        (slot.effectiveDuration / safeTotalDuration) * 100;
                      const widthPct = Math.max(
                        2,
                        Math.min(100 - leftPct, rawWidthPct)
                      );
                      const isJCut = slot.jlOffsetSeconds < -0.05;
                      const isLCut = slot.jlOffsetSeconds > 0.05;
                      const isSelected = slot.shot.id === resolvedSelectedShotId;
                      const trimmedLine = slot.shot.dialogue_line.trim();
                      const isTtsLocked = isShotTtsLocked(slot.shot);

                      return (
                        <button
                          key={`a1-${slot.shot.id}`}
                          type="button"
                          onClick={() => handleSeekSeconds(slot.startSec, slot.shot.id)}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                          }}
                          className={`absolute top-1.5 bottom-1.5 flex min-h-[44px] min-w-[56px] flex-col justify-between overflow-hidden rounded-lg border px-2 py-1 text-left transition-colors ${
                            isJCut
                              ? 'border-[#3B6E5C] bg-[#E6EFEA] text-[#3B6E5C]'
                              : isLCut
                                ? 'border-[#C84B31] bg-[#C84B31]/10 text-[#A63A22]'
                                : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                          } ${isSelected ? 'ring-1 ring-[#191817] z-[5]' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[10px] font-semibold tabular-nums">
                            <span className="truncate">
                              {slot.shot.speaker_name ||
                                `A1 Sh.${slot.shot.shot_number}`}
                            </span>
                            <span className="shrink-0">
                              {isJCut
                                ? `J ${slot.jlOffsetSeconds.toFixed(1)}s`
                                : isLCut
                                  ? `L +${slot.jlOffsetSeconds.toFixed(1)}s`
                                  : 'Sync'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[10px] opacity-80">
                              {trimmedLine || (isTtsLocked ? 'Voice stem locked' : 'No line')}
                            </span>
                            {isTtsLocked && (
                              <span className="shrink-0 rounded-full bg-[#3B6E5C] px-1.5 py-0.5 text-[9px] font-semibold text-[#E6EFEA]">
                                TTS Locked
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Lane 3: A2 Room Tone */}
              <div className="flex border-b border-[#E2DFD7]">
                <div className="sticky left-0 z-20 w-32 sm:w-36 shrink-0 border-r border-[#E2DFD7] bg-[#FAF9F6] px-3 py-3 flex flex-col justify-center">
                  <span className="text-xs font-semibold text-[#191817]">
                    A2 Room Tone
                  </span>
                  <span className="text-[10px] text-[#57534E]">
                    Continuous Bed
                  </span>
                </div>
                <div className="relative min-h-[54px] flex-1 p-1.5">
                  <div className="flex h-full min-h-[40px] w-full items-center justify-between gap-3 rounded-lg border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 text-xs text-[#3B6E5C]">
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                      <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {finishingProfile.room_tone_preset === 'custom_url'
                          ? finishingProfile.room_tone_url || 'Custom HTTPS Audio Bed'
                          : activeRoomToneMeta.label}
                      </span>
                    </span>
                    {finishingProfile.leitmotif_notes.trim() && (
                      <span className="truncate text-[11px] opacity-85">
                        Motif: {finishingProfile.leitmotif_notes}
                      </span>
                    )}
                  </div>
                  {activeSilenceWindows.map((win) => {
                    const leftPct = Math.min(99, Math.max(0, (win.startSec / safeTotalDuration) * 100));
                    const widthPct = Math.max(
                      1,
                      Math.min(100 - leftPct, ((win.endSec - win.startSec) / safeTotalDuration) * 100)
                    );
                    return (
                      <span
                        key={`a2-sil-${win.id}`}
                        aria-hidden="true"
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        title={`${win.label} (${win.startSec.toFixed(2)}s–${win.endSec.toFixed(2)}s · ${win.fadeMs}ms ramp)`}
                        className="pointer-events-none absolute top-1.5 bottom-1.5 rounded border border-[#191817]/40 bg-[#191817]/20"
                      />
                    );
                  })}
                </div>
              </div>

              {/* Lane 4: A3 Music / OST Score */}
              <div className="flex">
                <div className="sticky left-0 z-20 w-32 sm:w-36 shrink-0 border-r border-[#E2DFD7] bg-[#FAF9F6] px-3 py-3 flex flex-col justify-center">
                  <span className="text-xs font-semibold text-[#191817]">
                    A3 Music / OST
                  </span>
                  <span className="text-[10px] text-[#57534E]">
                    Score &amp; Ducking
                  </span>
                </div>
                <div className="relative min-h-[56px] flex-1 p-1.5">
                  {playableMusicPreviewUrl ? (
                    <div className="flex h-full min-h-[42px] w-full items-center justify-between gap-3 rounded-lg border border-[#C84B31]/30 bg-[#FBF1EE] px-3 text-xs text-[#191817]">
                      <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                        <Music className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                        <span className="truncate">{activeMusicTitle}</span>
                      </span>
                      <div className="flex shrink-0 items-center gap-2 tabular-nums">
                        <span className="rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[10px] font-semibold text-[#191817]">
                          {isLiveMusicDucked
                            ? `${livePreviewMusicDb} dB (Ducked)`
                            : `${effectiveMusicVolumeDb} dB`}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                            effectiveMusicAutoDuck
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]'
                          }`}
                        >
                          {effectiveMusicAutoDuck ? 'Auto-Duck ON' : 'Auto-Duck OFF'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-full min-h-[42px] w-full items-center justify-between gap-3 rounded-lg border border-dashed border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs text-[#57534E]">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Music className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
                        <span className="truncate">
                          No score loaded — compose with Lyria or upload .mp3 / .wav below
                        </span>
                      </span>
                      <span className="shrink-0 text-[10px] font-semibold tabular-nums">
                        {effectiveMusicVolumeDb} dB ·{' '}
                        {effectiveMusicAutoDuck ? 'Auto-Duck ON' : 'Auto-Duck OFF'}
                      </span>
                    </div>
                  )}
                  {activeSilenceWindows.map((win) => {
                    const leftPct = Math.min(99, Math.max(0, (win.startSec / safeTotalDuration) * 100));
                    const widthPct = Math.max(
                      1,
                      Math.min(100 - leftPct, ((win.endSec - win.startSec) / safeTotalDuration) * 100)
                    );
                    return (
                      <span
                        key={`a3-sil-${win.id}`}
                        aria-hidden="true"
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className="pointer-events-none absolute top-1.5 bottom-1.5 rounded border border-[#191817]/40 bg-[#191817]/20"
                      />
                    );
                  })}
                  {activeSpotFoleyCues.map((cue) => {
                    const leftPct = Math.min(99, Math.max(0, (cue.atSec / safeTotalDuration) * 100));
                    return (
                      <span
                        key={`a3-foley-${cue.id}`}
                        aria-hidden="true"
                        style={{ left: `${leftPct}%` }}
                        title={`${cue.label} @ ${cue.atSec.toFixed(2)}s`}
                        className="pointer-events-none absolute top-1 bottom-1 w-1.5 -translate-x-1/2 rounded-full bg-[#3B6E5C]"
                      />
                    );
                  })}
                </div>
              </div>

              {/* Continuous #C84B31 Terracotta Playhead Overlay across all 4 lanes */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 left-32 sm:left-36 right-0"
              >
                <div
                  style={{ left: `${playheadPct}%` }}
                  className="absolute top-0 bottom-0 z-10 w-[2px] -translate-x-1/2 bg-[#C84B31]"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Selected Shot Inline Inspector & Controls (Lv. 2+ Pro Finishing) */}
        {canExportNle && selectedSlot && (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 sm:p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E2DFD7] pb-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6] tabular-nums">
                    <Scissors className="h-3 w-3" aria-hidden="true" />
                    <span>
                      Sh. {String(selectedSlot.shot.shot_number).padStart(2, '0')}
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-[#191817]">
                    {selectedSlot.shot.scene_slugline || 'Selected Shot Edit'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#57534E] tabular-nums">
                  Raw {selectedSlotRawDuration.toFixed(1)}s → Net{' '}
                  <strong className="text-[#191817]">
                    {selectedSlotEffectiveDuration.toFixed(1)}s
                  </strong>{' '}
                  · {selectedSlot.shot.target_model}
                </p>
              </div>

              {onOpenShotKeyframeCanvas && (
                <button
                  type="button"
                  onClick={() => onOpenShotKeyframeCanvas(selectedSlot.shot.id)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
                >
                  <Frame className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                  <span>
                    Frame &amp; Block
                    {selectedSlot.annotationCount > 0
                      ? ` (${selectedSlot.annotationCount})`
                      : ''}
                  </span>
                </button>
              )}
            </div>

            {/* Trim In, Trim Out, Transition, J/L-Cut Offset */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
              {/* Trim In (s) */}
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor={`trim-in-${selectedSlot.shot.id}`}
                    className="font-semibold text-[#191817]"
                  >
                    Trim In (s)
                  </label>
                  <span className="font-semibold text-[#A63A22] tabular-nums">
                    +{selectedSlot.trimInSeconds.toFixed(1)}s
                  </span>
                </div>
                <input
                  id={`trim-in-${selectedSlot.shot.id}`}
                  type="range"
                  min={0}
                  max={Math.max(
                    0,
                    Number(
                      (
                        selectedSlotRawDuration -
                        selectedSlot.trimOutSeconds -
                        0.5
                      ).toFixed(1)
                    )
                  )}
                  step={0.1}
                  value={selectedSlot.trimInSeconds}
                  onChange={(e) =>
                    updateShotDecision(selectedSlot.shot, {
                      trimInSeconds: Number(e.target.value),
                    })
                  }
                  className="min-h-[44px] w-full cursor-pointer accent-[#191817]"
                />
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    aria-label="Decrease Trim In by 0.1 seconds"
                    disabled={selectedSlot.trimInSeconds <= 0}
                    onClick={() => {
                      const maxTrimIn = Math.max(
                        0,
                        Number(
                          (
                            selectedSlotRawDuration -
                            selectedSlot.trimOutSeconds -
                            0.5
                          ).toFixed(1)
                        )
                      );
                      const nextTrimIn = Math.max(
                        0,
                        Math.min(
                          maxTrimIn,
                          Number((selectedSlot.trimInSeconds - 0.1).toFixed(1))
                        )
                      );
                      updateShotDecision(selectedSlot.shot, {
                        trimInSeconds: nextTrimIn,
                      });
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 text-xs font-semibold text-[#191817] tabular-nums transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    -0.1s
                  </button>
                  <button
                    type="button"
                    aria-label="Increase Trim In by 0.1 seconds"
                    disabled={
                      selectedSlot.trimInSeconds >=
                      Math.max(
                        0,
                        Number(
                          (
                            selectedSlotRawDuration -
                            selectedSlot.trimOutSeconds -
                            0.5
                          ).toFixed(1)
                        )
                      )
                    }
                    onClick={() => {
                      const maxTrimIn = Math.max(
                        0,
                        Number(
                          (
                            selectedSlotRawDuration -
                            selectedSlot.trimOutSeconds -
                            0.5
                          ).toFixed(1)
                        )
                      );
                      const nextTrimIn = Math.max(
                        0,
                        Math.min(
                          maxTrimIn,
                          Number((selectedSlot.trimInSeconds + 0.1).toFixed(1))
                        )
                      );
                      updateShotDecision(selectedSlot.shot, {
                        trimInSeconds: nextTrimIn,
                      });
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 text-xs font-semibold text-[#191817] tabular-nums transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    +0.1s
                  </button>
                </div>
              </div>

              {/* Trim Out (s) */}
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor={`trim-out-${selectedSlot.shot.id}`}
                    className="font-semibold text-[#191817]"
                  >
                    Trim Out (s)
                  </label>
                  <span className="font-semibold text-[#A63A22] tabular-nums">
                    -{selectedSlot.trimOutSeconds.toFixed(1)}s
                  </span>
                </div>
                <input
                  id={`trim-out-${selectedSlot.shot.id}`}
                  type="range"
                  min={0}
                  max={Math.max(
                    0,
                    Number(
                      (
                        selectedSlotRawDuration -
                        selectedSlot.trimInSeconds -
                        0.5
                      ).toFixed(1)
                    )
                  )}
                  step={0.1}
                  value={selectedSlot.trimOutSeconds}
                  onChange={(e) =>
                    updateShotDecision(selectedSlot.shot, {
                      trimOutSeconds: Number(e.target.value),
                    })
                  }
                  className="min-h-[44px] w-full cursor-pointer accent-[#191817]"
                />
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    aria-label="Decrease Trim Out by 0.1 seconds"
                    disabled={selectedSlot.trimOutSeconds <= 0}
                    onClick={() => {
                      const maxTrimOut = Math.max(
                        0,
                        Number(
                          (
                            selectedSlotRawDuration -
                            selectedSlot.trimInSeconds -
                            0.5
                          ).toFixed(1)
                        )
                      );
                      const nextTrimOut = Math.max(
                        0,
                        Math.min(
                          maxTrimOut,
                          Number((selectedSlot.trimOutSeconds - 0.1).toFixed(1))
                        )
                      );
                      updateShotDecision(selectedSlot.shot, {
                        trimOutSeconds: nextTrimOut,
                      });
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 text-xs font-semibold text-[#191817] tabular-nums transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    -0.1s
                  </button>
                  <button
                    type="button"
                    aria-label="Increase Trim Out by 0.1 seconds"
                    disabled={
                      selectedSlot.trimOutSeconds >=
                      Math.max(
                        0,
                        Number(
                          (
                            selectedSlotRawDuration -
                            selectedSlot.trimInSeconds -
                            0.5
                          ).toFixed(1)
                        )
                      )
                    }
                    onClick={() => {
                      const maxTrimOut = Math.max(
                        0,
                        Number(
                          (
                            selectedSlotRawDuration -
                            selectedSlot.trimInSeconds -
                            0.5
                          ).toFixed(1)
                        )
                      );
                      const nextTrimOut = Math.max(
                        0,
                        Math.min(
                          maxTrimOut,
                          Number((selectedSlot.trimOutSeconds + 0.1).toFixed(1))
                        )
                      );
                      updateShotDecision(selectedSlot.shot, {
                        trimOutSeconds: nextTrimOut,
                      });
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 text-xs font-semibold text-[#191817] tabular-nums transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    +0.1s
                  </button>
                </div>
              </div>

              {/* Transition */}
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-1.5">
                <label
                  htmlFor={`transition-${selectedSlot.shot.id}`}
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Transition
                </label>
                <select
                  id={`transition-${selectedSlot.shot.id}`}
                  value={selectedSlot.transition}
                  onChange={(e) =>
                    updateShotDecision(selectedSlot.shot, {
                      transition: e.target.value as ShotTransitionKind,
                    })
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-sm font-semibold text-[#191817] focus:border-[#191817] focus:outline-none"
                >
                  <option value="hard_cut">Hard Cut</option>
                  <option value="match_cut">Match Cut</option>
                  <option value="cross_dissolve">Cross Dissolve</option>
                  <option value="dip_to_espresso">Dip to Espresso</option>
                </select>
              </div>

              {/* J/L-Cut Audio Offset (-3.0s .. +3.0s) */}
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label
                    htmlFor={`jl-offset-${selectedSlot.shot.id}`}
                    className="font-semibold text-[#191817]"
                  >
                    J/L-Cut Audio Offset
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      updateShotDecision(selectedSlot.shot, {
                        jlAudioOffsetSeconds: 0,
                      })
                    }
                    className="inline-flex min-h-[44px] items-center rounded-full px-2 text-[11px] font-semibold text-[#A63A22] hover:underline tabular-nums"
                  >
                    {selectedSlot.jlOffsetSeconds < -0.05
                      ? `J ${selectedSlot.jlOffsetSeconds.toFixed(1)}s`
                      : selectedSlot.jlOffsetSeconds > 0.05
                        ? `L +${selectedSlot.jlOffsetSeconds.toFixed(1)}s`
                        : '0.0s Sync'}
                  </button>
                </div>
                <input
                  id={`jl-offset-${selectedSlot.shot.id}`}
                  type="range"
                  min={-3}
                  max={3}
                  step={0.1}
                  value={selectedSlot.jlOffsetSeconds}
                  onChange={(e) =>
                    updateShotDecision(selectedSlot.shot, {
                      jlAudioOffsetSeconds: Number(e.target.value),
                    })
                  }
                  className="min-h-[44px] w-full cursor-pointer accent-[#C84B31]"
                />
              </div>
            </div>

            {/* Room Tone & Leitmotif Notes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-2">
                <label
                  htmlFor="finishing-room-tone-select"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  A2 Continuous Room-Tone Floor
                </label>
                <select
                  id="finishing-room-tone-select"
                  value={finishingProfile.room_tone_preset}
                  onChange={(e) =>
                    handleRoomTonePresetChange(
                      e.target.value as RoomTonePresetSlug
                    )
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-sm font-semibold text-[#191817] focus:border-[#191817] focus:outline-none"
                >
                  {ROOM_TONE_PRESETS.map((tone) => (
                    <option key={tone.slug} value={tone.slug}>
                      {tone.label}
                    </option>
                  ))}
                  <option value="custom_url">Custom External HTTPS Audio URL</option>
                </select>

                {finishingProfile.room_tone_preset === 'custom_url' ? (
                  <div className="space-y-1">
                    <input
                      type="url"
                      value={finishingProfile.room_tone_url ?? ''}
                      onChange={(e) =>
                        patchProfile({
                          room_tone_url: e.target.value.trim() || null,
                        })
                      }
                      placeholder="https://cdn.example.com/room-tone-bed.wav"
                      aria-label="Custom external HTTPS room-tone URL"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                    <p
                      className={`text-[11px] ${
                        isCustomRoomToneUrlSafe
                          ? 'text-[#3B6E5C]'
                          : 'text-[#57534E]'
                      }`}
                    >
                      {isCustomRoomToneUrlSafe
                        ? 'Valid external HTTPS audio bed linked into NLE OTIO/XML exports (browser preview muted safely to prevent CORS failures).'
                        : 'Enter a valid https:// external audio URL to reference in NLE exports (no files stored on FableForge).'}
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#57534E]">
                    {activeRoomToneMeta.description}
                  </p>
                )}
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-2">
                <label
                  htmlFor="finishing-leitmotif-notes"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  A2 Score &amp; Leitmotif Notes
                </label>
                <input
                  id="finishing-leitmotif-notes"
                  type="text"
                  maxLength={240}
                  value={finishingProfile.leitmotif_notes}
                  onChange={(e) =>
                    patchProfile({ leitmotif_notes: e.target.value })
                  }
                  placeholder="e.g., Analog cello drone enters on Sh.03 L-cut; fade under dialogue..."
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
                <p className="text-[11px] text-[#57534E]">
                  Embedded directly into OTIO &amp; Premiere/Resolve XML A2 track metadata comments.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Deck 3 Wrapper: Graphic Soundstage Controls + A3 Music / OST Score */}
      <div className={`space-y-5 min-w-0 ${mobileDeck === 'soundstage' ? 'block' : 'hidden md:block'}`}>
      {/* 3b-0. Graphic Soundstage Controls (Silence Drops, Impact Flashes, Spot-Foley, Audio Policy & Static Dry-Brush Paper) */}
      <div
        aria-label="Graphic Soundstage Controls"
        className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-4 min-w-0"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DFD7] pb-3.5">
          <div className="min-w-0 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
              <Zap className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              <span>Graphic Soundstage Controls</span>
            </span>
            <h3 className="font-serif text-lg font-medium text-[#191817]">
              Silence Drops, Impact Flashes &amp; Spot-Foley
            </h3>
            <p className="text-xs text-[#57534E] tabular-nums">
              Add 15ms silence gates, 2-frame B&amp;W impact flashes (83ms @ 24fps), synthesized spot-Foley hits, audio routing policy, and static dry-brush paper texture.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-semibold text-[#191817] tabular-nums">
              Playhead {clampedPlayhead.toFixed(2)}s
            </span>
            <button
              type="button"
              onClick={handlePersist}
              disabled={isBusySaving}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:opacity-60"
            >
              {isBusySaving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isBusySaving ? 'Saving...' : 'Save Soundstage'}</span>
            </button>
          </div>
        </div>

        {/* Action Row: Silence Drop + Impact Flash + Spot-Foley Chips */}
        <div className="flex flex-col gap-3 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleAddSilenceDrop}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#2E2C29]"
            >
              <span aria-hidden="true">🔇</span>
              <span>+ Silence Drop</span>
            </button>

            <button
              type="button"
              onClick={handleAddImpactFlash}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#191817] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
            >
              <span aria-hidden="true">⚡</span>
              <span>+ 2-Frame B&amp;W Flash</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
              Spot-Foley Cues:
            </span>
            {SPOT_FOLEY_CHIP_DEFS.map((chip) => (
              <button
                key={chip.preset}
                type="button"
                onClick={() => handleAddSpotFoleyCue(chip)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
              >
                <Plus className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>{chip.chipLabel}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 3-Way Audio Policy Selector & Static Dry-Brush Paper Toggle */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 min-w-0">
          <div className="lg:col-span-2 min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
              Audio Policy
            </span>
            <div
              role="group"
              aria-label="Graphic Soundstage audio policy"
              className="grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0"
            >
              {AUDIO_POLICY_OPTIONS.map((opt) => {
                const isSelected = activeAudioPolicy === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isSelected}
                    title={opt.hint}
                    onClick={() => patchProfile({ audio_policy: opt.value })}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-[#57534E]">
              {AUDIO_POLICY_OPTIONS.find((o) => o.value === activeAudioPolicy)?.hint}
            </p>
          </div>

          <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold text-[#191817]">
                Static Dry-Brush Paper
              </p>
              <p className="text-[11px] leading-relaxed text-[#57534E]">
                Applies a subtle non-boiling paper tooth overlay in monitor preview and Cloud Master press.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={staticPaperTextureEnabled}
              aria-label="Toggle Static Dry-Brush Paper texture"
              onClick={() =>
                patchProfile({
                  static_paper_texture_enabled: !staticPaperTextureEnabled,
                })
              }
              className={`inline-flex min-h-[44px] min-w-[68px] shrink-0 items-center justify-center rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                staticPaperTextureEnabled
                  ? 'border-[#3B6E5C] bg-[#3B6E5C] text-[#FAF9F6]'
                  : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#57534E] hover:bg-[#ECE9E1]'
              }`}
            >
              {staticPaperTextureEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* Active Marker Lists */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3 min-w-0">
          {/* Silence Windows List */}
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#191817]">
                Silence Drops ({activeSilenceWindows.length})
              </span>
              <span className="rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#57534E] tabular-nums">
                15ms ramp
              </span>
            </div>
            {activeSilenceWindows.length === 0 ? (
              <p className="text-[11px] text-[#57534E]">
                No silence gates yet. Scrub the playhead and tap + Silence Drop.
              </p>
            ) : (
              <ul className="space-y-2 min-w-0">
                {activeSilenceWindows.map((win) => (
                  <li
                    key={win.id}
                    className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-2 min-w-0"
                  >
                    <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-[10px] font-semibold text-[#57534E]">
                      <span>Start (s)</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0}
                        max={safeTotalDuration}
                        value={win.startSec}
                        aria-label={`${win.label} start seconds`}
                        onChange={(e) =>
                          handleUpdateSilenceDrop(win.id, {
                            startSec: Number(e.target.value),
                          })
                        }
                        className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] px-2 text-base sm:text-sm font-semibold text-[#191817] tabular-nums"
                      />
                    </label>
                    <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-[10px] font-semibold text-[#57534E]">
                      <span>End (s)</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0.1}
                        max={safeTotalDuration}
                        value={win.endSec}
                        aria-label={`${win.label} end seconds`}
                        onChange={(e) =>
                          handleUpdateSilenceDrop(win.id, {
                            endSec: Number(e.target.value),
                          })
                        }
                        className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] px-2 text-base sm:text-sm font-semibold text-[#191817] tabular-nums"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => handleRemoveSilenceDrop(win.id)}
                      aria-label={`Remove ${win.label}`}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#C84B31]/35 bg-[#FFFFFF] text-[#A63A22] transition-colors hover:bg-[#F9ECE8]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Impact Flash Markers List */}
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#191817]">
                Impact Flashes ({activeImpactFlashes.length})
              </span>
              <span className="rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#57534E] tabular-nums">
                83ms @ 24fps
              </span>
            </div>
            {activeImpactFlashes.length === 0 ? (
              <p className="text-[11px] text-[#57534E]">
                No flash markers yet. Tap + 2-Frame B&amp;W Flash to punch impact beats.
              </p>
            ) : (
              <ul className="space-y-2 min-w-0">
                {activeImpactFlashes.map((marker) => (
                  <li
                    key={marker.id}
                    className="space-y-2 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-2 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <label className="flex min-w-[84px] flex-1 flex-col gap-0.5 text-[10px] font-semibold text-[#57534E]">
                        <span>At (s)</span>
                        <input
                          type="number"
                          step={0.04}
                          min={0}
                          max={safeTotalDuration}
                          value={marker.atSec}
                          aria-label={`${marker.label} time seconds`}
                          onChange={(e) =>
                            handleUpdateImpactFlash(marker.id, {
                              atSec: Number(e.target.value),
                            })
                          }
                          className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] px-2 text-base sm:text-sm font-semibold text-[#191817] tabular-nums"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => handlePreviewImpactFlash(marker)}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
                      >
                        Flash
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveImpactFlash(marker.id)}
                        aria-label={`Remove ${marker.label}`}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#C84B31]/35 bg-[#FFFFFF] text-[#A63A22] transition-colors hover:bg-[#F9ECE8]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        aria-pressed={marker.durationFrames === 2}
                        onClick={() =>
                          handleUpdateImpactFlash(marker.id, { durationFrames: 2 })
                        }
                        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border px-3 text-[11px] font-semibold tabular-nums ${
                          marker.durationFrames === 2
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817]'
                        }`}
                      >
                        2f
                      </button>
                      <button
                        type="button"
                        aria-pressed={marker.durationFrames === 3}
                        onClick={() =>
                          handleUpdateImpactFlash(marker.id, { durationFrames: 3 })
                        }
                        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border px-3 text-[11px] font-semibold tabular-nums ${
                          marker.durationFrames === 3
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817]'
                        }`}
                      >
                        3f
                      </button>
                      <button
                        type="button"
                        aria-pressed={marker.contrastMode === 'inverted_ink'}
                        onClick={() =>
                          handleUpdateImpactFlash(marker.id, {
                            contrastMode:
                              marker.contrastMode === 'inverted_ink'
                                ? 'bw_high_contrast'
                                : 'inverted_ink',
                          })
                        }
                        className={`min-h-[44px] rounded-full border px-3 text-[11px] font-semibold ${
                          marker.contrastMode === 'inverted_ink'
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817]'
                        }`}
                      >
                        {marker.contrastMode === 'inverted_ink'
                          ? 'Invert ON'
                          : 'B&W Contrast'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Spot-Foley Cues List */}
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#191817]">
                Spot-Foley Cues ({activeSpotFoleyCues.length})
              </span>
              <span className="rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                WebAudio Synth
              </span>
            </div>
            {activeSpotFoleyCues.length === 0 ? (
              <p className="text-[11px] text-[#57534E]">
                No Foley hits yet. Tap Blink, Cough, Ring Bell, or Sub Crack above.
              </p>
            ) : (
              <ul className="space-y-2 min-w-0">
                {activeSpotFoleyCues.map((cue) => (
                  <li
                    key={cue.id}
                    className="space-y-2 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-2 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="truncate text-xs font-semibold text-[#191817]">
                        {cue.label}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => playSpotFoleyPreview(cue.preset, cue.gainDb)}
                          className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
                        >
                          Play
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveSpotFoleyCue(cue.id)}
                          aria-label={`Remove ${cue.label}`}
                          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#C84B31]/35 bg-[#FFFFFF] text-[#A63A22] transition-colors hover:bg-[#F9ECE8]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-[10px] font-semibold text-[#57534E]">
                        <span>At (s)</span>
                        <input
                          type="number"
                          step={0.05}
                          min={0}
                          max={safeTotalDuration}
                          value={cue.atSec}
                          aria-label={`${cue.label} time seconds`}
                          onChange={(e) =>
                            handleUpdateSpotFoleyCue(cue.id, {
                              atSec: Number(e.target.value),
                            })
                          }
                          className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] px-2 text-base sm:text-sm font-semibold text-[#191817] tabular-nums"
                        />
                      </label>
                      <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-[10px] font-semibold text-[#57534E]">
                        <span>Gain (dB)</span>
                        <input
                          type="number"
                          step={1}
                          min={-24}
                          max={6}
                          value={cue.gainDb}
                          aria-label={`${cue.label} gain decibels`}
                          onChange={(e) =>
                            handleUpdateSpotFoleyCue(cue.id, {
                              gainDb: Number(e.target.value),
                            })
                          }
                          className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] px-2 text-base sm:text-sm font-semibold text-[#191817] tabular-nums"
                        />
                      </label>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* 3a. A3 Music / OST Score & Lyria Co-Producer */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DFD7] pb-3.5">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                <Music className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>A3 Music / OST Score &amp; Lyria Co-Producer</span>
              </span>
              {isGeneratingMusic || lyriaPollJob ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Composing Score</span>
                </span>
              ) : isUploadingMusic ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>Uploading Audio</span>
                </span>
              ) : playableMusicPreviewUrl ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  <span>{activeMusicTrackUrl ? 'Score Loaded' : 'Local Preview'}</span>
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#57534E]">
                  No Score Loaded
                </span>
              )}
            </div>
            <h3 className="font-serif text-lg font-medium text-[#191817]">
              Original Score Synthesis &amp; Auto-Ducking
            </h3>
            <p className="text-xs text-[#57534E] tabular-nums">
              Compose with Google Lyria (auto-picks{' '}
              {timelineData.totalDurationSeconds >= 35 ? 'Lyria 4 Full' : 'Lyria 30s Clip'} for{' '}
              {timelineData.totalDurationSeconds.toFixed(1)}s runtime) or upload your own .mp3 / .wav stem.
            </p>
          </div>

          <button
            type="button"
            onClick={handlePersist}
            disabled={isBusySaving}
            className="inline-flex min-h-[44px] w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:opacity-60"
          >
            {isBusySaving ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isBusySaving ? 'Saving...' : 'Save Score Mix'}</span>
          </button>
        </div>

        {/* 10 Quick-Mood Preset Chips */}
        <div className="space-y-2 min-w-0">
          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
            Quick-Mood Presets ({ODIN_OST_PRESETS.length})
          </span>
          <div className="flex flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap gap-2 min-w-0 pb-0.5 sm:pb-0">
            {ODIN_OST_PRESETS.map((preset) => {
              const isSelected = selectedOstPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isSelected}
                  title={`${preset.label} · ${preset.bpm} BPM · ${preset.musicalKey}`}
                  onClick={() => handleSelectOstPreset(preset)}
                  className={`inline-flex min-h-[44px] shrink-0 sm:max-w-full items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  <span>{preset.label}</span>
                  <span
                    className={`shrink-0 text-[10px] font-medium tabular-nums ${
                      isSelected ? 'text-[#FAF9F6]/80' : 'text-[#57534E]'
                    }`}
                  >
                    {preset.bpm} BPM
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Title & Custom Prompt */}
        <div className="grid grid-cols-1 gap-3 min-w-0">
          <div className="min-w-0 space-y-1.5">
            <label
              htmlFor="finishing-music-title"
              className="block text-xs font-semibold text-[#191817]"
            >
              Score Title
            </label>
            <input
              id="finishing-music-title"
              type="text"
              maxLength={120}
              value={musicTitleInput}
              onChange={(e) => setMusicTitleInput(e.target.value)}
              placeholder="e.g., Sakuga Guitar & Taiko — Ep.01 Cue"
              className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="min-w-0 space-y-1.5">
            <label
              htmlFor="finishing-music-prompt"
              className="block text-xs font-semibold text-[#191817]"
            >
              Custom Music Prompt
            </label>
            <textarea
              id="finishing-music-prompt"
              rows={3}
              maxLength={1200}
              value={musicPrompt}
              onChange={(e) => {
                setMusicPrompt(e.target.value);
                if (selectedOstPresetId) {
                  setSelectedOstPresetId(null);
                }
              }}
              placeholder="Describe instrumentation, tempo (BPM), mood, and arc (e.g., Instrumental only, no vocals, taut bowed strings building into taiko percussion)..."
              className="min-h-[88px] w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 py-2.5 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>
        </div>

        {/* Model Selector Toggle */}
        <div className="space-y-1.5 min-w-0">
          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
            Lyria Synthesis Model
          </span>
          <div
            role="group"
            aria-label="Lyria synthesis model"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0"
          >
            <button
              type="button"
              aria-pressed={activeLyriaModel === 'lyria-3-clip-preview'}
              disabled={isGeneratingMusic || Boolean(lyriaPollJob)}
              onClick={() =>
                setLyriaModelSelection({
                  episodeKey: effectiveEpisodeKey,
                  model: 'lyria-3-clip-preview',
                })
              }
              className={`flex min-h-[44px] w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left text-xs font-semibold transition-colors disabled:opacity-55 ${
                activeLyriaModel === 'lyria-3-clip-preview'
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                  : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
              }`}
            >
              <span>Lyria 30s Clip</span>
              <span
                className={`text-[11px] tabular-nums ${
                  activeLyriaModel === 'lyria-3-clip-preview'
                    ? 'text-[#FAF9F6]/85'
                    : 'text-[#57534E]'
                }`}
              >
                $0 My Key / {ODIN_LYRIA_CLIP_SPARK_COST} ⚡
              </span>
            </button>

            <button
              type="button"
              aria-pressed={activeLyriaModel === 'lyria-4'}
              disabled={isGeneratingMusic || Boolean(lyriaPollJob)}
              onClick={() =>
                setLyriaModelSelection({
                  episodeKey: effectiveEpisodeKey,
                  model: 'lyria-4',
                })
              }
              className={`flex min-h-[44px] w-full min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left text-xs font-semibold transition-colors disabled:opacity-55 ${
                activeLyriaModel === 'lyria-4'
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                  : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
              }`}
            >
              <span>Lyria 4 Full Score + Stem Edit</span>
              <span
                className={`text-[11px] tabular-nums ${
                  activeLyriaModel === 'lyria-4'
                    ? 'text-[#FAF9F6]/85'
                    : 'text-[#57534E]'
                }`}
              >
                $0 My Key / {ODIN_LYRIA_FULL_SPARK_COST} ⚡
              </span>
            </button>
          </div>
        </div>

        {/* Action Buttons: Generate Score + Upload Custom */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 min-w-0">
          <button
            type="button"
            disabled={isGeneratingMusic || isUploadingMusic || Boolean(lyriaPollJob)}
            onClick={() => {
              void handleGenerateLyriaScore();
            }}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-55"
          >
            {isGeneratingMusic || lyriaPollJob ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {lyriaPollJob
                ? 'Polling Score Status...'
                : isGeneratingMusic
                  ? 'Generating Score...'
                  : 'Generate Score'}
            </span>
          </button>

          <input
            ref={musicFileInputRef}
            type="file"
            accept="audio/mpeg,audio/wav,audio/ogg,.mp3,.wav,.ogg"
            onChange={(e) => {
              void handleUploadCustomMusic(e);
            }}
            className="sr-only"
            aria-label="Upload custom audio score file"
          />
          <button
            type="button"
            disabled={isUploadingMusic || isGeneratingMusic || Boolean(lyriaPollJob)}
            onClick={() => musicFileInputRef.current?.click()}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {isUploadingMusic ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {isUploadingMusic
                ? 'Uploading...'
                : 'Upload Custom .mp3 / .wav (≤15 MB · $0)'}
            </span>
          </button>
        </div>

        {/* Conditional Lyria 4 Stem Edit Controls */}
        {activeMusicInteractionId && (
          <div className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3.5 space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3B6E5C]">
                <Wand2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Lyria 4 Stem Edit Ready</span>
              </span>
              <span className="truncate max-w-full text-[11px] font-medium text-[#3B6E5C]/85 tabular-nums">
                Stem ID: {activeMusicInteractionId.slice(0, 18)}
                {activeMusicInteractionId.length > 18 ? '…' : ''}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 min-w-0">
              <input
                type="text"
                maxLength={400}
                value={stemEditInstruction}
                onChange={(e) => setStemEditInstruction(e.target.value)}
                placeholder='Drop drums in the first 5 seconds, or swap guitar for strings...'
                aria-label="Lyria 4 stem edit instruction"
                className="min-h-[44px] w-full min-w-0 flex-1 rounded-xl border border-[#3B6E5C]/25 bg-[#FFFFFF] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
              />
              <button
                type="button"
                disabled={isGeneratingMusic || isUploadingMusic || Boolean(lyriaPollJob)}
                onClick={() => {
                  void handleGenerateLyriaScore({
                    promptOverride: stemEditInstruction,
                    modelOverride: 'lyria-4',
                    previousInteractionId: activeMusicInteractionId,
                  });
                }}
                className="inline-flex min-h-[44px] w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <Wand2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Edit Stem / Section</span>
              </button>
            </div>
          </div>
        )}

        {/* Music Error / Status Messages */}
        {musicError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] px-3.5 py-2.5 text-xs font-medium text-[#A63A22]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{musicError}</span>
          </div>
        )}
        {!musicError && musicStatusMessage && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-2.5 text-xs font-medium text-[#3B6E5C]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{musicStatusMessage}</span>
          </div>
        )}

        {/* Inline Audio Player & Remove Control */}
        {playableMusicPreviewUrl && (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[#191817]">
                  {activeMusicTitle}
                </p>
                <p className="text-[11px] text-[#57534E] tabular-nums">
                  Preview level: {livePreviewMusicDb} dB
                  {isLiveMusicDucked ? ' (ducked -10 dB under dialogue)' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={handleClearMusicTrack}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#C84B31]/35 bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#A63A22] transition-colors hover:bg-[#F9ECE8]"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Remove Score</span>
              </button>
            </div>
            <audio
              ref={musicAudioRef}
              controls
              preload="metadata"
              src={playableMusicPreviewUrl}
              className="w-full"
            />
          </div>
        )}

        {/* Music Level (-28 dB .. -6 dB) & Auto-Duck (-10 dB) Mixer */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
          <label className="flex min-w-0 flex-col justify-between gap-1.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#191817]">
                Music Level (-28 dB .. -6 dB)
              </span>
              <span className="font-semibold text-[#A63A22] tabular-nums">
                {effectiveMusicVolumeDb} dB
              </span>
            </div>
            <input
              type="range"
              min={MIN_MUSIC_DB}
              max={MAX_MUSIC_DB}
              step={1}
              value={effectiveMusicVolumeDb}
              onChange={(e) =>
                patchProfile({
                  music_volume_db: clampMusicVolumeDb(Number(e.target.value)),
                })
              }
              aria-label="A3 music volume level in decibels"
              className="min-h-[44px] w-full cursor-pointer accent-[#C84B31]"
            />
          </label>

          <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold text-[#191817]">
                Auto-Duck Under A1 Dialogue (-10 dB)
              </p>
              <p className="text-[11px] text-[#57534E]">
                Lowers score smoothly during spoken lines in preview and Cloud Master press.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={effectiveMusicAutoDuck}
              aria-label="Toggle Auto-Duck Under A1 Dialogue"
              onClick={() =>
                patchProfile({ music_auto_duck: !effectiveMusicAutoDuck })
              }
              className={`inline-flex min-h-[44px] min-w-[68px] shrink-0 items-center justify-center rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                effectiveMusicAutoDuck
                  ? 'border-[#3B6E5C] bg-[#3B6E5C] text-[#FAF9F6]'
                  : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#57534E] hover:bg-[#ECE9E1]'
              }`}
            >
              {effectiveMusicAutoDuck ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      </div>

      </div>

      {/* Mobile Deck 4 Wrapper: Cloud Master .mp4 Press + Pro NLE Roundtrip Export */}
      <div className={`space-y-5 min-w-0 ${mobileDeck === 'export' ? 'block' : 'hidden md:block'}`}>
      {/* 3b. Cloud Master .mp4 Press */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-4 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                Cloud Master .mp4 Press
              </span>
              {isJobActive && visibleRenderJob ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>{formatRenderStageLabel(visibleRenderJob)}</span>
                </span>
              ) : visibleRenderJob?.status === 'succeeded' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  <span>Master Ready</span>
                </span>
              ) : visibleRenderJob?.status === 'failed' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                  <AlertCircle className="h-3 w-3" aria-hidden="true" />
                  <span>Assembly Failed</span>
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#57534E]">
                  48h R2 Export
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-[#191817] tabular-nums">
              {isSequenceMasterSpine
                ? `${readySlots.length} / 1 spine ready (${effectiveTotalDuration.toFixed(1)}s)`
                : `${readySlots.length} / ${timelineData.slots.length} shots ready`}{' '}
              · {activeLookMeta.shortLabel} · {activeRoomToneDisplayLabel}
              {activeMusicTrackUrl
                ? ` · A3 Score (${effectiveMusicVolumeDb} dB${effectiveMusicAutoDuck ? ', Auto-Duck' : ''})`
                : ''}
              {activeSilenceWindows.length > 0
                ? ` · ${activeSilenceWindows.length} silence ${activeSilenceWindows.length === 1 ? 'drop' : 'drops'}`
                : ''}
              {activeImpactFlashes.length > 0
                ? ` · ${activeImpactFlashes.length} ${activeImpactFlashes.length === 1 ? 'flash' : 'flashes'}`
                : ''}
              {activeSpotFoleyCues.length > 0
                ? ` · ${activeSpotFoleyCues.length} foley`
                : ''}
            </p>
            {readySlots.length > 16 && (
              <p className="text-[11px] text-[#57534E] tabular-nums">
                First 16 ready shots are included in each cloud master press.
              </p>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
            <div
              role="group"
              aria-label="Cloud master resolution and Spark cost"
              className="flex flex-col sm:inline-flex sm:flex-row items-stretch sm:items-center gap-1 sm:gap-0 rounded-2xl sm:rounded-full border border-[#DCD9D0] bg-[#ECE9E1] p-1"
            >
              <button
                type="button"
                aria-pressed={assembleResolution === '720p'}
                disabled={isDispatchingAssemble || isJobActive}
                onClick={() => setAssembleResolution('720p')}
                className={`min-h-[44px] w-full sm:w-auto rounded-xl sm:rounded-full px-3.5 text-xs font-semibold transition-colors tabular-nums disabled:opacity-60 ${
                  assembleResolution === '720p'
                    ? 'bg-[#191817] text-[#FAF9F6]'
                    : 'text-[#191817] hover:bg-[#E2DFD7]'
                }`}
              >
                720p Draft Cut · {cost720} ⚡
              </button>
              <button
                type="button"
                aria-pressed={assembleResolution === '1080p'}
                disabled={isDispatchingAssemble || isJobActive}
                onClick={() => setAssembleResolution('1080p')}
                className={`min-h-[44px] w-full sm:w-auto rounded-xl sm:rounded-full px-3.5 text-xs font-semibold transition-colors tabular-nums disabled:opacity-60 ${
                  assembleResolution === '1080p'
                    ? 'bg-[#191817] text-[#FAF9F6]'
                    : 'text-[#191817] hover:bg-[#E2DFD7]'
                }`}
              >
                1080p Cinema Master · {cost1080} ⚡
              </button>
            </div>

            <button
              type="button"
              onClick={handleAssembleMaster}
              disabled={
                readySlots.length === 0 ||
                isDispatchingAssemble ||
                isJobActive ||
                !episodePlan
              }
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDispatchingAssemble || isJobActive ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Film className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {isDispatchingAssemble
                  ? 'Dispatching Press...'
                  : isJobActive
                    ? 'Assembling...'
                    : 'Assemble Master .mp4'}
              </span>
            </button>
          </div>
        </div>

        {readySlots.length === 0 && (
          <p className="text-xs leading-relaxed text-[#57534E]">
            Render or attach at least one succeeded video take in Shots before pressing a Cloud Master .mp4.
          </p>
        )}

        {assembleError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] px-3.5 py-2.5 text-xs font-medium text-[#A63A22]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{assembleError}</span>
          </div>
        )}

        {visibleRenderJob && isJobActive && (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#191817]">
                {formatRenderStageLabel(visibleRenderJob)}
              </span>
              <span className="font-semibold text-[#A63A22] tabular-nums">
                {visibleRenderJob.progressPct}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]">
              <div
                className="h-full rounded-full bg-[#C84B31] transition-all duration-500"
                style={{
                  width: `${Math.max(4, Math.min(100, visibleRenderJob.progressPct))}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-[#57534E] tabular-nums">
              Assembling {visibleRenderJob.shotCount}{' '}
              {visibleRenderJob.shotCount === 1 ? 'shot' : 'shots'} at{' '}
              {visibleRenderJob.resolution} · Synced across your studio devices.
            </p>
          </div>
        )}

        {visibleRenderJob && visibleRenderJob.status === 'succeeded' && (
          <div className="space-y-3.5 min-w-0">
            {isSafeExternalHttpUrl(visibleRenderJob.downloadUrl) && (
              <div className="overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#161514]">
                <video
                  controls
                  playsInline
                  preload="metadata"
                  src={visibleRenderJob.downloadUrl ?? undefined}
                  className="block max-h-[420px] w-full bg-[#161514] object-contain"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2">
                <p className="text-[11px] text-[#57534E]">Duration</p>
                <p className="text-xs font-semibold text-[#191817] tabular-nums">
                  {visibleRenderJob.durationSeconds !== null
                    ? `${visibleRenderJob.durationSeconds.toFixed(1)}s`
                    : '—'}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2">
                <p className="text-[11px] text-[#57534E]">File Size</p>
                <p className="text-xs font-semibold text-[#191817] tabular-nums">
                  {formatFileSizeMb(visibleRenderJob.fileSizeBytes)}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2">
                <p className="text-[11px] text-[#57534E]">Download Window</p>
                <p className="text-xs font-semibold text-[#191817] tabular-nums">
                  {formatMasterExpiryLabel(visibleRenderJob.expiresAt)}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2">
                <p className="text-[11px] text-[#57534E]">SHA-256 Digest</p>
                <p className="truncate text-xs font-semibold text-[#191817] tabular-nums">
                  {visibleRenderJob.masterSha256
                    ? `${visibleRenderJob.masterSha256.slice(0, 16)}...`
                    : '—'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {isSafeExternalHttpUrl(visibleRenderJob.downloadUrl) && (
                <a
                  href={visibleRenderJob.downloadUrl ?? undefined}
                  download={`${seriesSlug || 'fableforge'}-ep${String(
                    visibleRenderJob.episodeNumber
                  ).padStart(2, '0')}-${visibleRenderJob.resolution}.mp4`}
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Download Master .mp4 (48h)</span>
                </a>
              )}

              {visibleRenderJob.masterSha256 &&
                (isCurrentMasterShaLocked ? (
                  <span className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C]">
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Master SHA-256 Locked to Show Bible</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleLockMasterSha256}
                    disabled={isLockingMasterSha}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:opacity-60"
                  >
                    {isLockingMasterSha ? (
                      <Loader2
                        className="h-4 w-4 shrink-0 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>Lock Master SHA-256 to Show Bible</span>
                  </button>
                ))}
            </div>
          </div>
        )}

        {visibleRenderJob && visibleRenderJob.status === 'failed' && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] px-3.5 py-3 text-xs text-[#A63A22]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="font-semibold">
                {sanitizeUiErrorMessage(
                  visibleRenderJob.errorMessage,
                  'Cloud assembly could not finish this episode.'
                )}
              </p>
              <p className="text-[11px] font-medium text-[#191817]">
                Spark Credits automatically refunded to your studio wallet.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* 4. Pro NLE Roundtrip Export Bar (Lv. 2+ Artisan Gate) */}
      {canExportNle ? (
        <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-4 min-w-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                Pro NLE Roundtrip Export Bar
              </span>
              <p className="text-xs leading-relaxed text-[#191817] tabular-nums">
                {buildFinishingLookSummaryText(finishingProfile)}
              </p>
            </div>

            {/* FPS Selector + Save Button */}
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Master timeline frame rate"
                className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] p-1"
              >
                {FPS_OPTIONS.map((fpsOption) => {
                  const isSelected = finishingProfile.fps === fpsOption;
                  return (
                    <button
                      key={fpsOption}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => patchProfile({ fps: fpsOption })}
                      className={`min-h-[44px] rounded-full px-3.5 text-xs font-semibold transition-colors tabular-nums ${
                        isSelected
                          ? 'bg-[#191817] text-[#FAF9F6]'
                          : 'text-[#191817] hover:bg-[#E2DFD7]'
                      }`}
                    >
                      {fpsOption} fps
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handlePersist}
                disabled={isBusySaving}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 disabled:opacity-60"
              >
                {isBusySaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {isBusySaving ? 'Saving Profile...' : 'Save Finishing Profile'}
                </span>
              </button>
            </div>
          </div>

          {/* 1-Click NLE Download Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => handleDownloadNle('otio')}
              disabled={!episodePlan || orderedShots.length === 0}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Download DaVinci / OTIO (.otio)</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownloadNle('fcpxml_xmeml')}
              disabled={!episodePlan || orderedShots.length === 0}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Download Premiere / Resolve XML (.xml)</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownloadNle('cmx3600_edl')}
              disabled={!episodePlan || orderedShots.length === 0}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Download CMX 3600 (.edl)</span>
            </button>
          </div>
        </div>
      ) : (
        <TierUnlockCard
          requiredLevel={2}
          requiredTitle="Artisan"
          featureName="Pro Finishing & NLE Roundtrip Export"
          description="Lv. 1 Apprentices can preview the stitched playback stage and apply film Look presets above."
          unlockBenefits={[
            'Adjust J/L-cut dialogue overlaps (-3s to +3s)',
            'Save DaVinci Resolve node recipes',
            'Export .otio, Resolve XML & CMX 3600 EDL timelines',
          ]}
          primaryHref="/maker?tab=guild"
          secondaryHref="/bounties"
          secondaryLabel="Earn XP in Bounties"
          compact
        />
      )}

      </div>

      {/* Status / Feedback Banner */}
      {feedbackBanner && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            feedbackBanner.tone === 'success'
              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
              : feedbackBanner.tone === 'error'
                ? 'border-[#C84B31]/35 bg-[#F6F4EF] text-[#A63A22]'
                : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
          }`}
        >
          {feedbackBanner.tone === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedbackBanner.message}</span>
        </div>
      )}
    </section>
  );
}

export default FinishingTimelineRoom;
