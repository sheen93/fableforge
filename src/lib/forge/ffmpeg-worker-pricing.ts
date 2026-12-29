/**
 * Pure client-safe isomorphic pricing, preset mapping, provenance tagging,
 * and verbatim SQL migration text for Phase 15: Cloud FFmpeg Episode Assembly.
 * ZERO server or node:crypto imports.
 */

export type WorkerLutPreset =
  | 'kodak_2383'
  | 'anamorphic_teal_warm'
  | 'archival_16mm'
  | 'bleach_bypass_noir'
  | 'naturalist_65mm'
  | 'vintage_arena_color_pop'
  | 'monochrome_manga_impact'
  | 'none';

export type WorkerAudioPolicy =
  | 'preserve_native'
  | 'foley_score_only'
  | 'mute_bed_under_gates';

export interface WorkerSilenceWindowPayload {
  id?: string;
  startSec: number;
  endSec: number;
  fadeMs: number;
  label?: string;
}

export interface WorkerImpactFlashPayload {
  id?: string;
  atSec: number;
  durationFrames: 2 | 3;
  contrastMode: 'bw_high_contrast' | 'inverted_ink';
  label?: string;
}

export interface WorkerSpotFoleyCuePayload {
  id?: string;
  preset: 'blink_pop' | 'dry_cough' | 'boxing_bell' | 'sub_punch_crack' | 'custom_url';
  atSec: number;
  gainDb: number;
  customUrl?: string | null;
  label?: string;
}

export type WorkerRoomTonePreset =
  | 'none'
  | 'rain_alley'
  | 'tape_hiss'
  | 'spaceship_hum'
  | 'warm_room_air';

export type AssembleResolution = '720p' | '1080p';

export type AssembleJobStatus = 'queued' | 'processing' | 'succeeded' | 'failed';

export type AssembleAspectRatio = '16:9' | '2.35:1' | '9:16' | '4:3' | '1:1';

export interface AssembleWorkerShotPayload {
  shotNumber: number;
  clipUrl: string;
  trimStartSec: number;
  trimDurationSec: number | null;
  audioOffsetSec: number;
  muteClipAudio: boolean;
  dialogueAudioUrl?: string | null;
  replaceClipAudioWithDialogue?: boolean;
}

export interface AssembleWorkerEpisodePayload {
  jobId: string;
  seriesId: string;
  episodeNumber: number;
  aspectRatio: AssembleAspectRatio;
  resolution: AssembleResolution;
  lutPreset: WorkerLutPreset;
  grainEnabled: boolean;
  roomTonePreset: WorkerRoomTonePreset;
  musicTrackUrl?: string | null;
  musicVolumeDb?: number;
  musicAutoDuck?: boolean;
  silenceWindows?: WorkerSilenceWindowPayload[];
  impactFlashes?: WorkerImpactFlashPayload[];
  spotFoleyCues?: WorkerSpotFoleyCuePayload[];
  audioPolicy?: WorkerAudioPolicy;
  staticPaperTexture?: boolean;
  callbackUrl: string | null;
  shots: AssembleWorkerShotPayload[];
}

export interface EpisodeRenderJobSummary {
  jobId: string;
  seriesId: string;
  episodeNumber: number;
  aspectRatio: string;
  resolution: AssembleResolution;
  lutPreset: WorkerLutPreset;
  roomTonePreset: WorkerRoomTonePreset;
  shotCount: number;
  sparkCreditsCharged: number;
  status: AssembleJobStatus;
  stage: string | null;
  progressPct: number;
  downloadUrl: string | null;
  masterSha256: string | null;
  durationSeconds: number | null;
  fileSizeBytes: number | null;
  errorMessage: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  fallbackToken?: string | null;
}

export interface LockedMasterSha256Entry {
  sha256: string;
  resolution: string;
  episodeNumber: number | null;
}

export function calculateEpisodeAssembleSparkCost(
  resolution: AssembleResolution,
  shotCount: number
): number {
  const base = resolution === '1080p' ? 12 : 8;
  const clampedShots = Math.max(0, Math.min(16, Math.trunc(Number.isFinite(shotCount) ? shotCount : 0)));
  const extraShots = Math.max(0, clampedShots - 6);
  return base + extraShots;
}

export interface WorkerLookMapping {
  lutPreset: WorkerLutPreset;
  forceGrainDisabled: boolean;
}

export function normalizeLookPresetAlias(lookId?: string | null): string {
  const normalized = typeof lookId === 'string' ? lookId.trim().toLowerCase() : '';
  if (normalized === 'shonen_impact_mono') {
    return 'shonen_impact_contrast';
  }
  return normalized;
}

export function resolveWorkerLookMapping(lookId?: string | null): WorkerLookMapping {
  const normalized = normalizeLookPresetAlias(lookId);
  switch (normalized) {
    case 'anime_cel_broadcast':
    case 'shonen_impact_contrast':
    case 'shonen_impact_mono':
    case 'cozy_watercolor_anime':
    case 'woodblock_gouache_25d':
    case 'graphic_novel_chiaroscuro':
    case 'swiss_commercial_macro':
    case 'lean_muted_adult_cel':
      return { lutPreset: 'naturalist_65mm', forceGrainDisabled: true };
    case 'monochrome_manga_impact':
      return { lutPreset: 'monochrome_manga_impact', forceGrainDisabled: true };
    case 'vintage_arena_color_pop':
      return { lutPreset: 'vintage_arena_color_pop', forceGrainDisabled: false };
    case 'vintage_rubberhose_ink_comic':
    case 'archival_16mm_doc':
    case 'archival_16mm':
      return { lutPreset: 'archival_16mm', forceGrainDisabled: false };
    case 'ova_90s_cel':
    case 'imax_70mm_desert':
    case 'kodak_2383_print':
    case 'kodak_2383':
      return { lutPreset: 'kodak_2383', forceGrainDisabled: false };
    case 'anamorphic_teal_warm':
    case 'wkw_step_print_neon':
    case 'cyberpunk_rain_halation':
      return { lutPreset: 'anamorphic_teal_warm', forceGrainDisabled: false };
    case 'bleach_bypass_noir':
    case 'fincher_cold_amber':
      return { lutPreset: 'bleach_bypass_noir', forceGrainDisabled: false };
    case 'naturalist_65mm':
      return { lutPreset: 'naturalist_65mm', forceGrainDisabled: false };
    default:
      return { lutPreset: 'none', forceGrainDisabled: false };
  }
}

export function mapLookIdToWorkerLut(lookId?: string | null): WorkerLutPreset {
  return resolveWorkerLookMapping(lookId).lutPreset;
}

export function shouldEnableWorkerGrain(
  lookId?: string | null,
  requestedGrain?: boolean | number | null
): boolean {
  const mapping = resolveWorkerLookMapping(lookId);
  if (mapping.forceGrainDisabled) {
    return false;
  }
  if (typeof requestedGrain === 'number') {
    return Number.isFinite(requestedGrain) && requestedGrain > 0;
  }
  return requestedGrain === true;
}

export function mapRoomToneIdToWorkerPreset(toneId?: string | null): WorkerRoomTonePreset {
  const normalized = typeof toneId === 'string' ? toneId.trim().toLowerCase() : '';
  switch (normalized) {
    case 'rain_on_glass':
    case 'rain_alley':
      return 'rain_alley';
    case 'analog_projector_16mm':
    case 'tape_hiss':
      return 'tape_hiss';
    case 'orbital_hull_hum':
    case 'spaceship_hum':
      return 'spaceship_hum';
    case 'cinema_room_air':
    case 'warm_room_air':
    case 'custom_url':
      return 'warm_room_air';
    default:
      return 'none';
  }
}

const MASTER_SHA_TAG_RE =
  /\[Master MP4 SHA-256:\s*([0-9a-f]{64})\s*·\s*(720p|1080p)\s*·\s*Ep\.(\d+)\]/gi;

export function extractMasterSha256Entries(
  notes: string | null | undefined
): LockedMasterSha256Entry[] {
  if (!notes || typeof notes !== 'string') {
    return [];
  }
  const seen = new Set<string>();
  const entries: LockedMasterSha256Entry[] = [];
  let match: RegExpExecArray | null;
  MASTER_SHA_TAG_RE.lastIndex = 0;
  while ((match = MASTER_SHA_TAG_RE.exec(notes)) !== null) {
    const sha256 = (match[1] ?? '').toLowerCase();
    const resolution = match[2] ?? '720p';
    const epNum = Number.parseInt(match[3] ?? '', 10);
    if (!sha256 || seen.has(sha256)) continue;
    seen.add(sha256);
    entries.push({
      sha256,
      resolution,
      episodeNumber: Number.isFinite(epNum) ? epNum : null,
    });
  }
  return entries;
}

export function upsertMasterSha256InNotes(
  notes: string,
  sha256: string,
  resolution: AssembleResolution,
  episodeNumber: number
): string {
  const cleanHash = sha256.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanHash)) {
    return notes.slice(0, 240);
  }
  const safeEp = Math.max(1, Math.min(999, Math.trunc(episodeNumber)));
  const tag = `[Master MP4 SHA-256: ${cleanHash} · ${resolution} · Ep.${safeEp}]`;
  const withoutOld = notes
    .replace(MASTER_SHA_TAG_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const maxBaseLen = Math.max(0, 240 - tag.length - (withoutOld ? 1 : 0));
  const trimmedBase = withoutOld.slice(0, maxBaseLen).trim();
  return trimmedBase ? `${trimmedBase} ${tag}` : tag;
}

export const MIGRATION_0014_SQL = `-- 0014_cloud_ffmpeg_episode_renders.sql
-- Additive, idempotent migration for Phase 15:
--   Cloud Run FFmpeg Episode Assembly Jobs, 48h R2 Master MP4 Export,
--   Spark Credit Hold Linking & Show Bible SHA-256 Provenance.
-- Safe & idempotent: preserves migrations 0001 through 0013 untouched.

CREATE TABLE IF NOT EXISTS public.forge_episode_renders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_number INTEGER NOT NULL CHECK (episode_number BETWEEN 1 AND 999),
  aspect_ratio TEXT NOT NULL,
  resolution TEXT NOT NULL CHECK (resolution IN ('720p', '1080p')),
  lut_preset TEXT NOT NULL,
  room_tone_preset TEXT NOT NULL,
  shot_count INTEGER NOT NULL CHECK (shot_count BETWEEN 1 AND 16),
  spark_hold_id UUID REFERENCES public.spark_credit_holds(id) ON DELETE SET NULL,
  spark_credits_charged INTEGER NOT NULL DEFAULT 0 CHECK (spark_credits_charged >= 0),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'succeeded', 'failed')),
  stage TEXT,
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  download_url TEXT,
  master_sha256 TEXT,
  duration_seconds NUMERIC(7,2),
  file_size_bytes BIGINT,
  error_message TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_episode_renders_user_series_ep
  ON public.forge_episode_renders (user_id, series_id, episode_number, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_forge_episode_renders_job_id
  ON public.forge_episode_renders (job_id);

ALTER TABLE public.forge_episode_renders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_episode_renders_owner_select" ON public.forge_episode_renders;
CREATE POLICY "forge_episode_renders_owner_select"
  ON public.forge_episode_renders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Zero client INSERT/UPDATE/DELETE policies; mutations run strictly via server service_role.`;
