/**
 * Pure, zero-dependency, client-safe FableForge Production Blueprint (.ff.md / .json)
 * parser, validator, sanitizer, roundtrip exporter, and locked contracts (Phase 17).
 * ZERO server or node:* imports.
 */
import { SELECTABLE_GENRES } from '@/lib/constants/genres';
import { LOOK_PRESET_MAP } from '@/lib/forge/finishing-look-engine';
import {
  detectInternalEditorialCut,
  sanitizeMergedNegativePrompt,
} from '@/lib/forge/odin-semantic-linter';
import type {
  AspectRatio,
  SeriesAspectRatio,
  SeriesFormat,
} from '@/lib/types/database.types';
import type {
  MakerToolkitCategory,
  MakerToolkitItem,
} from '@/lib/types/phase4-bounties-maker.types';
import type {
  BeatVfxRulesMap,
  CharacterAnatomyTiers,
  ForgeAssetType,
  ForgeBeatRole,
  ForgeCameraLutRules,
  ForgeCameraMotion,
  ForgeDialogueDeliveryMode,
  ForgeEpisodePlan,
  ForgeEpisodeStatus,
  ForgePromptDensityMode,
  ForgeReferenceBindingMode,
  ForgeRenderStatus,
  ForgeShotCard,
  ForgeShotType,
  ForgeStateVariant,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type { SequenceTopologyMode } from '@/lib/types/phase6-odin-bridge.types';
import type {
  FinishingAudioPolicy,
  FinishingFps,
  ForgeFinishingProfile,
  ImpactFlashMarker,
  LookPresetSlug,
  LutGradeParameters,
  RoomTonePresetSlug,
  ShotTransitionKind,
  SilenceGateWindow,
  SpotFoleyCue,
  SpotFoleyPresetSlug,
} from '@/lib/types/phase8-finishing-nle.types';

export const BLUEPRINT_SCHEMA_VERSION = 'fableforge.blueprint.v1' as const;
export const BLUEPRINT_MAX_BYTES = 512 * 1024;
export const BLUEPRINT_MAX_WORLD_ASSETS = 12;
export const BLUEPRINT_MAX_SHOTS = 32;
export const BLUEPRINT_MAX_ARMORY_PRESETS = 20;

export interface BlueprintArmoryPreset {
  toolName: string;
  category: MakerToolkitCategory;
  toolSlug?: string | null;
  externalUrl?: string | null;
  presetNotes?: string | null;
  isPinned?: boolean;
}

export interface BlueprintSeriesMeta {
  title: string;
  slug: string;
  logline: string;
  synopsis?: string | null;
  formatType: SeriesFormat;
  genreTags: string[];
  primaryAspectRatio: SeriesAspectRatio;
  coverPosterUrl?: string | null;
}

export interface BlueprintEpisodeArc {
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  status: ForgeEpisodeStatus;
  loglineBeat: string;
  aPlotBeat: string;
  bPlotBeat: string;
  cliffhangerHook: string;
  continuityNotes: string;
  scriptMarkdown: string;
  targetDurationSeconds: number;
  targetAspectRatio: AspectRatio;
}

export interface BlueprintWorldAsset {
  key: string;
  assetType: ForgeAssetType;
  name: string;
  roleTag: string;
  visualPrompt: string;
  negativePrompt: string;
  seedLock?: string | null;
  modelCheckpoint?: string | null;
  loraHash?: string | null;
  voiceProfile?: string | null;
  referenceImageUrl?: string | null;
  rawSourcePhotoUrl?: string | null;
  stylizedTurnaroundUrl?: string | null;
  elementSheetUrls?: string[];
  referenceBindingMode?: ForgeReferenceBindingMode;
  anatomyTiersJson?: CharacterAnatomyTiers;
  beatVfxRulesJson?: BeatVfxRulesMap;
  stateVariants: ForgeStateVariant[];
  cameraLutRules: ForgeCameraLutRules;
}

export interface BlueprintShotSpec {
  shotNumber: number;
  sceneSlugline: string;
  shotType: ForgeShotType;
  cameraMotion: ForgeCameraMotion;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  targetModel: string;
  visualPrompt: string;
  negativePrompt: string;
  seedUsed?: string | null;
  samplerCfg?: string | null;
  dialogueLine: string;
  speakerName: string;
  sfxAmbientNote: string;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
  linksFromPrevEndFrame: boolean;
  characterKeys: string[];
  characterStates?: Record<string, string>;
  wardrobeVariantLabel?: string | null;
  dialogueDeliveryMode: ForgeDialogueDeliveryMode;
  promptDensityMode: ForgePromptDensityMode;
  beatRole?: ForgeBeatRole;
  cutRhythmSeconds?: number | null;
  extremeAnglePreset?: string | null;
  lockSnapbackEndFrame?: boolean;
  locationKey?: string | null;
  lensKey?: string | null;
  humanCraftNote: string;
  renderStatus: ForgeRenderStatus;
}

export interface BlueprintShotEditDecision {
  shotNumber: number;
  trimInSeconds: number;
  trimOutSeconds: number;
  jlAudioOffsetSeconds: number;
  transition: ShotTransitionKind;
}

export interface BlueprintFinishingSpec {
  fps: FinishingFps;
  lookPresetSlug: LookPresetSlug;
  lutParameters: LutGradeParameters;
  roomTonePreset: RoomTonePresetSlug;
  roomToneUrl?: string | null;
  leitmotifNotes: string;
  sequenceTopologyMode?: SequenceTopologyMode;
  silenceWindows?: SilenceGateWindow[];
  impactFlashMarkers?: ImpactFlashMarker[];
  spotFoleyCues?: SpotFoleyCue[];
  audioPolicy?: FinishingAudioPolicy;
  staticPaperTextureEnabled?: boolean;
  shotEditDecisions: BlueprintShotEditDecision[];
}

export interface FableForgeBlueprintV1 {
  schemaVersion: typeof BLUEPRINT_SCHEMA_VERSION;
  armoryPresets: BlueprintArmoryPreset[];
  series: BlueprintSeriesMeta;
  episodeArc: BlueprintEpisodeArc;
  worldAssets: BlueprintWorldAsset[];
  shots: BlueprintShotSpec[];
  finishing?: BlueprintFinishingSpec;
}

export interface BlueprintPreflightCounts {
  armoryPresets: number;
  worldAssets: number;
  shots: number;
  estimatedDurationSeconds: number;
}

export interface BlueprintPreflightSummary {
  valid: boolean;
  errors: string[];
  warnings: string[];
  sanitizedFixesApplied: string[];
  counts: BlueprintPreflightCounts;
  normalizedBlueprint?: FableForgeBlueprintV1;
}

export interface BlueprintImportSeriesSnapshot {
  id: string;
  slug: string;
  title: string;
  logline: string;
  synopsis: string | null;
  format_type: SeriesFormat;
  genre_tags: string[];
  primary_aspect_ratio: SeriesAspectRatio;
  cover_poster_url: string | null;
  is_published: boolean;
  creator_id: string;
  created_at: string;
}

export interface BlueprintImportApiResponse {
  ok: boolean;
  dryRun?: boolean;
  preflight?: BlueprintPreflightSummary;
  seriesId?: string;
  seriesSlug?: string;
  series?: BlueprintImportSeriesSnapshot;
  episodePlanId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  counts?: BlueprintPreflightCounts;
  sanitizedFixesApplied?: string[];
  warnings?: string[];
  migration0015Required?: boolean;
  error?: string;
}

export interface ForgeBlueprintImportExportModalProps {
  isOpen: boolean;
  initialTab?: 'import' | 'export';
  activeSeries?: {
    id: string;
    slug: string;
    title: string;
    logline?: string;
    synopsis?: string | null;
    formatType?: SeriesFormat;
    genreTags?: string[];
    primaryAspectRatio: SeriesAspectRatio;
    coverPosterUrl?: string | null;
  } | null;
  exportAvailable?: boolean;
  activeEpisodePlan?: ForgeEpisodePlan | null;
  worldAssets?: ForgeWorldAsset[];
  shotCards?: ForgeShotCard[];
  finishingProfile?: ForgeFinishingProfile | null;
  armoryPresets?: MakerToolkitItem[];
  onClose: () => void;
  onImportSuccess: (result: BlueprintImportApiResponse) => void;
}

const VALID_SERIES_FORMATS = new Set<SeriesFormat>([
  'serialized',
  'anthology',
  'character_hub',
]);

const VALID_SERIES_ASPECT_RATIOS = new Set<SeriesAspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
  'mixed',
]);

const VALID_ASPECT_RATIOS = new Set<AspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
]);

const VALID_ASSET_TYPES = new Set<ForgeAssetType>([
  'character',
  'location',
  'prop',
  'lens_lut',
  'sound_motif',
]);

const VALID_EPISODE_STATUSES = new Set<ForgeEpisodeStatus>([
  'concept',
  'scripted',
  'boarding',
  'rendering',
  'published',
]);

const VALID_SHOT_TYPES = new Set<ForgeShotType>([
  'establishing',
  'wide',
  'medium',
  'two_shot',
  'medium_close_up',
  'close_up',
  'extreme_close_up',
  'insert',
  'over_shoulder',
  'pov',
]);

const VALID_CAMERA_MOTIONS = new Set<ForgeCameraMotion>([
  'static',
  'slow_push_in',
  'pull_back',
  'pan_left',
  'pan_right',
  'tracking_dolly',
  'handheld',
  'crane_up',
  'whip_pan',
]);

const VALID_DELIVERY_MODES = new Set<ForgeDialogueDeliveryMode>([
  'lip_sync',
  'telepathy_closed_mouth',
  'offscreen_vo',
]);

const VALID_PROMPT_DENSITY_MODES = new Set<ForgePromptDensityMode>([
  'auto',
  'full_t2v',
  'compact_i2v',
]);

const VALID_RENDER_STATUSES = new Set<ForgeRenderStatus>([
  'planned',
  'keyframed',
  'rendered',
  'locked',
]);

const VALID_TOOLKIT_CATEGORIES = new Set<MakerToolkitCategory>([
  'video_model',
  'image_model',
  'audio_voice',
  'editing_nle',
  'lora_checkpoint',
  'prompt_preset',
]);

const VALID_LOOK_PRESET_SLUGS = new Set<LookPresetSlug>(
  Object.keys(LOOK_PRESET_MAP) as LookPresetSlug[]
);

const VALID_ROOM_TONE_PRESETS = new Set<RoomTonePresetSlug>([
  'none',
  'cinema_room_air',
  'rain_on_glass',
  'orbital_hull_hum',
  'analog_projector_16mm',
  'custom_url',
]);

const VALID_TRANSITIONS = new Set<ShotTransitionKind>([
  'hard_cut',
  'match_cut',
  'cross_dissolve',
  'dip_to_espresso',
]);

const VALID_FPS = new Set<FinishingFps>([24, 25, 30]);

const VALID_BINDING_MODES = new Set<ForgeReferenceBindingMode>([
  'stylized_element_sheet',
  'decoupled_image_tag',
  'text_only',
]);

const VALID_BEAT_ROLES = new Set<ForgeBeatRole>([
  'standard',
  'anticipation_coil',
  'impact_apex',
  'recoil_followthrough',
  'comic_hold',
  'elastic_snapback',
  'quiet_breath',
  'transition_wipe',
]);

const VALID_TOPOLOGY_MODES = new Set<SequenceTopologyMode>([
  'atomic_shots',
  'single_pass_edl',
  'kling_multi_prompt',
  'auto_chain_macro',
  'magi2_omni_edl',
]);

const VALID_AUDIO_POLICIES = new Set<FinishingAudioPolicy>([
  'preserve_native',
  'foley_score_only',
  'mute_bed_under_gates',
]);

const VALID_FOLEY_PRESETS = new Set<SpotFoleyPresetSlug>([
  'blink_pop',
  'dry_cough',
  'boxing_bell',
  'sub_punch_crack',
  'custom_url',
]);

const SELECTABLE_GENRE_LOOKUP = new Map<string, string>(
  SELECTABLE_GENRES.map((genre) => [genre.toLowerCase(), genre])
);

const DEFAULT_LUT_PARAMETERS: LutGradeParameters = {
  contrast: 104,
  warmth: 103,
  saturation: 96,
  halation: 18,
  grain: 22,
};

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function asTrimmedString(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function asOptionalString(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null;
  const clean = val.trim().slice(0, maxLen);
  return clean.length > 0 ? clean : null;
}

function asFiniteClamped(
  val: unknown,
  min: number,
  max: number,
  fallback: number,
  decimals = 0
): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(min, num));
  return decimals > 0 ? Number(clamped.toFixed(decimals)) : Math.round(clamped);
}

export function slugifyBlueprintSegment(raw: string, maxLen = 60): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s_-]+/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return cleaned.length >= 2 ? cleaned : 'project';
}

export function slugifySymbolicAssetKey(assetType: ForgeAssetType, name: string): string {
  const prefix =
    assetType === 'character'
      ? 'char'
      : assetType === 'location'
        ? 'loc'
        : assetType === 'prop'
          ? 'prop'
          : assetType === 'lens_lut'
            ? 'look'
            : 'sfx';
  const body = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 44);
  return `${prefix}_${body || 'asset'}`;
}

/**
 * Pure client-safe public HTTPS URL validator blocking non-HTTPS schemes,
 * userinfo confusion, non-443 ports, localhost, RFC1918, link-local,
 * metadata hosts, decimal/hex obfuscated IPs, and IPv6 loopback/ULA/link-local.
 */
export function isSafeBlueprintHttpsUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (err) {
    console.warn('[blueprint-io] rejected malformed URL:', err instanceof Error ? err.message : 'invalid');
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;

  const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return false;

  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return false;
  }

  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return false;
  }

  if (host.startsWith('::ffff:')) {
    return false;
  }

  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      host.startsWith('::1')
    ) {
      return false;
    }
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return false;
    }
  }

  return true;
}

function normalizeShotType(raw: unknown): ForgeShotType | null {
  if (typeof raw !== 'string') return 'medium';
  const clean = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (clean === 'over_the_shoulder' || clean === 'ots') return 'over_shoulder';
  if (clean === 'medium_close_up' || clean === 'mcu') return 'medium_close_up';
  if (clean === 'ecu') return 'extreme_close_up';
  if (VALID_SHOT_TYPES.has(clean as ForgeShotType)) return clean as ForgeShotType;
  return null;
}

function normalizeCameraMotion(raw: unknown): ForgeCameraMotion | null {
  if (typeof raw !== 'string') return 'static';
  const clean = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (clean === 'push_in') return 'slow_push_in';
  if (clean === 'dolly_in') return 'slow_push_in';
  if (VALID_CAMERA_MOTIONS.has(clean as ForgeCameraMotion)) {
    return clean as ForgeCameraMotion;
  }
  return null;
}

function normalizeAspectRatio(raw: unknown, fallback: AspectRatio): AspectRatio | null {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  if (VALID_ASPECT_RATIOS.has(clean as AspectRatio)) return clean as AspectRatio;
  return null;
}

function normalizeSeriesAspectRatio(raw: unknown): SeriesAspectRatio | null {
  if (raw === undefined || raw === null || raw === '') return '16:9';
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  if (VALID_SERIES_ASPECT_RATIOS.has(clean as SeriesAspectRatio)) {
    return clean as SeriesAspectRatio;
  }
  return null;
}

function parseFallbackMarkdownToRawObject(markdown: string): Record<string, unknown> | null {
  const lines = markdown.split(/\r?\n/);
  const seriesTitleMatch = markdown.match(/^#\s*(?:Series:\s*)?(.+)$/im);
  if (!seriesTitleMatch) return null;

  const title = seriesTitleMatch[1].replace(/^Series:\s*/i, '').trim();
  if (!title) return null;

  const aspectMatch = markdown.match(/aspect\s*ratio\s*:\s*(16:9|2\.35:1|4:3|9:16|1:1|mixed)/i);
  const loglineMatch = markdown.match(/logline\s*:\s*(.+)/i);
  const epMatch = markdown.match(/S(\d{1,2})E(\d{1,3})/i);

  const worldAssets: Array<Record<string, unknown>> = [];
  const shots: Array<Record<string, unknown>> = [];
  let section: 'none' | 'arc' | 'world' | 'shots' = 'none';
  let loglineBeat = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^##\s*arc\b/i.test(line)) {
      section = 'arc';
      continue;
    }
    if (/^##\s*world\b/i.test(line)) {
      section = 'world';
      continue;
    }
    if (/^##\s*shots?\b/i.test(line)) {
      section = 'shots';
      continue;
    }
    if (/^##\s+/.test(line)) {
      section = 'none';
      continue;
    }

    if (section === 'arc' && /^[-*]\s+/.test(line) && !loglineBeat) {
      loglineBeat = line.replace(/^[-*]\s+/, '').trim();
    } else if (section === 'world' && /^[-*]\s+/.test(line)) {
      const body = line.replace(/^[-*]\s+/, '').trim();
      const splitIdx = body.indexOf(':');
      const rawName = (splitIdx > 0 ? body.slice(0, splitIdx) : body).trim();
      const visualPrompt = (splitIdx > 0 ? body.slice(splitIdx + 1) : body).trim();
      let assetType: ForgeAssetType = 'character';
      if (/\b(?:location|set|interior|exterior|canyon|room|alley|courtyard)\b/i.test(rawName)) {
        assetType = 'location';
      } else if (/\b(?:look|lut|lens|cel|optics)\b/i.test(rawName)) {
        assetType = 'lens_lut';
      } else if (/\b(?:prop|artifact|weapon|object)\b/i.test(rawName)) {
        assetType = 'prop';
      }
      const cleanName = rawName.replace(/^(?:character|location|prop|look|lens)\s*[-–—]\s*/i, '').trim() || rawName;
      worldAssets.push({
        key: slugifySymbolicAssetKey(assetType, cleanName),
        assetType,
        name: cleanName.slice(0, 120),
        visualPrompt,
      });
    } else if (section === 'shots' && /^(?:[-*]|\d+\.)\s+/.test(line)) {
      const body = line.replace(/^(?:[-*]|\d+\.)\s+/, '').trim();
      const durMatch = body.match(/(\d+(?:\.\d+)?)\s*s\b/i);
      shots.push({
        shotNumber: shots.length + 1,
        durationSeconds: durMatch ? Number(durMatch[1]) : 4.5,
        visualPrompt: body.slice(0, 2000),
      });
    }
  }

  return {
    schemaVersion: BLUEPRINT_SCHEMA_VERSION,
    armoryPresets: [],
    series: {
      title,
      slug: slugifyBlueprintSegment(title),
      logline: loglineMatch?.[1]?.trim() || loglineBeat || `${title} production blueprint.`,
      formatType: 'serialized',
      genreTags: ['Sci-Fi'],
      primaryAspectRatio: aspectMatch?.[1] || '16:9',
    },
    episodeArc: {
      seasonNumber: epMatch ? Number(epMatch[1]) : 1,
      episodeNumber: epMatch ? Number(epMatch[2]) : 1,
      title: `Episode ${String(epMatch ? Number(epMatch[2]) : 1).padStart(2, '0')}`,
      status: 'boarding',
      loglineBeat,
      aPlotBeat: '',
      bPlotBeat: '',
      cliffhangerHook: '',
      continuityNotes: '',
      scriptMarkdown: '',
      targetDurationSeconds: Math.max(15, Math.round(shots.length * 4.5 || 60)),
      targetAspectRatio: aspectMatch?.[1] && aspectMatch[1] !== 'mixed' ? aspectMatch[1] : '16:9',
    },
    worldAssets: worldAssets.slice(0, BLUEPRINT_MAX_WORLD_ASSETS),
    shots: shots.slice(0, BLUEPRINT_MAX_SHOTS),
  };
}

function extractRawJsonCandidate(rawInput: string): {
  parsedObject: Record<string, unknown> | null;
  parseError: string | null;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { parsedObject: null, parseError: 'Blueprint input is empty.' };
  }

  // 1. Dedicated ```fableforge-blueprint ... ``` fence (supports 3+ backtick fences)
  const ffFenceMatch = trimmed.match(/(`{3,})fableforge-blueprint[ \t]*\r?\n([\s\S]*?)\r?\n\1(?=[ \t]*(?:\r?\n|$))/i)
    ?? trimmed.match(/```fableforge-blueprint[ \t]*\r?\n([\s\S]*?)```/i);
  if (ffFenceMatch) {
    const rawFenceJson = (ffFenceMatch[2] ?? ffFenceMatch[1] ?? '').trim();
    try {
      const parsed = JSON.parse(rawFenceJson) as unknown;
      if (!isPlainRecord(parsed)) {
        return { parsedObject: null, parseError: 'The fableforge-blueprint block must be a JSON object.' };
      }
      return { parsedObject: parsed, parseError: null };
    } catch (err) {
      return {
        parsedObject: null,
        parseError: `Invalid JSON inside fableforge-blueprint block: ${err instanceof Error ? err.message : 'syntax error'}.`,
      };
    }
  }

  // 2. Generic ```json ... ``` fence containing schemaVersion
  const jsonFenceRe = /```json[ \t]*\r?\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = jsonFenceRe.exec(trimmed)) !== null) {
    const candidate = match[1].trim();
    if (!candidate.includes(BLUEPRINT_SCHEMA_VERSION)) continue;
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (isPlainRecord(parsed)) {
        return { parsedObject: parsed, parseError: null };
      }
    } catch (err) {
      return {
        parsedObject: null,
        parseError: `Invalid JSON inside fenced json block: ${err instanceof Error ? err.message : 'syntax error'}.`,
      };
    }
  }

  // 3. Raw JSON object
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!isPlainRecord(parsed)) {
        return { parsedObject: null, parseError: 'Blueprint JSON root must be an object.' };
      }
      return { parsedObject: parsed, parseError: null };
    } catch (err) {
      return {
        parsedObject: null,
        parseError: `Invalid Blueprint JSON: ${err instanceof Error ? err.message : 'syntax error'}.`,
      };
    }
  }

  // 4. Fallback structured Markdown headings (# Series:, ## Arc, ## World, ## Shots)
  const fallbackObj = parseFallbackMarkdownToRawObject(trimmed);
  if (fallbackObj) {
    return { parsedObject: fallbackObj, parseError: null };
  }

  return {
    parsedObject: null,
    parseError:
      'No valid FableForge Blueprint found. Paste a .ff.md file with a ```fableforge-blueprint``` JSON block, raw blueprint JSON, or structured # Series / ## Arc / ## World / ## Shots Markdown.',
  };
}

function validateAndNormalizeBlueprintObject(raw: Record<string, unknown>): BlueprintPreflightSummary {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (
    raw.schemaVersion !== undefined &&
    raw.schemaVersion !== BLUEPRINT_SCHEMA_VERSION
  ) {
    errors.push(
      `Unsupported schemaVersion "${String(raw.schemaVersion)}". Expected "${BLUEPRINT_SCHEMA_VERSION}".`
    );
  }

  // 1. Armory Presets
  const armoryPresets: BlueprintArmoryPreset[] = [];
  const rawArmory = Array.isArray(raw.armoryPresets) ? raw.armoryPresets : [];
  if (rawArmory.length > BLUEPRINT_MAX_ARMORY_PRESETS) {
    warnings.push(
      `Blueprint lists ${rawArmory.length} Armory presets; only the first ${BLUEPRINT_MAX_ARMORY_PRESETS} will be imported.`
    );
  }
  for (let i = 0; i < Math.min(rawArmory.length, BLUEPRINT_MAX_ARMORY_PRESETS); i += 1) {
    const item = rawArmory[i];
    if (!isPlainRecord(item)) {
      errors.push(`armoryPresets[${i}] must be an object.`);
      continue;
    }
    const toolName = asTrimmedString(item.toolName ?? item.tool_name ?? item.name, 80);
    if (!toolName) {
      errors.push(`armoryPresets[${i}].toolName is required.`);
      continue;
    }
    const rawCat = asTrimmedString(item.category, 40) || 'prompt_preset';
    if (!VALID_TOOLKIT_CATEGORIES.has(rawCat as MakerToolkitCategory)) {
      errors.push(`armoryPresets[${i}].category "${rawCat}" is unsupported.`);
      continue;
    }
    const rawExtUrl = asOptionalString(item.externalUrl ?? item.external_url, 2000);
    if (rawExtUrl && !isSafeBlueprintHttpsUrl(rawExtUrl)) {
      errors.push(`armoryPresets[${i}].externalUrl must be a public https:// URL.`);
      continue;
    }
    armoryPresets.push({
      toolName,
      category: rawCat as MakerToolkitCategory,
      toolSlug: asOptionalString(item.toolSlug ?? item.tool_slug, 80),
      externalUrl: rawExtUrl,
      presetNotes: asOptionalString(item.presetNotes ?? item.preset_notes, 2000),
      isPinned: typeof item.isPinned === 'boolean' ? item.isPinned : true,
    });
  }

  // 2. Series Meta
  const rawSeries = isPlainRecord(raw.series) ? raw.series : null;
  if (!rawSeries) {
    errors.push('Missing required "series" metadata object.');
  }
  const seriesTitle = asTrimmedString(rawSeries?.title, 120);
  if (!seriesTitle || seriesTitle.length < 2) {
    errors.push('series.title must be at least 2 characters.');
  }
  const seriesSlug = slugifyBlueprintSegment(
    asTrimmedString(rawSeries?.slug, 80) || seriesTitle,
    80
  );
  const seriesLogline =
    asTrimmedString(rawSeries?.logline, 320) || `${seriesTitle || 'Untitled'} episodic production.`;

  const rawFormat = asTrimmedString(rawSeries?.formatType ?? rawSeries?.format_type, 32) || 'serialized';
  const formatType: SeriesFormat = VALID_SERIES_FORMATS.has(rawFormat as SeriesFormat)
    ? (rawFormat as SeriesFormat)
    : 'serialized';
  if (!VALID_SERIES_FORMATS.has(rawFormat as SeriesFormat)) {
    errors.push(`series.formatType "${rawFormat}" must be serialized, anthology, or character_hub.`);
  }

  const rawSeriesRatio = normalizeSeriesAspectRatio(
    rawSeries?.primaryAspectRatio ?? rawSeries?.primary_aspect_ratio
  );
  if (!rawSeriesRatio) {
    errors.push('series.primaryAspectRatio must be one of 16:9, 2.35:1, 4:3, 9:16, 1:1, or mixed.');
  }
  const primaryAspectRatio: SeriesAspectRatio = rawSeriesRatio ?? '16:9';

  const rawGenres = Array.isArray(rawSeries?.genreTags ?? rawSeries?.genre_tags)
    ? ((rawSeries?.genreTags ?? rawSeries?.genre_tags) as unknown[])
    : [];
  const genreTags: string[] = [];
  for (const g of rawGenres) {
    if (typeof g !== 'string') continue;
    const match = SELECTABLE_GENRE_LOOKUP.get(g.trim().toLowerCase());
    if (match && !genreTags.includes(match)) {
      genreTags.push(match);
    } else if (g.trim()) {
      warnings.push(`Unknown genre "${g.trim()}" skipped; use canonical FableForge categories.`);
    }
  }
  if (genreTags.length === 0) {
    genreTags.push('Sci-Fi');
  }

  const rawCoverUrl = asOptionalString(
    rawSeries?.coverPosterUrl ?? rawSeries?.cover_poster_url,
    2000
  );
  if (rawCoverUrl && !isSafeBlueprintHttpsUrl(rawCoverUrl)) {
    errors.push('series.coverPosterUrl must be a public https:// URL.');
  }

  // 3. Episode Arc
  const rawArc = isPlainRecord(raw.episodeArc) ? raw.episodeArc : {};
  const seasonNumber = asFiniteClamped(rawArc.seasonNumber ?? rawArc.season_number, 1, 99, 1);
  const episodeNumber = asFiniteClamped(rawArc.episodeNumber ?? rawArc.episode_number, 1, 999, 1);
  const arcTitle =
    asTrimmedString(rawArc.title, 160) ||
    `S${String(seasonNumber).padStart(2, '0')}E${String(episodeNumber).padStart(2, '0')} Blueprint Episode`;
  const rawEpStatus = asTrimmedString(rawArc.status, 24) || 'boarding';
  if (!VALID_EPISODE_STATUSES.has(rawEpStatus as ForgeEpisodeStatus)) {
    errors.push(`episodeArc.status "${rawEpStatus}" is invalid.`);
  }
  const epStatus: ForgeEpisodeStatus = VALID_EPISODE_STATUSES.has(rawEpStatus as ForgeEpisodeStatus)
    ? (rawEpStatus as ForgeEpisodeStatus)
    : 'boarding';
  const defaultShotAspect: AspectRatio =
    primaryAspectRatio === 'mixed' ? '16:9' : primaryAspectRatio;
  const arcAspect = normalizeAspectRatio(
    rawArc.targetAspectRatio ?? rawArc.target_aspect_ratio,
    defaultShotAspect
  );
  if (!arcAspect) {
    errors.push('episodeArc.targetAspectRatio must be 16:9, 2.35:1, 4:3, 9:16, or 1:1.');
  }

  // 4. World Assets
  const rawWorld = Array.isArray(raw.worldAssets) ? raw.worldAssets : [];
  if (rawWorld.length > BLUEPRINT_MAX_WORLD_ASSETS) {
    errors.push(
      `Blueprint contains ${rawWorld.length} worldAssets (maximum is ${BLUEPRINT_MAX_WORLD_ASSETS} per import).`
    );
  }
  const worldAssets: BlueprintWorldAsset[] = [];
  const declaredKeys = new Set<string>();

  for (let i = 0; i < Math.min(rawWorld.length, BLUEPRINT_MAX_WORLD_ASSETS); i += 1) {
    const item = rawWorld[i];
    if (!isPlainRecord(item)) {
      errors.push(`worldAssets[${i}] must be an object.`);
      continue;
    }
    const rawType = asTrimmedString(item.assetType ?? item.asset_type, 32) || 'character';
    if (!VALID_ASSET_TYPES.has(rawType as ForgeAssetType)) {
      errors.push(`worldAssets[${i}].assetType "${rawType}" is invalid.`);
      continue;
    }
    const assetType = rawType as ForgeAssetType;
    const name = asTrimmedString(item.name, 120);
    if (!name) {
      errors.push(`worldAssets[${i}].name is required.`);
      continue;
    }
    const rawKey = asTrimmedString(item.key, 64) || slugifySymbolicAssetKey(assetType, name);
    const key = rawKey.toLowerCase();
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      errors.push(`Reserved symbolic key "${rawKey}" is not allowed in worldAssets[${i}].`);
      continue;
    }
    if (declaredKeys.has(key)) {
      errors.push(`Duplicate symbolic key "${rawKey}" in worldAssets[${i}].`);
      continue;
    }
    declaredKeys.add(key);

    const rawRefUrl = asOptionalString(
      item.referenceImageUrl ?? item.reference_image_url,
      2000
    );
    if (rawRefUrl && !isSafeBlueprintHttpsUrl(rawRefUrl)) {
      errors.push(`worldAssets[${i}] ("${key}").referenceImageUrl must be a public https:// URL.`);
    }

    const stateVariants: ForgeStateVariant[] = [];
    const rawVariants = Array.isArray(item.stateVariants ?? item.state_variants)
      ? ((item.stateVariants ?? item.state_variants) as unknown[])
      : [];
    for (let vIdx = 0; vIdx < Math.min(rawVariants.length, 24); vIdx += 1) {
      const v = rawVariants[vIdx];
      if (!isPlainRecord(v)) continue;
      const label = asTrimmedString(v.label, 80);
      if (!label) continue;
      const vRefUrl = asOptionalString(v.referenceImageUrl, 2000);
      if (vRefUrl && !isSafeBlueprintHttpsUrl(vRefUrl)) {
        errors.push(`worldAssets[${i}] ("${key}").stateVariants[${vIdx}].referenceImageUrl must be a public https:// URL.`);
        continue;
      }
      stateVariants.push({
        id: asTrimmedString(v.id, 64) || `${key}_var_${vIdx + 1}`,
        label,
        episodeRange: asTrimmedString(v.episodeRange, 40),
        promptDelta: asTrimmedString(v.promptDelta, 1500),
        ...(vRefUrl ? { referenceImageUrl: vRefUrl } : {}),
      });
    }

    const rawLut = isPlainRecord(item.cameraLutRules ?? item.camera_lut_rules)
      ? ((item.cameraLutRules ?? item.camera_lut_rules) as Record<string, unknown>)
      : {};
    const cameraLutRules: ForgeCameraLutRules = {};
    if (asTrimmedString(rawLut.lensStock, 160)) cameraLutRules.lensStock = asTrimmedString(rawLut.lensStock, 160);
    if (asTrimmedString(rawLut.filmGrain, 160)) cameraLutRules.filmGrain = asTrimmedString(rawLut.filmGrain, 160);
    if (asTrimmedString(rawLut.lightingPalette, 200)) cameraLutRules.lightingPalette = asTrimmedString(rawLut.lightingPalette, 200);
    if (asTrimmedString(rawLut.colorLut, 160)) cameraLutRules.colorLut = asTrimmedString(rawLut.colorLut, 160);
    if (asTrimmedString(rawLut.aspectGuidance, 160)) cameraLutRules.aspectGuidance = asTrimmedString(rawLut.aspectGuidance, 160);

    const rawBindingMode = asTrimmedString(
      item.referenceBindingMode ?? item.reference_binding_mode,
      40
    );
    const referenceBindingMode: ForgeReferenceBindingMode = VALID_BINDING_MODES.has(
      rawBindingMode as ForgeReferenceBindingMode
    )
      ? (rawBindingMode as ForgeReferenceBindingMode)
      : 'stylized_element_sheet';
    const rawSourcePhotoUrl = asOptionalString(
      item.rawSourcePhotoUrl ?? item.raw_source_photo_url,
      2000
    );
    const stylizedTurnaroundUrl = asOptionalString(
      item.stylizedTurnaroundUrl ?? item.stylized_turnaround_url,
      2000
    );
    const elementSheetUrls = Array.isArray(item.elementSheetUrls ?? item.element_sheet_urls)
      ? ((item.elementSheetUrls ?? item.element_sheet_urls) as unknown[])
          .filter((u): u is string => typeof u === 'string' && isSafeBlueprintHttpsUrl(u.trim()))
          .map((u) => u.trim())
          .slice(0, 8)
      : [];
    const rawAnatomy = item.anatomyTiersJson ?? item.anatomy_tiers_json;
    const anatomyTiersJson: CharacterAnatomyTiers | undefined = isPlainRecord(rawAnatomy)
      ? {
          ...(asOptionalString(rawAnatomy.head, 800) ? { head: asTrimmedString(rawAnatomy.head, 800) } : {}),
          ...(asOptionalString(rawAnatomy.upperTorso ?? rawAnatomy.upper_torso, 1200)
            ? { upperTorso: asTrimmedString(rawAnatomy.upperTorso ?? rawAnatomy.upper_torso, 1200) }
            : {}),
          ...(asOptionalString(rawAnatomy.fullBody ?? rawAnatomy.full_body, 1600)
            ? { fullBody: asTrimmedString(rawAnatomy.fullBody ?? rawAnatomy.full_body, 1600) }
            : {}),
        }
      : undefined;

    worldAssets.push({
      key,
      assetType,
      name,
      roleTag: asTrimmedString(item.roleTag ?? item.role_tag, 120),
      visualPrompt: asTrimmedString(item.visualPrompt ?? item.visual_prompt, 4000),
      negativePrompt: asTrimmedString(item.negativePrompt ?? item.negative_prompt, 2000),
      seedLock: asOptionalString(item.seedLock ?? item.seed_lock, 120),
      modelCheckpoint: asOptionalString(item.modelCheckpoint ?? item.model_checkpoint, 120),
      loraHash: asOptionalString(item.loraHash ?? item.lora_hash, 300),
      voiceProfile: asOptionalString(item.voiceProfile ?? item.voice_profile, 240),
      referenceImageUrl: rawRefUrl && isSafeBlueprintHttpsUrl(rawRefUrl) ? rawRefUrl : null,
      ...(rawSourcePhotoUrl && isSafeBlueprintHttpsUrl(rawSourcePhotoUrl)
        ? { rawSourcePhotoUrl }
        : {}),
      ...(stylizedTurnaroundUrl && isSafeBlueprintHttpsUrl(stylizedTurnaroundUrl)
        ? { stylizedTurnaroundUrl }
        : {}),
      ...(elementSheetUrls.length > 0 ? { elementSheetUrls } : {}),
      ...(rawBindingMode ? { referenceBindingMode } : {}),
      ...(anatomyTiersJson && Object.keys(anatomyTiersJson).length > 0 ? { anatomyTiersJson } : {}),
      stateVariants,
      cameraLutRules,
    });
  }

  // 5. Shots
  const rawShots = Array.isArray(raw.shots) ? raw.shots : [];
  if (rawShots.length > BLUEPRINT_MAX_SHOTS) {
    errors.push(
      `Blueprint contains ${rawShots.length} shots (maximum is ${BLUEPRINT_MAX_SHOTS} per import).`
    );
  }
  const shots: BlueprintShotSpec[] = [];
  const usedShotNumbers = new Set<number>();

  for (let i = 0; i < Math.min(rawShots.length, BLUEPRINT_MAX_SHOTS); i += 1) {
    const item = rawShots[i];
    if (!isPlainRecord(item)) {
      errors.push(`shots[${i}] must be an object.`);
      continue;
    }
    const desiredShotNumber = asFiniteClamped(item.shotNumber ?? item.shot_number, 1, 999, i + 1);
    let shotNumber = Math.round(desiredShotNumber);
    if (usedShotNumbers.has(shotNumber)) {
      let candidate = 1;
      while (usedShotNumbers.has(candidate)) {
        candidate += 1;
      }
      warnings.push(
        `Duplicate shotNumber ${shotNumber} at shots[${i}] was automatically renumbered to Shot ${candidate}.`
      );
      shotNumber = candidate;
    }
    usedShotNumbers.add(shotNumber);

    const shotType = normalizeShotType(item.shotType ?? item.shot_type);
    if (!shotType) {
      errors.push(`Shot ${shotNumber}: invalid shotType "${String(item.shotType ?? item.shot_type)}".`);
    }
    const cameraMotion = normalizeCameraMotion(item.cameraMotion ?? item.camera_motion);
    if (!cameraMotion) {
      errors.push(`Shot ${shotNumber}: invalid cameraMotion "${String(item.cameraMotion ?? item.camera_motion)}".`);
    }
    const shotAspect = normalizeAspectRatio(
      item.aspectRatio ?? item.aspect_ratio,
      arcAspect ?? defaultShotAspect
    );
    if (!shotAspect) {
      errors.push(`Shot ${shotNumber}: invalid aspectRatio.`);
    }

    const rawDelivery =
      asTrimmedString(item.dialogueDeliveryMode ?? item.dialogue_delivery_mode, 32) || 'lip_sync';
    if (!VALID_DELIVERY_MODES.has(rawDelivery as ForgeDialogueDeliveryMode)) {
      errors.push(`Shot ${shotNumber}: invalid dialogueDeliveryMode "${rawDelivery}".`);
    }
    const rawDensity =
      asTrimmedString(item.promptDensityMode ?? item.prompt_density_mode, 32) || 'auto';
    if (!VALID_PROMPT_DENSITY_MODES.has(rawDensity as ForgePromptDensityMode)) {
      errors.push(`Shot ${shotNumber}: invalid promptDensityMode "${rawDensity}".`);
    }
    const rawStatus =
      asTrimmedString(item.renderStatus ?? item.render_status, 24) || 'planned';
    if (!VALID_RENDER_STATUSES.has(rawStatus as ForgeRenderStatus)) {
      errors.push(`Shot ${shotNumber}: invalid renderStatus "${rawStatus}".`);
    }

    const rawFirstFrame = asOptionalString(item.firstFrameUrl ?? item.first_frame_url, 2000);
    if (rawFirstFrame && !isSafeBlueprintHttpsUrl(rawFirstFrame)) {
      errors.push(`Shot ${shotNumber}: firstFrameUrl must be a public https:// URL.`);
    }
    const rawLastFrame = asOptionalString(item.lastFrameUrl ?? item.last_frame_url, 2000);
    if (rawLastFrame && !isSafeBlueprintHttpsUrl(rawLastFrame)) {
      errors.push(`Shot ${shotNumber}: lastFrameUrl must be a public https:// URL.`);
    }

    const rawCharKeys = Array.isArray(item.characterKeys ?? item.character_keys)
      ? ((item.characterKeys ?? item.character_keys) as unknown[])
      : [];
    const characterKeys: string[] = [];
    for (const keyVal of rawCharKeys) {
      if (typeof keyVal !== 'string' || !keyVal.trim()) continue;
      const cleanKey = keyVal.trim().toLowerCase();
      if (!declaredKeys.has(cleanKey)) {
        errors.push(`Shot ${shotNumber}: dangling characterKey "${keyVal.trim()}" not declared in worldAssets.`);
      } else if (!characterKeys.includes(cleanKey)) {
        characterKeys.push(cleanKey);
      }
    }

    const rawCharStates = isPlainRecord(item.characterStates ?? item.character_states)
      ? ((item.characterStates ?? item.character_states) as Record<string, unknown>)
      : {};
    const characterStates: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawCharStates)) {
      const cleanKey = k.trim().toLowerCase();
      const label = asTrimmedString(v, 80);
      if (!cleanKey || !label) continue;
      if (!declaredKeys.has(cleanKey)) {
        errors.push(`Shot ${shotNumber}: characterStates references unknown key "${k.trim()}".`);
      } else {
        characterStates[cleanKey] = label;
      }
    }

    const rawLocationKey = asOptionalString(item.locationKey ?? item.location_key, 64);
    const locationKey = rawLocationKey ? rawLocationKey.toLowerCase() : null;
    if (locationKey && !declaredKeys.has(locationKey)) {
      errors.push(`Shot ${shotNumber}: dangling locationKey "${rawLocationKey}" not declared in worldAssets.`);
    }
    const rawLensKey = asOptionalString(item.lensKey ?? item.lens_key, 64);
    const lensKey = rawLensKey ? rawLensKey.toLowerCase() : null;
    if (lensKey && !declaredKeys.has(lensKey)) {
      errors.push(`Shot ${shotNumber}: dangling lensKey "${rawLensKey}" not declared in worldAssets.`);
    }

    const firstCharKey = characterKeys[0];
    const derivedWardrobeLabel =
      asOptionalString(item.wardrobeVariantLabel ?? item.wardrobe_variant_label, 80) ??
      (firstCharKey ? characterStates[firstCharKey] ?? null : null);

    const rawBeatRole = asTrimmedString(item.beatRole ?? item.beat_role, 40);
    const beatRole: ForgeBeatRole | undefined = VALID_BEAT_ROLES.has(
      rawBeatRole as ForgeBeatRole
    )
      ? (rawBeatRole as ForgeBeatRole)
      : undefined;
    const rawCutRhythm = item.cutRhythmSeconds ?? item.cut_rhythm_seconds;
    const cutRhythmSeconds =
      rawCutRhythm !== undefined && rawCutRhythm !== null && rawCutRhythm !== ''
        ? asFiniteClamped(rawCutRhythm, 0.25, 30, 1.0, 2)
        : undefined;
    const extremeAnglePreset = asOptionalString(
      item.extremeAnglePreset ?? item.extreme_angle_preset,
      80
    );
    const lockSnapbackEndFrame =
      typeof (item.lockSnapbackEndFrame ?? item.lock_snapback_end_frame) === 'boolean'
        ? Boolean(item.lockSnapbackEndFrame ?? item.lock_snapback_end_frame)
        : undefined;

    shots.push({
      shotNumber,
      sceneSlugline: asTrimmedString(item.sceneSlugline ?? item.scene_slugline, 200),
      shotType: shotType ?? 'medium',
      cameraMotion: cameraMotion ?? 'static',
      aspectRatio: shotAspect ?? (arcAspect ?? defaultShotAspect),
      durationSeconds: asFiniteClamped(item.durationSeconds ?? item.duration_seconds, 0.25, 120, 4.5, 2),
      targetModel: asTrimmedString(item.targetModel ?? item.target_model, 80) || 'Veo',
      visualPrompt: asTrimmedString(item.visualPrompt ?? item.visual_prompt, 4000),
      negativePrompt: asTrimmedString(item.negativePrompt ?? item.negative_prompt, 2000),
      seedUsed: asOptionalString(item.seedUsed ?? item.seed_used, 120),
      samplerCfg: asOptionalString(item.samplerCfg ?? item.sampler_cfg, 120),
      dialogueLine: asTrimmedString(item.dialogueLine ?? item.dialogue_line, 2000),
      speakerName: asTrimmedString(item.speakerName ?? item.speaker_name, 80),
      sfxAmbientNote: asTrimmedString(item.sfxAmbientNote ?? item.sfx_ambient_note, 500),
      firstFrameUrl: rawFirstFrame && isSafeBlueprintHttpsUrl(rawFirstFrame) ? rawFirstFrame : null,
      lastFrameUrl: rawLastFrame && isSafeBlueprintHttpsUrl(rawLastFrame) ? rawLastFrame : null,
      linksFromPrevEndFrame: Boolean(item.linksFromPrevEndFrame ?? item.links_from_prev_end_frame),
      characterKeys,
      characterStates,
      wardrobeVariantLabel: derivedWardrobeLabel,
      dialogueDeliveryMode: VALID_DELIVERY_MODES.has(rawDelivery as ForgeDialogueDeliveryMode)
        ? (rawDelivery as ForgeDialogueDeliveryMode)
        : 'lip_sync',
      promptDensityMode: VALID_PROMPT_DENSITY_MODES.has(rawDensity as ForgePromptDensityMode)
        ? (rawDensity as ForgePromptDensityMode)
        : 'auto',
      ...(beatRole ? { beatRole } : {}),
      ...(cutRhythmSeconds !== undefined ? { cutRhythmSeconds } : {}),
      ...(extremeAnglePreset ? { extremeAnglePreset } : {}),
      ...(lockSnapbackEndFrame !== undefined ? { lockSnapbackEndFrame } : {}),
      locationKey: locationKey && declaredKeys.has(locationKey) ? locationKey : null,
      lensKey: lensKey && declaredKeys.has(lensKey) ? lensKey : null,
      humanCraftNote: asTrimmedString(item.humanCraftNote ?? item.human_craft_note, 1000),
      renderStatus: VALID_RENDER_STATUSES.has(rawStatus as ForgeRenderStatus)
        ? (rawStatus as ForgeRenderStatus)
        : 'planned',
    });
  }

  // 6. Optional Finishing Profile
  let finishing: BlueprintFinishingSpec | undefined;
  if (isPlainRecord(raw.finishing)) {
    const fin = raw.finishing;
    const rawFps = Number(fin.fps ?? 24);
    const fps: FinishingFps = VALID_FPS.has(rawFps as FinishingFps)
      ? (rawFps as FinishingFps)
      : 24;
    const rawLook = asTrimmedString(fin.lookPresetSlug ?? fin.look_preset_slug, 64) || 'kodak_2383_print';
    if (!VALID_LOOK_PRESET_SLUGS.has(rawLook as LookPresetSlug)) {
      errors.push(`finishing.lookPresetSlug "${rawLook}" is invalid.`);
    }
    const lookPresetSlug: LookPresetSlug = VALID_LOOK_PRESET_SLUGS.has(rawLook as LookPresetSlug)
      ? (rawLook as LookPresetSlug)
      : 'kodak_2383_print';

    const rawRoomTone = asTrimmedString(fin.roomTonePreset ?? fin.room_tone_preset, 64) || 'none';
    if (!VALID_ROOM_TONE_PRESETS.has(rawRoomTone as RoomTonePresetSlug)) {
      errors.push(`finishing.roomTonePreset "${rawRoomTone}" is invalid.`);
    }
    const roomTonePreset: RoomTonePresetSlug = VALID_ROOM_TONE_PRESETS.has(rawRoomTone as RoomTonePresetSlug)
      ? (rawRoomTone as RoomTonePresetSlug)
      : 'none';

    const rawToneUrl = asOptionalString(fin.roomToneUrl ?? fin.room_tone_url, 2000);
    if (rawToneUrl && !isSafeBlueprintHttpsUrl(rawToneUrl)) {
      errors.push('finishing.roomToneUrl must be a public https:// URL.');
    }

    const rawLut = isPlainRecord(fin.lutParameters ?? fin.lut_parameters)
      ? ((fin.lutParameters ?? fin.lut_parameters) as Record<string, unknown>)
      : {};
    const lutParameters: LutGradeParameters = {
      contrast: asFiniteClamped(rawLut.contrast, 70, 140, DEFAULT_LUT_PARAMETERS.contrast),
      warmth: asFiniteClamped(rawLut.warmth, 70, 140, DEFAULT_LUT_PARAMETERS.warmth),
      saturation: asFiniteClamped(rawLut.saturation, 0, 150, DEFAULT_LUT_PARAMETERS.saturation),
      halation: asFiniteClamped(rawLut.halation, 0, 100, DEFAULT_LUT_PARAMETERS.halation),
      grain: asFiniteClamped(rawLut.grain, 0, 100, lookPresetSlug === 'anime_cel_broadcast' ? 0 : DEFAULT_LUT_PARAMETERS.grain),
    };

    const shotEditDecisions: BlueprintShotEditDecision[] = [];
    const rawDecisions = Array.isArray(fin.shotEditDecisions ?? fin.shot_edit_decisions)
      ? ((fin.shotEditDecisions ?? fin.shot_edit_decisions) as unknown[])
      : [];
    for (const d of rawDecisions) {
      if (!isPlainRecord(d)) continue;
      const sn = asFiniteClamped(d.shotNumber ?? d.shot_number, 1, 999, 0);
      if (sn < 1) continue;
      const rawTrans = asTrimmedString(d.transition, 32) || 'hard_cut';
      const transition: ShotTransitionKind = VALID_TRANSITIONS.has(rawTrans as ShotTransitionKind)
        ? (rawTrans as ShotTransitionKind)
        : 'hard_cut';
      shotEditDecisions.push({
        shotNumber: sn,
        trimInSeconds: asFiniteClamped(d.trimInSeconds ?? d.trim_in_seconds, 0, 60, 0, 1),
        trimOutSeconds: asFiniteClamped(d.trimOutSeconds ?? d.trim_out_seconds, 0, 60, 0, 1),
        jlAudioOffsetSeconds: asFiniteClamped(
          d.jlAudioOffsetSeconds ?? d.jl_audio_offset_seconds,
          -3,
          3,
          0,
          1
        ),
        transition,
      });
    }

    const rawTopo = asTrimmedString(fin.sequenceTopologyMode ?? fin.sequence_topology_mode, 40);
    const sequenceTopologyMode: SequenceTopologyMode | undefined = VALID_TOPOLOGY_MODES.has(
      rawTopo as SequenceTopologyMode
    )
      ? (rawTopo as SequenceTopologyMode)
      : undefined;
    const rawPolicy = asTrimmedString(fin.audioPolicy ?? fin.audio_policy, 40);
    const audioPolicy: FinishingAudioPolicy | undefined = VALID_AUDIO_POLICIES.has(
      rawPolicy as FinishingAudioPolicy
    )
      ? (rawPolicy as FinishingAudioPolicy)
      : undefined;
    const silenceWindows: SilenceGateWindow[] = Array.isArray(fin.silenceWindows ?? fin.silence_windows_json)
      ? ((fin.silenceWindows ?? fin.silence_windows_json) as unknown[])
          .filter(isPlainRecord)
          .slice(0, 32)
          .map((w, idx) => ({
            id: asTrimmedString(w.id, 64) || `sil-${idx + 1}`,
            startSec: asFiniteClamped(w.startSec ?? w.start_sec, 0, 300, 0, 2),
            endSec: asFiniteClamped(w.endSec ?? w.end_sec, 0, 300, 0.5, 2),
            fadeMs: asFiniteClamped(w.fadeMs ?? w.fade_ms, 0, 500, 15, 0),
            label: asTrimmedString(w.label, 80) || 'Silence Gate',
          }))
      : [];
    const impactFlashMarkers: ImpactFlashMarker[] = Array.isArray(fin.impactFlashMarkers ?? fin.impact_flash_markers_json)
      ? ((fin.impactFlashMarkers ?? fin.impact_flash_markers_json) as unknown[])
          .filter(isPlainRecord)
          .slice(0, 32)
          .map((m, idx) => ({
            id: asTrimmedString(m.id, 64) || `flash-${idx + 1}`,
            atSec: asFiniteClamped(m.atSec ?? m.at_sec, 0, 300, 0, 2),
            durationFrames: Number(m.durationFrames ?? m.duration_frames) === 3 ? 3 : 2,
            contrastMode:
              m.contrastMode === 'inverted_ink' || m.contrast_mode === 'inverted_ink'
                ? 'inverted_ink'
                : 'bw_high_contrast',
            label: asTrimmedString(m.label, 80) || 'Impact Flash',
          }))
      : [];
    const spotFoleyCues: SpotFoleyCue[] = Array.isArray(fin.spotFoleyCues ?? fin.spot_foley_cues_json)
      ? ((fin.spotFoleyCues ?? fin.spot_foley_cues_json) as unknown[])
          .filter(isPlainRecord)
          .slice(0, 32)
          .map((c, idx) => {
            const rawPreset = asTrimmedString(c.preset, 40);
            const preset: SpotFoleyPresetSlug = VALID_FOLEY_PRESETS.has(rawPreset as SpotFoleyPresetSlug)
              ? (rawPreset as SpotFoleyPresetSlug)
              : 'sub_punch_crack';
            const customUrl = asOptionalString(c.customUrl ?? c.custom_url, 2000);
            return {
              id: asTrimmedString(c.id, 64) || `foley-${idx + 1}`,
              preset,
              atSec: asFiniteClamped(c.atSec ?? c.at_sec, 0, 300, 0, 2),
              gainDb: asFiniteClamped(c.gainDb ?? c.gain_db, -36, 12, 0, 1),
              ...(customUrl && isSafeBlueprintHttpsUrl(customUrl) ? { customUrl } : {}),
              label: asTrimmedString(c.label, 80) || preset,
            };
          })
      : [];
    const staticPaperTextureEnabled =
      typeof (fin.staticPaperTextureEnabled ?? fin.static_paper_texture_enabled) === 'boolean'
        ? Boolean(fin.staticPaperTextureEnabled ?? fin.static_paper_texture_enabled)
        : undefined;

    finishing = {
      fps,
      lookPresetSlug,
      lutParameters:
        lookPresetSlug === 'anime_cel_broadcast'
          ? { ...lutParameters, grain: 0, halation: 0 }
          : lutParameters,
      roomTonePreset,
      roomToneUrl: rawToneUrl && isSafeBlueprintHttpsUrl(rawToneUrl) ? rawToneUrl : null,
      leitmotifNotes: asTrimmedString(fin.leitmotifNotes ?? fin.leitmotif_notes, 2000),
      ...(sequenceTopologyMode ? { sequenceTopologyMode } : {}),
      ...(silenceWindows.length > 0 ? { silenceWindows } : {}),
      ...(impactFlashMarkers.length > 0 ? { impactFlashMarkers } : {}),
      ...(spotFoleyCues.length > 0 ? { spotFoleyCues } : {}),
      ...(audioPolicy ? { audioPolicy } : {}),
      ...(staticPaperTextureEnabled !== undefined ? { staticPaperTextureEnabled } : {}),
      shotEditDecisions,
    };
  }

  const totalShotSeconds = Number(
    shots.reduce((sum, s) => sum + s.durationSeconds, 0).toFixed(1)
  );
  const clampedTargetDuration = asFiniteClamped(
    rawArc.targetDurationSeconds ?? rawArc.target_duration_seconds,
    15,
    3600,
    Math.max(15, Math.round(totalShotSeconds || 60))
  );

  const normalizedBlueprint: FableForgeBlueprintV1 = {
    schemaVersion: BLUEPRINT_SCHEMA_VERSION,
    armoryPresets,
    series: {
      title: seriesTitle || 'Untitled Blueprint',
      slug: seriesSlug,
      logline: seriesLogline,
      synopsis: asOptionalString(rawSeries?.synopsis, 4000),
      formatType,
      genreTags,
      primaryAspectRatio,
      coverPosterUrl: rawCoverUrl && isSafeBlueprintHttpsUrl(rawCoverUrl) ? rawCoverUrl : null,
    },
    episodeArc: {
      seasonNumber,
      episodeNumber,
      title: arcTitle,
      status: epStatus,
      loglineBeat: asTrimmedString(rawArc.loglineBeat ?? rawArc.logline_beat, 2000),
      aPlotBeat: asTrimmedString(rawArc.aPlotBeat ?? rawArc.a_plot_beat, 2000),
      bPlotBeat: asTrimmedString(rawArc.bPlotBeat ?? rawArc.b_plot_beat, 2000),
      cliffhangerHook: asTrimmedString(rawArc.cliffhangerHook ?? rawArc.cliffhanger_hook, 2000),
      continuityNotes: asTrimmedString(rawArc.continuityNotes ?? rawArc.continuity_notes, 4000),
      scriptMarkdown: asTrimmedString(rawArc.scriptMarkdown ?? rawArc.script_markdown, 50000),
      targetDurationSeconds: clampedTargetDuration,
      targetAspectRatio: arcAspect ?? defaultShotAspect,
    },
    worldAssets,
    shots,
    ...(finishing ? { finishing } : {}),
  };

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    sanitizedFixesApplied: [],
    counts: {
      armoryPresets: armoryPresets.length,
      worldAssets: worldAssets.length,
      shots: shots.length,
      estimatedDurationSeconds: totalShotSeconds,
    },
    normalizedBlueprint,
  };
}

export function extractAndParseFableForgeBlueprint(rawInput: string): BlueprintPreflightSummary {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return {
      valid: false,
      errors: ['Paste or upload a FableForge Blueprint (.ff.md or .json) to preview.'],
      warnings: [],
      sanitizedFixesApplied: [],
      counts: { armoryPresets: 0, worldAssets: 0, shots: 0, estimatedDurationSeconds: 0 },
    };
  }

  const byteLen = getUtf8ByteLength(rawInput);
  if (byteLen > BLUEPRINT_MAX_BYTES) {
    return {
      valid: false,
      errors: [
        `Blueprint exceeds the 512 KB safety limit (${Math.round(byteLen / 1024)} KB received).`,
      ],
      warnings: [],
      sanitizedFixesApplied: [],
      counts: { armoryPresets: 0, worldAssets: 0, shots: 0, estimatedDurationSeconds: 0 },
    };
  }

  const { parsedObject, parseError } = extractRawJsonCandidate(rawInput);
  if (!parsedObject || parseError) {
    return {
      valid: false,
      errors: [parseError ?? 'Unable to parse Blueprint.'],
      warnings: [],
      sanitizedFixesApplied: [],
      counts: { armoryPresets: 0, worldAssets: 0, shots: 0, estimatedDurationSeconds: 0 },
    };
  }

  return validateAndNormalizeBlueprintObject(parsedObject);
}

function toSyntheticWorldAsset(asset: BlueprintWorldAsset): ForgeWorldAsset {
  return {
    id: asset.key,
    series_id: 'blueprint',
    creator_id: 'blueprint',
    asset_type: asset.assetType,
    name: asset.name,
    role_tag: asset.roleTag,
    visual_prompt: asset.visualPrompt,
    negative_prompt: asset.negativePrompt,
    seed_lock: asset.seedLock ?? null,
    model_checkpoint: asset.modelCheckpoint ?? null,
    lora_hash: asset.loraHash ?? null,
    voice_profile: asset.voiceProfile ?? null,
    reference_image_url: asset.referenceImageUrl ?? null,
    state_variants: asset.stateVariants,
    camera_lut_rules: asset.cameraLutRules,
    sort_order: 0,
    created_at: '',
    updated_at: '',
  };
}

function stripClausesFromCommaList(rawNegative: string, clausesToRemove: Set<string>): string {
  if (!rawNegative.trim() || clausesToRemove.size === 0) return rawNegative;
  return rawNegative
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !clausesToRemove.has(part.toLowerCase()))
    .join(', ');
}

export function previewAndSanitizeBlueprint(
  input: string | BlueprintPreflightSummary
): BlueprintPreflightSummary {
  const base =
    typeof input === 'string' ? extractAndParseFableForgeBlueprint(input) : input;
  if (!base.normalizedBlueprint) {
    return base;
  }

  const bp = base.normalizedBlueprint;
  const worldClone: BlueprintWorldAsset[] = bp.worldAssets.map((a) => ({
    ...a,
    stateVariants: a.stateVariants.map((v) => ({ ...v })),
    cameraLutRules: { ...a.cameraLutRules },
  }));
  const byKey = new Map<string, BlueprintWorldAsset>(worldClone.map((a) => [a.key, a]));
  const warnings = [...base.warnings];
  const sanitizedFixesApplied = [...base.sanitizedFixesApplied];
  const clausesToStripByAssetName = new Map<string, Set<string>>();

  for (const shot of bp.shots) {
    const taggedChars = shot.characterKeys
      .map((k) => byKey.get(k))
      .filter((a): a is BlueprintWorldAsset => Boolean(a && a.assetType === 'character'))
      .map(toSyntheticWorldAsset);

    if (taggedChars.length >= 2) {
      const sanitized = sanitizeMergedNegativePrompt({
        baseNegatives: [shot.negativePrompt],
        taggedCharacters: taggedChars,
        characterStateMap: shot.characterStates ?? null,
        fallbackWardrobeLabel: shot.wardrobeVariantLabel ?? null,
      });
      if (sanitized.strippedClauses.length > 0) {
        for (const item of sanitized.strippedClauses) {
          const existing =
            clausesToStripByAssetName.get(item.sourceCharacterName) ?? new Set<string>();
          existing.add(item.clause.toLowerCase());
          clausesToStripByAssetName.set(item.sourceCharacterName, existing);
          const msg = `Sh. ${String(shot.shotNumber).padStart(2, '0')}: stripped "${item.clause}" from ${item.sourceCharacterName} negatives (collided with ${item.collidedWithCharacterName}).`;
          if (!sanitizedFixesApplied.includes(msg)) {
            sanitizedFixesApplied.push(msg);
          }
        }
      }
    }

    const cutCheck = detectInternalEditorialCut({
      visual_prompt: shot.visualPrompt,
      dialogue_line: shot.dialogueLine,
      duration_seconds: shot.durationSeconds,
    });
    if (cutCheck.hasCut) {
      warnings.push(
        `Sh. ${String(shot.shotNumber).padStart(2, '0')}: ${cutCheck.reason} Use Eye of Odin Split Shot after import.`
      );
    }

    if (
      shot.shotType === 'over_shoulder' &&
      shot.dialogueLine.trim().length > 0 &&
      shot.dialogueDeliveryMode === 'lip_sync'
    ) {
      warnings.push(
        `Sh. ${String(shot.shotNumber).padStart(2, '0')}: Over-the-shoulder framing with lip-sync dialogue risks invented back-of-head mouths. Consider 3/4 Profile Two-Shot or Closed-Mouth Telepathy.`
      );
    }
  }

  for (const asset of worldClone) {
    const toRemove = clausesToStripByAssetName.get(asset.name);
    if (toRemove && toRemove.size > 0) {
      asset.negativePrompt = stripClausesFromCommaList(asset.negativePrompt, toRemove);
    }
  }

  return {
    valid: base.valid,
    errors: [...base.errors],
    warnings,
    sanitizedFixesApplied,
    counts: { ...base.counts },
    normalizedBlueprint: {
      ...bp,
      worldAssets: worldClone,
    },
  };
}

export interface SerializeWorkspaceToBlueprintParams {
  series: {
    title: string;
    slug: string;
    logline?: string;
    synopsis?: string | null;
    formatType?: SeriesFormat;
    genreTags?: string[];
    primaryAspectRatio: SeriesAspectRatio;
    coverPosterUrl?: string | null;
  };
  episodePlan: ForgeEpisodePlan | null;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  shotCards: ReadonlyArray<ForgeShotCard>;
  finishingProfile?: ForgeFinishingProfile | null;
  armoryPresets?: ReadonlyArray<MakerToolkitItem>;
}

export function serializeWorkspaceToBlueprintMarkdown(
  params: SerializeWorkspaceToBlueprintParams
): string {
  const { series, episodePlan, worldAssets, shotCards, finishingProfile, armoryPresets = [] } =
    params;

  const uuidToKey = new Map<string, string>();
  const usedKeys = new Set<string>();
  const blueprintWorldAssets: BlueprintWorldAsset[] = worldAssets.map((asset) => {
    const baseKey = slugifySymbolicAssetKey(asset.asset_type, asset.name);
    let key = baseKey;
    let suffix = 2;
    while (usedKeys.has(key)) {
      key = `${baseKey}_${suffix}`;
      suffix += 1;
    }
    usedKeys.add(key);
    uuidToKey.set(asset.id, key);
    return {
      key,
      assetType: asset.asset_type,
      name: asset.name,
      roleTag: asset.role_tag,
      visualPrompt: asset.visual_prompt,
      negativePrompt: asset.negative_prompt,
      seedLock: asset.seed_lock,
      modelCheckpoint: asset.model_checkpoint,
      loraHash: asset.lora_hash,
      voiceProfile: asset.voice_profile,
      referenceImageUrl:
        asset.reference_image_url && isSafeBlueprintHttpsUrl(asset.reference_image_url)
          ? asset.reference_image_url
          : null,
      ...(asset.raw_source_photo_url && isSafeBlueprintHttpsUrl(asset.raw_source_photo_url)
        ? { rawSourcePhotoUrl: asset.raw_source_photo_url }
        : {}),
      ...(asset.stylized_turnaround_url && isSafeBlueprintHttpsUrl(asset.stylized_turnaround_url)
        ? { stylizedTurnaroundUrl: asset.stylized_turnaround_url }
        : {}),
      ...(asset.element_sheet_urls && asset.element_sheet_urls.length > 0
        ? { elementSheetUrls: asset.element_sheet_urls.filter(isSafeBlueprintHttpsUrl) }
        : {}),
      ...(asset.reference_binding_mode
        ? { referenceBindingMode: asset.reference_binding_mode }
        : {}),
      ...(asset.anatomy_tiers_json && Object.keys(asset.anatomy_tiers_json).length > 0
        ? { anatomyTiersJson: { ...asset.anatomy_tiers_json } }
        : {}),
      ...(asset.beat_vfx_rules_json && Object.keys(asset.beat_vfx_rules_json).length > 0
        ? { beatVfxRulesJson: { ...asset.beat_vfx_rules_json } }
        : {}),
      stateVariants: asset.state_variants.map((v) => {
        const safeRef =
          v.referenceImageUrl && isSafeBlueprintHttpsUrl(v.referenceImageUrl)
            ? v.referenceImageUrl
            : undefined;
        const { referenceImageUrl: _ignored, ...rest } = v;
        void _ignored;
        return safeRef ? { ...rest, referenceImageUrl: safeRef } : rest;
      }),
      cameraLutRules: { ...asset.camera_lut_rules },
    };
  });

  const sortedShots = [...shotCards].sort((a, b) => a.shot_number - b.shot_number);
  const shotUuidToNumber = new Map<string, number>();

  const blueprintShots: BlueprintShotSpec[] = sortedShots.map((shot) => {
    shotUuidToNumber.set(shot.id, shot.shot_number);
    const characterKeys = shot.character_asset_ids
      .map((id) => uuidToKey.get(id))
      .filter((k): k is string => Boolean(k));
    const characterStates: Record<string, string> = {};
    if (shot.character_state_map) {
      for (const [charUuid, label] of Object.entries(shot.character_state_map)) {
        const symKey = uuidToKey.get(charUuid);
        if (symKey && label.trim()) {
          characterStates[symKey] = label.trim();
        }
      }
    }
    return {
      shotNumber: shot.shot_number,
      sceneSlugline: shot.scene_slugline,
      shotType: shot.shot_type,
      cameraMotion: shot.camera_motion,
      aspectRatio: shot.aspect_ratio,
      durationSeconds: shot.duration_seconds,
      targetModel: shot.target_model,
      visualPrompt: shot.visual_prompt,
      negativePrompt: shot.negative_prompt,
      seedUsed: shot.seed_used,
      samplerCfg: shot.sampler_cfg,
      dialogueLine: shot.dialogue_line,
      speakerName: shot.speaker_name,
      sfxAmbientNote: shot.sfx_ambient_note,
      firstFrameUrl:
        shot.first_frame_url && isSafeBlueprintHttpsUrl(shot.first_frame_url)
          ? shot.first_frame_url
          : null,
      lastFrameUrl:
        shot.last_frame_url && isSafeBlueprintHttpsUrl(shot.last_frame_url)
          ? shot.last_frame_url
          : null,
      linksFromPrevEndFrame: shot.links_from_prev_end_frame,
      characterKeys,
      characterStates,
      wardrobeVariantLabel: shot.wardrobe_variant_label,
      dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
      promptDensityMode: shot.prompt_density_mode ?? 'auto',
      ...(shot.beat_role && shot.beat_role !== 'standard' ? { beatRole: shot.beat_role } : {}),
      ...(typeof shot.cut_rhythm_seconds === 'number'
        ? { cutRhythmSeconds: shot.cut_rhythm_seconds }
        : {}),
      ...(shot.extreme_angle_preset ? { extremeAnglePreset: shot.extreme_angle_preset } : {}),
      ...(typeof shot.lock_snapback_end_frame === 'boolean' && shot.lock_snapback_end_frame
        ? { lockSnapbackEndFrame: true }
        : {}),
      locationKey: shot.location_asset_id ? uuidToKey.get(shot.location_asset_id) ?? null : null,
      lensKey: shot.lens_asset_id ? uuidToKey.get(shot.lens_asset_id) ?? null : null,
      humanCraftNote: shot.human_craft_note,
      renderStatus: shot.render_status,
    };
  });

  const finishingDecisions: BlueprintShotEditDecision[] = [];
  if (finishingProfile?.shot_edit_decisions) {
    for (const [shotId, decision] of Object.entries(finishingProfile.shot_edit_decisions)) {
      const shotNumber = shotUuidToNumber.get(shotId);
      if (!shotNumber) continue;
      finishingDecisions.push({
        shotNumber,
        trimInSeconds: decision.trimInSeconds,
        trimOutSeconds: decision.trimOutSeconds,
        jlAudioOffsetSeconds: decision.jlAudioOffsetSeconds,
        transition: decision.transition,
      });
    }
    finishingDecisions.sort((a, b) => a.shotNumber - b.shotNumber);
  }

  const totalDuration = Number(
    blueprintShots.reduce((sum, s) => sum + s.durationSeconds, 0).toFixed(1)
  );
  const seasonNum = episodePlan?.season_number ?? 1;
  const epNum = episodePlan?.episode_number ?? 1;
  const epCode = `S${String(seasonNum).padStart(2, '0')}E${String(epNum).padStart(2, '0')}`;

  const blueprintArmory: BlueprintArmoryPreset[] = armoryPresets
    .filter((item) => item.source !== 'show_bible')
    .slice(0, BLUEPRINT_MAX_ARMORY_PRESETS)
    .map((item) => ({
      toolName: item.tool_name,
      category: item.category,
      toolSlug: item.tool_slug,
      externalUrl:
        item.external_url && isSafeBlueprintHttpsUrl(item.external_url)
          ? item.external_url
          : null,
      presetNotes: item.preset_notes,
      isPinned: item.is_pinned,
    }));

  const manifest: FableForgeBlueprintV1 = {
    schemaVersion: BLUEPRINT_SCHEMA_VERSION,
    armoryPresets: blueprintArmory,
    series: {
      title: series.title,
      slug: series.slug,
      logline: series.logline?.trim() || `${series.title} episodic production blueprint.`,
      synopsis: series.synopsis ?? null,
      formatType: series.formatType ?? 'serialized',
      genreTags: series.genreTags && series.genreTags.length > 0 ? series.genreTags : ['Sci-Fi'],
      primaryAspectRatio: series.primaryAspectRatio,
      coverPosterUrl:
        series.coverPosterUrl && isSafeBlueprintHttpsUrl(series.coverPosterUrl)
          ? series.coverPosterUrl
          : null,
    },
    episodeArc: {
      seasonNumber: seasonNum,
      episodeNumber: epNum,
      title: episodePlan?.title || `${epCode} Episode Plan`,
      status: episodePlan?.status ?? 'boarding',
      loglineBeat: episodePlan?.logline_beat ?? '',
      aPlotBeat: episodePlan?.a_plot_beat ?? '',
      bPlotBeat: episodePlan?.b_plot_beat ?? '',
      cliffhangerHook: episodePlan?.cliffhanger_hook ?? '',
      continuityNotes: episodePlan?.continuity_notes ?? '',
      scriptMarkdown: episodePlan?.script_markdown ?? '',
      targetDurationSeconds: episodePlan?.target_duration_seconds ?? Math.max(15, Math.round(totalDuration || 60)),
      targetAspectRatio:
        episodePlan?.target_aspect_ratio ??
        (series.primaryAspectRatio === 'mixed' ? '16:9' : series.primaryAspectRatio),
    },
    worldAssets: blueprintWorldAssets,
    shots: blueprintShots,
    ...(finishingProfile
      ? {
          finishing: {
            fps: finishingProfile.fps,
            lookPresetSlug: finishingProfile.look_preset_slug,
            lutParameters: { ...finishingProfile.lut_parameters },
            roomTonePreset: finishingProfile.room_tone_preset,
            roomToneUrl:
              finishingProfile.room_tone_url && isSafeBlueprintHttpsUrl(finishingProfile.room_tone_url)
                ? finishingProfile.room_tone_url
                : null,
            leitmotifNotes: finishingProfile.leitmotif_notes,
            ...(finishingProfile.sequence_topology_mode
              ? { sequenceTopologyMode: finishingProfile.sequence_topology_mode }
              : {}),
            ...(finishingProfile.silence_windows_json && finishingProfile.silence_windows_json.length > 0
              ? { silenceWindows: finishingProfile.silence_windows_json }
              : {}),
            ...(finishingProfile.impact_flash_markers_json && finishingProfile.impact_flash_markers_json.length > 0
              ? { impactFlashMarkers: finishingProfile.impact_flash_markers_json }
              : {}),
            ...(finishingProfile.spot_foley_cues_json && finishingProfile.spot_foley_cues_json.length > 0
              ? { spotFoleyCues: finishingProfile.spot_foley_cues_json }
              : {}),
            ...(finishingProfile.audio_policy ? { audioPolicy: finishingProfile.audio_policy } : {}),
            ...(typeof finishingProfile.static_paper_texture_enabled === 'boolean'
              ? { staticPaperTextureEnabled: finishingProfile.static_paper_texture_enabled }
              : {}),
            shotEditDecisions: finishingDecisions,
          },
        }
      : {}),
  };

  const serializedManifestJson = JSON.stringify(manifest, null, 2);
  let fenceLen = 3;
  while (serializedManifestJson.includes('`'.repeat(fenceLen))) {
    fenceLen += 1;
  }
  const fence = '`'.repeat(fenceLen);

  const summaryLines = [
    `# FableForge Production Blueprint — ${series.title} (${epCode})`,
    '',
    `> Portable \`.ff.md\` manifest for AI co-writing Episode ${epNum + 1} or re-hydrating into FableForge \`/forge\`.`,
    '',
    '## Summary',
    `- **Format / Aspect Ratio:** ${manifest.series.formatType} · ${manifest.series.primaryAspectRatio}`,
    `- **Genres:** ${manifest.series.genreTags.join(', ')}`,
    `- **World Assets:** ${blueprintWorldAssets.length} (${blueprintWorldAssets.map((a) => `\`${a.key}\``).join(', ') || 'none'})`,
    `- **Shots:** ${blueprintShots.length} (${totalDuration.toFixed(1)}s total)`,
    ...(finishingProfile
      ? [`- **Finishing Look:** ${finishingProfile.look_preset_slug} · ${finishingProfile.fps} fps · Room Tone: ${finishingProfile.room_tone_preset}`]
      : []),
    '',
    `${fence}fableforge-blueprint`,
    serializedManifestJson,
    fence,
    '',
  ];

  return summaryLines.join('\n');
}

export const SAMPLE_ANIME_BLUEPRINT_MD = `# FableForge Production Blueprint — Unbothered Legends (S01E01)

Sample 2D TV Sakuga anime production blueprint with per-character states, closed-mouth telepathy voiceover, zero-grain cel finishing, and a 1.3s precision Trim In edit.

\`\`\`fableforge-blueprint
${JSON.stringify(
  {
    schemaVersion: BLUEPRINT_SCHEMA_VERSION,
    armoryPresets: [
      {
        toolName: 'Sakuga TV Cel Stack',
        category: 'prompt_preset',
        toolSlug: 'sakuga-tv-cel-stack',
        presetNotes: '2D TV anime cel shading, crisp black ink linework, flat vibrant broadcast palette, zero film grain.',
        isPinned: true,
      },
    ],
    series: {
      title: 'Unbothered Legends',
      slug: 'unbothered-legends',
      logline: 'Two deadpan overpowered legends accidentally level a quarry while debating lunch discounts.',
      synopsis: 'A 2D cel comedy-action anthology where world-ending threats interrupt mundane errands.',
      formatType: 'serialized',
      genreTags: ['Anime & 2D Animation', 'Comedy & Satire'],
      primaryAspectRatio: '9:16',
    },
    episodeArc: {
      seasonNumber: 1,
      episodeNumber: 1,
      title: 'Coupon Deadline at Quarry Seven',
      status: 'boarding',
      loglineBeat: 'A psychic student and a bald hero cross paths over a cracked quarry canyon.',
      aPlotBeat: 'Standstill showdown turns into an impatient telepathic check-in.',
      bPlotBeat: 'Protecting a half-off grocery flyer from a stray wind gust.',
      cliffhangerHook: 'A shadow drops over the ridge before the coupon expires.',
      continuityNotes: 'Keep characters on consistent left/right eyelines and zero grain throughout.',
      scriptMarkdown: 'EXT. CRACKED QUARRY CANYON — DAY\\nDeadpan standoff between Pink-Haired Psychic and Bald Caped Hero.',
      targetDurationSeconds: 21,
      targetAspectRatio: '9:16',
    },
    worldAssets: [
      {
        key: 'char_pink_haired_psychic',
        assetType: 'character',
        name: 'Pink-Haired Psychic',
        roleTag: 'Lead Psychic',
        visualPrompt: '2D TV anime teen with magenta-pink hair, green-tinted glasses, two tiny pink hairpins, dark green school uniform gakuran',
        negativePrompt: '3D CGI, photorealistic, blurry linework',
        seedLock: 'seed-psychic-101',
        stateVariants: [
          {
            id: 'psy_bored',
            label: 'Bored Baseline',
            episodeRange: 'Ep 1',
            promptDelta: 'blank unimpressed stare, hands tucked calmly in pockets',
          },
          {
            id: 'psy_alarm',
            label: 'Deadpan Side-Eye',
            episodeRange: 'Ep 1',
            promptDelta: 'slight side-eye glare with faint psychic ripple off glasses',
          },
        ],
        cameraLutRules: {},
      },
      {
        key: 'char_bald_caped_hero',
        assetType: 'character',
        name: 'Bald Caped Hero',
        roleTag: 'Co-Lead Hero',
        visualPrompt: '2D TV anime bald head hero wearing bright yellow jumpsuit, flowing white cape, red gloves, red mid-calf boots',
        negativePrompt: '3D CGI, photorealistic, blurry linework',
        seedLock: 'seed-hero-202',
        stateVariants: [
          {
            id: 'hero_goofy',
            label: 'Goofy Bored Face',
            episodeRange: 'Ep 1',
            promptDelta: 'simplified blank oval doodle face, completely relaxed shoulders',
          },
        ],
        cameraLutRules: {},
      },
      {
        key: 'loc_cracked_quarry_canyon',
        assetType: 'location',
        name: 'Cracked Quarry Canyon',
        roleTag: 'Day Exterior Set',
        visualPrompt: 'Wide sunlit rocky canyon plateau with flat painted cliff walls and crisp broadcast blue sky',
        negativePrompt: '3D CGI, night, neon rain',
        stateVariants: [],
        cameraLutRules: {},
      },
      {
        key: 'look_sakuga_broadcast_cel',
        assetType: 'lens_lut',
        name: '2D TV Sakuga Cel',
        roleTag: 'Broadcast Anime Look',
        visualPrompt: 'Hand-drawn 2D TV anime cel animation, crisp black ink outlines, vibrant flat color blocks',
        negativePrompt: '3D CGI, heavy film grain, muddy texture',
        stateVariants: [],
        cameraLutRules: {
          lensStock: '35mm Flat Broadcast Anime Framing',
          filmGrain: 'Zero film grain — clean digital broadcast cel',
          lightingPalette: 'Crisp high-clarity daylight cel contrast',
          colorLut: 'Broadcast 2D Anime Cel Palette',
          aspectGuidance: '9:16 stacked vertical anime staging',
        },
      },
    ],
    shots: [
      {
        shotNumber: 1,
        sceneSlugline: 'EXT. CRACKED QUARRY CANYON — DAY',
        shotType: 'medium',
        cameraMotion: 'slow_push_in',
        aspectRatio: '9:16',
        durationSeconds: 4.0,
        targetModel: 'Veo',
        visualPrompt: '3/4 profile standoff in the quarry as wind flutters the white cape, calm setup before contact.',
        negativePrompt: 'blurry, subtitles',
        dialogueLine: 'Wait... why is he holding a supermarket flyer?',
        speakerName: 'Pink-Haired Psychic',
        sfxAmbientNote: 'quiet desert breeze',
        linksFromPrevEndFrame: false,
        characterKeys: ['char_pink_haired_psychic', 'char_bald_caped_hero'],
        characterStates: {
          char_pink_haired_psychic: 'Bored Baseline',
          char_bald_caped_hero: 'Goofy Bored Face',
        },
        dialogueDeliveryMode: 'telepathy_closed_mouth',
        promptDensityMode: 'auto',
        locationKey: 'loc_cracked_quarry_canyon',
        lensKey: 'look_sakuga_broadcast_cel',
        humanCraftNote: 'Opening comedy beat with closed-mouth telepathy lock.',
        renderStatus: 'planned',
      },
      {
        shotNumber: 2,
        sceneSlugline: 'EXT. CRACKED QUARRY CANYON — DAY',
        shotType: 'close_up',
        cameraMotion: 'static',
        aspectRatio: '9:16',
        durationSeconds: 3.5,
        targetModel: 'Veo',
        visualPrompt: 'Tight close-up on Pink-Haired Psychic blinking slowly behind green-tinted glasses.',
        negativePrompt: 'blurry, subtitles',
        dialogueLine: 'If this destroys the convenience store, I am leaving.',
        speakerName: 'Pink-Haired Psychic',
        sfxAmbientNote: 'faint glasses glint chime',
        linksFromPrevEndFrame: false,
        characterKeys: ['char_pink_haired_psychic'],
        characterStates: { char_pink_haired_psychic: 'Deadpan Side-Eye' },
        dialogueDeliveryMode: 'telepathy_closed_mouth',
        promptDensityMode: 'auto',
        locationKey: 'loc_cracked_quarry_canyon',
        lensKey: 'look_sakuga_broadcast_cel',
        humanCraftNote: 'Single-focus reaction close-up.',
        renderStatus: 'planned',
      },
      {
        shotNumber: 3,
        sceneSlugline: 'EXT. CRACKED QUARRY CANYON — DAY',
        shotType: 'medium',
        cameraMotion: 'static',
        aspectRatio: '9:16',
        durationSeconds: 4.5,
        targetModel: 'Veo',
        visualPrompt: 'Bald Caped Hero yawns lazily and tilts his head while holding a folded coupon paper.',
        negativePrompt: 'blurry, subtitles',
        dialogueLine: 'Relax. Sale ends at six.',
        speakerName: 'Bald Caped Hero',
        sfxAmbientNote: 'paper rustle',
        linksFromPrevEndFrame: false,
        characterKeys: ['char_bald_caped_hero'],
        characterStates: { char_bald_caped_hero: 'Goofy Bored Face' },
        dialogueDeliveryMode: 'lip_sync',
        promptDensityMode: 'auto',
        locationKey: 'loc_cracked_quarry_canyon',
        lensKey: 'look_sakuga_broadcast_cel',
        humanCraftNote: 'Clean deadpan line delivery.',
        renderStatus: 'planned',
      },
      {
        shotNumber: 4,
        sceneSlugline: 'EXT. CRACKED QUARRY CANYON — DAY',
        shotType: 'insert',
        cameraMotion: 'slow_push_in',
        aspectRatio: '9:16',
        durationSeconds: 3.5,
        targetModel: 'Seedance',
        visualPrompt: 'Crumpled grocery flyer snags briefly on a red gloved finger as canyon dust drifts.',
        negativePrompt: 'blurry, watermark',
        dialogueLine: '',
        speakerName: '',
        sfxAmbientNote: 'snap of wind against paper',
        linksFromPrevEndFrame: false,
        characterKeys: ['char_bald_caped_hero'],
        characterStates: { char_bald_caped_hero: 'Goofy Bored Face' },
        dialogueDeliveryMode: 'offscreen_vo',
        promptDensityMode: 'auto',
        locationKey: 'loc_cracked_quarry_canyon',
        lensKey: 'look_sakuga_broadcast_cel',
        humanCraftNote: 'Prop cutaway establishing comedic stakes.',
        renderStatus: 'planned',
      },
      {
        shotNumber: 5,
        sceneSlugline: 'EXT. CRACKED QUARRY CANYON — DAY',
        shotType: 'wide',
        cameraMotion: 'crane_up',
        aspectRatio: '9:16',
        durationSeconds: 5.0,
        targetModel: 'Seedance',
        visualPrompt: 'Wide canyon pull-up as a giant silhouette looms over the distant cliff ridge behind both tiny figures.',
        negativePrompt: 'blurry, watermark',
        dialogueLine: '',
        speakerName: '',
        sfxAmbientNote: 'low comedic bass drop',
        linksFromPrevEndFrame: false,
        characterKeys: ['char_pink_haired_psychic', 'char_bald_caped_hero'],
        characterStates: {
          char_pink_haired_psychic: 'Bored Baseline',
          char_bald_caped_hero: 'Goofy Bored Face',
        },
        dialogueDeliveryMode: 'offscreen_vo',
        promptDensityMode: 'auto',
        locationKey: 'loc_cracked_quarry_canyon',
        lensKey: 'look_sakuga_broadcast_cel',
        humanCraftNote: 'Closing cliffhanger beat.',
        renderStatus: 'planned',
      },
    ],
    finishing: {
      fps: 24,
      lookPresetSlug: 'anime_cel_broadcast',
      lutParameters: {
        contrast: 105,
        warmth: 100,
        saturation: 112,
        halation: 0,
        grain: 0,
      },
      roomTonePreset: 'none',
      roomToneUrl: null,
      leitmotifNotes: 'Crisp anime silence between deadpan punchlines.',
      shotEditDecisions: [
        {
          shotNumber: 3,
          trimInSeconds: 1.3,
          trimOutSeconds: 0.0,
          jlAudioOffsetSeconds: 0.0,
          transition: 'hard_cut',
        },
      ],
    },
  },
  null,
  2
)}
\`\`\`
`;
