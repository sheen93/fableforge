import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import { extractMasterSha256Entries } from '@/lib/forge/ffmpeg-worker-pricing';
import {
  buildFinishingLookSummaryText,
  clampLutParameters,
  LOOK_PRESET_MAP,
  ROOM_TONE_PRESETS,
} from '@/lib/forge/finishing-look-engine';
import {
  normalizeTargetModelToPlatformSlug,
  ODIN_PLATFORM_SPECS,
} from '@/lib/forge/odin-platform-registry';
import { assembleMasterShotPrompt } from '@/lib/forge/script-breakdown';
import type {
  CharacterSheetItem,
  EmbeddedCraftComparison,
  Episode,
  GenerationStackItem,
  HumanAuthorshipLog,
  PromptLedgerItem,
  ShowBible,
} from '@/lib/types/database.types';
import type {
  ForgeBeatRole,
  ForgeCompileSummary,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeTakePassType,
  OdinPlatformSlug,
  SequenceBeatTimecode,
  SequenceTopologyMode,
} from '@/lib/types/phase6-odin-bridge.types';
import type { EpisodeXRayCue } from '@/lib/types/phase7-comfy-xray.types';
import {
  CRAFT_MODIFICATION_CATEGORIES,
  type CanvasVectorKind,
  type CanvasVectorShape,
  type FinishingAudioPolicy,
  type FinishingFps,
  type ForgeFinishingProfile,
  type ImpactFlashMarker,
  type LookPresetSlug,
  type RoomTonePresetSlug,
  type SeriesCraftComparison,
  type ShotEditDecision,
  type ShotTransitionKind,
  type SilenceGateWindow,
  type SpotFoleyCue,
  type SpotFoleyPresetSlug,
} from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export const VALID_FINISHING_FPS = new Set<FinishingFps>([24, 25, 30]);
export const VALID_LOOK_PRESET_SLUGS = new Set<LookPresetSlug>(
  Object.keys(LOOK_PRESET_MAP) as LookPresetSlug[]
);
export const VALID_ROOM_TONE_PRESETS = new Set<RoomTonePresetSlug>([
  ...(ROOM_TONE_PRESETS.map((preset) => preset.slug) as RoomTonePresetSlug[]),
  'custom_url',
]);
export const VALID_TRANSITION_KINDS = new Set<ShotTransitionKind>([
  'hard_cut',
  'match_cut',
  'cross_dissolve',
  'dip_to_espresso',
]);
export const VALID_CANVAS_VECTOR_KINDS = new Set<CanvasVectorKind>([
  'camera_arrow',
  'subject_box',
  'inpaint_mask',
  'eyeline_axis',
]);
export const VALID_CANVAS_COLORS = new Set<CanvasVectorShape['colorHex']>([
  '#C84B31',
  '#3B6E5C',
  '#FAF9F6',
]);
export const VALID_CRAFT_CATEGORIES = new Set<string>(CRAFT_MODIFICATION_CATEGORIES);
export const VALID_SEQUENCE_TOPOLOGY_MODES = new Set<SequenceTopologyMode>([
  'atomic_shots',
  'single_pass_edl',
  'kling_multi_prompt',
  'auto_chain_macro',
  'magi2_omni_edl',
]);
export const VALID_AUDIO_POLICIES = new Set<FinishingAudioPolicy>([
  'preserve_native',
  'foley_score_only',
  'mute_bed_under_gates',
]);
export const VALID_SPOT_FOLEY_PRESETS = new Set<SpotFoleyPresetSlug>([
  'blink_pop',
  'dry_cough',
  'boxing_bell',
  'sub_punch_crack',
  'custom_url',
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

export function sanitizeSilenceWindows(raw: unknown): SilenceGateWindow[] {
  if (!Array.isArray(raw)) return [];
  const result: SilenceGateWindow[] = [];
  for (let i = 0; i < raw.length && result.length < 64; i += 1) {
    const entry = raw[i];
    if (!isPlainRecord(entry)) continue;
    const startSec = clampFinite(entry.startSec, 0, 3600, -1, 2);
    const endSec = clampFinite(entry.endSec, 0, 3600, -1, 2);
    if (startSec < 0 || endSec <= startSec) continue;
    result.push({
      id:
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim().slice(0, 64)
          : generateLocalId('sil', i),
      startSec,
      endSec,
      fadeMs: clampFinite(entry.fadeMs, 0, 500, 15, 0),
      label:
        typeof entry.label === 'string' && entry.label.trim()
          ? entry.label.trim().slice(0, 120)
          : 'Silence Drop',
    });
  }
  return result;
}

export function sanitizeImpactFlashMarkers(raw: unknown): ImpactFlashMarker[] {
  if (!Array.isArray(raw)) return [];
  const result: ImpactFlashMarker[] = [];
  for (let i = 0; i < raw.length && result.length < 64; i += 1) {
    const entry = raw[i];
    if (!isPlainRecord(entry)) continue;
    const atSec = clampFinite(entry.atSec, 0, 3600, -1, 2);
    if (atSec < 0) continue;
    const durationFrames: 2 | 3 = Number(entry.durationFrames) === 3 ? 3 : 2;
    const contrastMode: ImpactFlashMarker['contrastMode'] =
      entry.contrastMode === 'inverted_ink' ? 'inverted_ink' : 'bw_high_contrast';
    result.push({
      id:
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim().slice(0, 64)
          : generateLocalId('flash', i),
      atSec,
      durationFrames,
      contrastMode,
      label:
        typeof entry.label === 'string' && entry.label.trim()
          ? entry.label.trim().slice(0, 120)
          : 'Impact Flash',
    });
  }
  return result;
}

export function sanitizeSpotFoleyCues(raw: unknown): SpotFoleyCue[] {
  if (!Array.isArray(raw)) return [];
  const result: SpotFoleyCue[] = [];
  for (let i = 0; i < raw.length && result.length < 64; i += 1) {
    const entry = raw[i];
    if (!isPlainRecord(entry)) continue;
    const rawPreset = typeof entry.preset === 'string' ? entry.preset.trim() : '';
    const preset: SpotFoleyPresetSlug = VALID_SPOT_FOLEY_PRESETS.has(
      rawPreset as SpotFoleyPresetSlug
    )
      ? (rawPreset as SpotFoleyPresetSlug)
      : 'blink_pop';
    const atSec = clampFinite(entry.atSec, 0, 3600, -1, 2);
    if (atSec < 0) continue;
    const rawUrl = typeof entry.customUrl === 'string' ? entry.customUrl.trim() : '';
    const customUrl = rawUrl && isSafeExternalHttpUrl(rawUrl) ? rawUrl.slice(0, 2000) : null;
    result.push({
      id:
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim().slice(0, 64)
          : generateLocalId('foley', i),
      preset,
      atSec,
      gainDb: clampFinite(entry.gainDb, -40, 12, -3, 1),
      ...(customUrl ? { customUrl } : {}),
      label:
        typeof entry.label === 'string' && entry.label.trim()
          ? entry.label.trim().slice(0, 120)
          : preset.replace(/_/g, ' '),
    });
  }
  return result;
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function clampFinite(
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

function generateLocalId(prefix: string, index: number): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${index}-${Date.now()}`;
}

export function sanitizeShotEditDecisions(
  raw: unknown
): Record<string, ShotEditDecision> {
  if (!isPlainRecord(raw)) return {};
  const result: Record<string, ShotEditDecision> = {};
  const entries = Object.entries(raw);

  for (let i = 0; i < entries.length && Object.keys(result).length < 500; i += 1) {
    const [rawKey, rawValue] = entries[i];
    const shotKey = rawKey.trim().slice(0, 64);
    if (
      !shotKey ||
      shotKey === '__proto__' ||
      shotKey === 'constructor' ||
      shotKey === 'prototype' ||
      !isPlainRecord(rawValue)
    ) {
      continue;
    }

    const shotCardId =
      typeof rawValue.shotCardId === 'string' && rawValue.shotCardId.trim()
        ? rawValue.shotCardId.trim().slice(0, 64)
        : shotKey;

    const trimInSeconds = clampFinite(rawValue.trimInSeconds, 0, 60, 0, 2);
    const trimOutSeconds = clampFinite(rawValue.trimOutSeconds, 0, 60, 0, 2);
    const jlAudioOffsetSeconds = clampFinite(
      rawValue.jlAudioOffsetSeconds,
      -3,
      3,
      0,
      2
    );

    const rawTransition =
      typeof rawValue.transition === 'string' ? rawValue.transition.trim() : '';
    const transition: ShotTransitionKind = VALID_TRANSITION_KINDS.has(
      rawTransition as ShotTransitionKind
    )
      ? (rawTransition as ShotTransitionKind)
      : 'hard_cut';

    const canvasAnnotations: CanvasVectorShape[] = [];
    if (Array.isArray(rawValue.canvasAnnotations)) {
      for (
        let j = 0;
        j < rawValue.canvasAnnotations.length && canvasAnnotations.length < 32;
        j += 1
      ) {
        const shape = rawValue.canvasAnnotations[j];
        if (!isPlainRecord(shape)) continue;

        const rawKind = typeof shape.kind === 'string' ? shape.kind.trim() : '';
        const kind: CanvasVectorKind = VALID_CANVAS_VECTOR_KINDS.has(
          rawKind as CanvasVectorKind
        )
          ? (rawKind as CanvasVectorKind)
          : 'subject_box';

        const rawColor =
          typeof shape.colorHex === 'string' ? shape.colorHex.trim() : '';
        const colorHex: CanvasVectorShape['colorHex'] = VALID_CANVAS_COLORS.has(
          rawColor as CanvasVectorShape['colorHex']
        )
          ? (rawColor as CanvasVectorShape['colorHex'])
          : '#C84B31';

        const id =
          typeof shape.id === 'string' && shape.id.trim()
            ? shape.id.trim().slice(0, 64)
            : generateLocalId('vec', j);
        const label =
          typeof shape.label === 'string' ? shape.label.trim().slice(0, 120) : '';

        canvasAnnotations.push({
          id,
          kind,
          x1: clampFinite(shape.x1, 0, 1, 0, 4),
          y1: clampFinite(shape.y1, 0, 1, 0, 4),
          x2: clampFinite(shape.x2, 0, 1, 0, 4),
          y2: clampFinite(shape.y2, 0, 1, 0, 4),
          label,
          colorHex,
        });
      }
    }

    result[shotKey] = {
      shotCardId,
      trimInSeconds,
      trimOutSeconds,
      jlAudioOffsetSeconds,
      transition,
      canvasAnnotations,
    };
  }

  return result;
}

export function normalizeFinishingProfileRow(
  raw: unknown,
  fallbackSeriesId: string,
  fallbackEpisodePlanId: string
): ForgeFinishingProfile | null {
  if (!isPlainRecord(raw)) return null;
  const seriesId =
    typeof raw.series_id === 'string' && raw.series_id.trim()
      ? raw.series_id.trim().slice(0, 64)
      : fallbackSeriesId;
  const episodePlanId =
    typeof raw.episode_plan_id === 'string' && raw.episode_plan_id.trim()
      ? raw.episode_plan_id.trim().slice(0, 64)
      : fallbackEpisodePlanId;
  if (!seriesId || !episodePlanId) return null;

  const rawFps = Number(raw.fps ?? 24);
  const fps: FinishingFps = VALID_FINISHING_FPS.has(rawFps as FinishingFps)
    ? (rawFps as FinishingFps)
    : 24;

  const rawPreset =
    typeof raw.look_preset_slug === 'string' ? raw.look_preset_slug.trim() : '';
  const look_preset_slug: LookPresetSlug = VALID_LOOK_PRESET_SLUGS.has(
    rawPreset as LookPresetSlug
  )
    ? (rawPreset as LookPresetSlug)
    : 'kodak_2383_print';

  const rawLut = isPlainRecord(raw.lut_parameters) ? raw.lut_parameters : {};
  const lut_parameters = clampLutParameters({
    contrast:
      rawLut.contrast !== undefined ? Number(rawLut.contrast) : undefined,
    warmth: rawLut.warmth !== undefined ? Number(rawLut.warmth) : undefined,
    saturation:
      rawLut.saturation !== undefined ? Number(rawLut.saturation) : undefined,
    halation:
      rawLut.halation !== undefined ? Number(rawLut.halation) : undefined,
    grain: rawLut.grain !== undefined ? Number(rawLut.grain) : undefined,
  });

  const rawTone =
    typeof raw.room_tone_preset === 'string' ? raw.room_tone_preset.trim() : '';
  const room_tone_preset: RoomTonePresetSlug = VALID_ROOM_TONE_PRESETS.has(
    rawTone as RoomTonePresetSlug
  )
    ? (rawTone as RoomTonePresetSlug)
    : 'cinema_room_air';

  const rawToneUrl =
    typeof raw.room_tone_url === 'string' ? raw.room_tone_url.trim() : '';
  const room_tone_url =
    rawToneUrl && isSafeExternalHttpUrl(rawToneUrl)
      ? rawToneUrl.slice(0, 2000)
      : null;

  const leitmotif_notes =
    typeof raw.leitmotif_notes === 'string'
      ? raw.leitmotif_notes.trim().slice(0, 2000)
      : '';

  const rawMusicUrl =
    typeof raw.music_track_url === 'string' ? raw.music_track_url.trim() : '';
  const music_track_url =
    rawMusicUrl && isSafeExternalHttpUrl(rawMusicUrl)
      ? rawMusicUrl.slice(0, 2000)
      : null;
  const music_title =
    typeof raw.music_title === 'string' && raw.music_title.trim()
      ? raw.music_title.trim().slice(0, 160)
      : null;
  const music_volume_db =
    raw.music_volume_db !== undefined && raw.music_volume_db !== null
      ? clampFinite(raw.music_volume_db, -40, 0, -14, 1)
      : -14;
  const music_auto_duck =
    typeof raw.music_auto_duck === 'boolean' ? raw.music_auto_duck : true;
  const music_interaction_id =
    typeof raw.music_interaction_id === 'string' && raw.music_interaction_id.trim()
      ? raw.music_interaction_id.trim().slice(0, 240)
      : null;

  const rawTopology =
    typeof raw.sequence_topology_mode === 'string'
      ? raw.sequence_topology_mode.trim()
      : '';
  const sequence_topology_mode: SequenceTopologyMode | undefined =
    rawTopology && VALID_SEQUENCE_TOPOLOGY_MODES.has(rawTopology as SequenceTopologyMode)
      ? (rawTopology as SequenceTopologyMode)
      : undefined;

  const silence_windows_json =
    raw.silence_windows_json !== undefined
      ? sanitizeSilenceWindows(raw.silence_windows_json)
      : undefined;
  const impact_flash_markers_json =
    raw.impact_flash_markers_json !== undefined
      ? sanitizeImpactFlashMarkers(raw.impact_flash_markers_json)
      : undefined;
  const spot_foley_cues_json =
    raw.spot_foley_cues_json !== undefined
      ? sanitizeSpotFoleyCues(raw.spot_foley_cues_json)
      : undefined;

  const rawAudioPolicy =
    typeof raw.audio_policy === 'string' ? raw.audio_policy.trim() : '';
  const audio_policy: FinishingAudioPolicy | undefined =
    rawAudioPolicy && VALID_AUDIO_POLICIES.has(rawAudioPolicy as FinishingAudioPolicy)
      ? (rawAudioPolicy as FinishingAudioPolicy)
      : undefined;

  const static_paper_texture_enabled =
    typeof raw.static_paper_texture_enabled === 'boolean'
      ? raw.static_paper_texture_enabled
      : undefined;

  const now = new Date().toISOString();
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().slice(0, 64)
      : `local-finishing-${episodePlanId}`;

  return {
    id,
    series_id: seriesId,
    episode_plan_id: episodePlanId,
    fps,
    look_preset_slug,
    lut_parameters,
    room_tone_preset,
    room_tone_url,
    leitmotif_notes,
    music_track_url,
    music_title,
    music_volume_db,
    music_auto_duck,
    music_interaction_id,
    ...(sequence_topology_mode !== undefined ? { sequence_topology_mode } : {}),
    ...(silence_windows_json !== undefined ? { silence_windows_json } : {}),
    ...(impact_flash_markers_json !== undefined ? { impact_flash_markers_json } : {}),
    ...(spot_foley_cues_json !== undefined ? { spot_foley_cues_json } : {}),
    ...(audio_policy !== undefined ? { audio_policy } : {}),
    ...(static_paper_texture_enabled !== undefined ? { static_paper_texture_enabled } : {}),
    shot_edit_decisions: sanitizeShotEditDecisions(raw.shot_edit_decisions),
    created_at:
      typeof raw.created_at === 'string' && raw.created_at.trim()
        ? raw.created_at.trim().slice(0, 64)
        : now,
    updated_at:
      typeof raw.updated_at === 'string' && raw.updated_at.trim()
        ? raw.updated_at.trim().slice(0, 64)
        : now,
  };
}

export function normalizeCraftComparisonRow(
  raw: unknown,
  fallbackSeriesId = ''
): SeriesCraftComparison | null {
  if (!isPlainRecord(raw)) return null;
  const rawGenUrl =
    typeof raw.raw_gen_image_url === 'string'
      ? raw.raw_gen_image_url.trim().slice(0, 2000)
      : '';
  const craftedUrl =
    typeof raw.crafted_final_image_url === 'string'
      ? raw.crafted_final_image_url.trim().slice(0, 2000)
      : '';

  if (!isSafeExternalHttpUrl(rawGenUrl) || !isSafeExternalHttpUrl(craftedUrl)) {
    return null;
  }

  const seriesId =
    typeof raw.series_id === 'string' && raw.series_id.trim()
      ? raw.series_id.trim().slice(0, 64)
      : fallbackSeriesId;
  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().slice(0, 64)
      : generateLocalId('craft', 0);

  const episodeNumber = clampFinite(raw.episode_number, 1, 999, 1);
  const shotNumberRaw = raw.shot_number;
  const shotNumber =
    shotNumberRaw !== null && shotNumberRaw !== undefined && shotNumberRaw !== ''
      ? clampFinite(shotNumberRaw, 1, 9999, 1)
      : null;

  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, 160)
      : 'Craft Proof Comparison';

  const craftCategories = Array.isArray(raw.craft_categories)
    ? Array.from(
        new Set(
          raw.craft_categories
            .filter((cat): cat is string => typeof cat === 'string')
            .map((cat) => cat.trim())
            .filter((cat) => cat.length > 0 && VALID_CRAFT_CATEGORIES.has(cat))
        )
      ).slice(0, 8)
    : [];

  const humanDeltaNote =
    typeof raw.human_delta_note === 'string'
      ? raw.human_delta_note.trim().slice(0, 2000)
      : '';
  const manualMinutesLogged = clampFinite(
    raw.manual_minutes_logged,
    1,
    2000,
    15
  );
  const modelUsed =
    typeof raw.model_used === 'string' && raw.model_used.trim()
      ? raw.model_used.trim().slice(0, 120)
      : 'Multi-Model Pipeline';
  const sortOrder = clampFinite(raw.sort_order, 0, 10000, 0);
  const now = new Date().toISOString();

  return {
    id,
    series_id: seriesId,
    episode_number: episodeNumber,
    shot_number: shotNumber,
    title,
    raw_gen_image_url: rawGenUrl,
    crafted_final_image_url: craftedUrl,
    craft_categories: craftCategories,
    human_delta_note: humanDeltaNote,
    manual_minutes_logged: manualMinutesLogged,
    model_used: modelUsed,
    sort_order: sortOrder,
    created_at:
      typeof raw.created_at === 'string' && raw.created_at.trim()
        ? raw.created_at.trim().slice(0, 64)
        : now,
  };
}

export function sanitizeEmbeddedCraftComparisons(
  items: ReadonlyArray<SeriesCraftComparison | EmbeddedCraftComparison>
): EmbeddedCraftComparison[] {
  const seenIds = new Set<string>();
  const result: EmbeddedCraftComparison[] = [];

  const sorted = [...items].sort((a, b) => {
    const orderA = 'sort_order' in a && typeof a.sort_order === 'number' ? a.sort_order : 0;
    const orderB = 'sort_order' in b && typeof b.sort_order === 'number' ? b.sort_order : 0;
    return orderA - orderB;
  });

  for (let i = 0; i < sorted.length && result.length < 24; i += 1) {
    const normalized = normalizeCraftComparisonRow(sorted[i]);
    if (!normalized || seenIds.has(normalized.id)) continue;
    seenIds.add(normalized.id);
    result.push({
      id: normalized.id,
      episode_number: normalized.episode_number,
      shot_number: normalized.shot_number,
      title: normalized.title,
      raw_gen_image_url: normalized.raw_gen_image_url,
      crafted_final_image_url: normalized.crafted_final_image_url,
      craft_categories: normalized.craft_categories,
      human_delta_note: normalized.human_delta_note.slice(0, 1000),
      manual_minutes_logged: normalized.manual_minutes_logged,
      model_used: normalized.model_used,
    });
  }

  return result;
}

export interface ForgeBibleShotTakeInput {
  id?: string;
  shot_card_id?: string | null;
  episode_plan_id?: string | null;
  platform_slug?: string;
  is_winning_take?: boolean;
  selection_rationale?: string;
  dialect_payload?: Record<string, unknown>;
  is_sequence_master_take?: boolean;
  covered_shot_ids?: string[];
  beat_timecodes_json?: SequenceBeatTimecode[];
  pass_type?: ForgeTakePassType;
  driving_video_r2_key?: string | null;
  mask_r2_key?: string | null;
}

export interface CompileForgeBibleInput {
  seriesId?: string;
  seriesTitle: string;
  creatorName: string;
  worldAssets: ForgeWorldAsset[];
  episodePlans: ForgeEpisodePlan[];
  shotCards: ForgeShotCard[];
  episodes?: Episode[];
  shotTakes?: ForgeBibleShotTakeInput[];
  craftComparisons?: SeriesCraftComparison[];
  finishingProfiles?: ForgeFinishingProfile[];
  existingBible?: Partial<ShowBible> | null;
}

export interface CompiledShowBiblePayload {
  generation_stack: GenerationStackItem[];
  character_sheets: CharacterSheetItem[];
  prompt_ledger: PromptLedgerItem[];
  world_lore_markdown: string | null;
  timeline_rules_markdown: string | null;
  human_authorship_log: HumanAuthorshipLog;
  summary: ForgeCompileSummary;
  episode_xray_cues?: EpisodeXRayCue[];
}

function sanitizeMasterBeatTimecodes(raw: unknown): SequenceBeatTimecode[] {
  if (!Array.isArray(raw)) return [];
  const valid: SequenceBeatTimecode[] = [];
  for (const item of raw) {
    if (!isPlainRecord(item)) continue;
    const startSec = Number(item.startSec);
    const endSec = Number(item.endSec);
    const shotNumber = Number(item.shotNumber);
    if (
      !Number.isFinite(startSec) ||
      !Number.isFinite(endSec) ||
      startSec < 0 ||
      endSec <= startSec ||
      !Number.isFinite(shotNumber)
    ) {
      continue;
    }
    const rawRole = typeof item.beatRole === 'string' ? item.beatRole.trim() : '';
    const beatRole: ForgeBeatRole = VALID_BEAT_ROLES.has(rawRole as ForgeBeatRole)
      ? (rawRole as ForgeBeatRole)
      : 'standard';
    valid.push({
      shotId: typeof item.shotId === 'string' ? item.shotId.trim() : '',
      shotNumber: Math.max(1, Math.round(shotNumber)),
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      durationSec: Number(
        (
          Number.isFinite(Number(item.durationSec)) && Number(item.durationSec) > 0
            ? Number(item.durationSec)
            : endSec - startSec
        ).toFixed(2)
      ),
      beatRole,
      ...(typeof item.characterCode === 'string' && item.characterCode.trim()
        ? { characterCode: item.characterCode.trim().slice(0, 32) }
        : {}),
    });
  }
  return valid.sort((a, b) => a.startSec - b.startSec || a.shotNumber - b.shotNumber);
}

function mapToolNameToSlugAndCategory(rawTool: string): {
  tool_slug: string;
  tool_name: string;
  category: string;
} {
  const lower = rawTool.toLowerCase();
  if (lower.includes('kling')) {
    return { tool_slug: 'kling-1-6', tool_name: AFFILIATE_TOOLS['kling-1-6'].name, category: 'Video Generation' };
  }
  if (lower.includes('higgs')) {
    return {
      tool_slug: 'higgsfield',
      tool_name: AFFILIATE_TOOLS.higgsfield?.name ?? 'Higgsfield Cinema Studio',
      category: 'Video Generation',
    };
  }
  if (lower.includes('runway')) {
    return { tool_slug: 'runway', tool_name: AFFILIATE_TOOLS.runway.name, category: 'Video Generation' };
  }
  if (lower.includes('veo')) {
    return { tool_slug: 'veo-3', tool_name: AFFILIATE_TOOLS['veo-3'].name, category: 'Video Generation' };
  }
  if (lower.includes('luma')) {
    return { tool_slug: 'luma', tool_name: AFFILIATE_TOOLS.luma.name, category: 'Video Generation' };
  }
  if (lower.includes('comfy') || lower.includes('flux')) {
    return {
      tool_slug: 'comfyui',
      tool_name: AFFILIATE_TOOLS.comfyui?.name ?? 'ComfyUI / Flux Local',
      category: 'Local GPU Node Graph',
    };
  }
  if (lower.includes('eleven')) {
    return { tool_slug: 'elevenlabs', tool_name: AFFILIATE_TOOLS.elevenlabs.name, category: 'Voice & Sound' };
  }
  if (lower.includes('midjourney')) {
    return { tool_slug: 'midjourney', tool_name: AFFILIATE_TOOLS.midjourney.name, category: 'Keyframe Concept' };
  }
  const cleanName = rawTool.trim();
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-tool';
  return { tool_slug: slug, tool_name: cleanName, category: 'AI Filmmaking Pipeline' };
}

function formatEpisodeShotTimestamp(episodeNumber: number, cumulativeSeconds: number): string {
  const epPrefix = `E${String(episodeNumber).padStart(2, '0')}`;
  const mins = Math.floor(cumulativeSeconds / 60);
  const secs = Math.floor(cumulativeSeconds % 60);
  return `${epPrefix} ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function resolveTakePlatformLabel(platformSlug: string | undefined): string {
  if (!platformSlug) return '';
  if (platformSlug in ODIN_PLATFORM_SPECS) {
    return ODIN_PLATFORM_SPECS[platformSlug as OdinPlatformSlug].targetModelLabel;
  }
  return platformSlug;
}

export function compileForgeWorkspaceToShowBible({
  seriesId,
  seriesTitle,
  creatorName,
  worldAssets,
  episodePlans,
  shotCards,
  episodes = [],
  shotTakes = [],
  craftComparisons,
  finishingProfiles = [],
  existingBible,
}: CompileForgeBibleInput): CompiledShowBiblePayload {
  const winningTakes = shotTakes.filter((t) => Boolean(t.is_winning_take));
  const winningTakeByShotId = new Map<string, ForgeBibleShotTakeInput>();
  for (const take of winningTakes) {
    if (take.shot_card_id) {
      winningTakeByShotId.set(take.shot_card_id, take);
    }
  }

  // 1. Build distinct Generation Stack from World Vault checkpoints + Shot target models + winning takes + existing bible stack
  const stackBySlug = new Map<string, GenerationStackItem>();
  for (const prev of existingBible?.generation_stack ?? []) {
    if (prev.tool_slug && prev.tool_name) {
      stackBySlug.set(prev.tool_slug, prev);
    }
  }

  for (const asset of worldAssets) {
    if (asset.model_checkpoint && asset.model_checkpoint.trim()) {
      const mapped = mapToolNameToSlugAndCategory(asset.model_checkpoint);
      if (!stackBySlug.has(mapped.tool_slug)) {
        stackBySlug.set(mapped.tool_slug, {
          category: mapped.category,
          tool_slug: mapped.tool_slug,
          tool_name: mapped.tool_name,
          notes: `World Vault lock: ${asset.name}`,
        });
      }
    }
  }

  for (const shot of shotCards) {
    if (shot.target_model && shot.target_model.trim()) {
      const mapped = mapToolNameToSlugAndCategory(shot.target_model);
      if (!stackBySlug.has(mapped.tool_slug)) {
        stackBySlug.set(mapped.tool_slug, {
          category: mapped.category,
          tool_slug: mapped.tool_slug,
          tool_name: mapped.tool_name,
          notes: 'Used across serialized Forge shot sequence',
        });
      }
    }
  }

  for (const take of winningTakes) {
    const platformLabel = resolveTakePlatformLabel(take.platform_slug);
    if (!platformLabel) continue;
    const mapped = mapToolNameToSlugAndCategory(platformLabel);
    if (!stackBySlug.has(mapped.tool_slug)) {
      stackBySlug.set(mapped.tool_slug, {
        category: mapped.category,
        tool_slug: mapped.tool_slug,
        tool_name: mapped.tool_name,
        notes: 'Winning take selected in Forge Take Bin',
      });
    }
  }

  const generation_stack = Array.from(stackBySlug.values());

  // 2. Build Character Sheets from World Vault 'character' assets
  const characterAssets = worldAssets.filter((a) => a.asset_type === 'character');
  const character_sheets: CharacterSheetItem[] = characterAssets.map((asset) => {
    const srefMatch = /--sref\s+([A-Za-z0-9:_-]+)/i.exec(
      `${asset.visual_prompt} ${asset.seed_lock ?? ''}`
    );
    const variantSummary =
      asset.state_variants.length > 0
        ? asset.state_variants.map((v) => `${v.label} (${v.episodeRange || 'Arc'})`).join(', ')
        : '';

    return {
      name: asset.role_tag ? `${asset.name} (${asset.role_tag})` : asset.name,
      seed:
        [
          asset.seed_lock?.trim() || 'Consistency-Locked',
          variantSummary ? `Variants: ${variantSummary}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      sref_code: srefMatch?.[1],
      lora_url: asset.lora_hash?.trim() || undefined,
      turnaround_img: asset.reference_image_url?.trim() || undefined,
    };
  });

  // Preserve manual existing character sheets if World Vault has none yet
  const finalCharacterSheets =
    character_sheets.length > 0 ? character_sheets : existingBible?.character_sheets ?? [];

  // 3. Build Prompt Ledger ordered by (episode_number, shot_number) with X-Ray timing metadata
  const assetById = new Map<string, ForgeWorldAsset>(worldAssets.map((a) => [a.id, a]));
  const planById = new Map<string, ForgeEpisodePlan>(episodePlans.map((p) => [p.id, p]));
  const episodeById = new Map<string, Episode>(episodes.map((ep) => [ep.id, ep]));
  const episodeByNumber = new Map<number, Episode>(
    episodes.map((ep) => [ep.episode_number, ep])
  );

  const sortedPlans = [...episodePlans].sort((a, b) =>
    a.season_number !== b.season_number
      ? a.season_number - b.season_number
      : a.episode_number - b.episode_number
  );

  const orderedShots: Array<{
    episodeNumber: number;
    planTitle: string;
    shot: ForgeShotCard;
    startSeconds: number;
    endSeconds: number;
  }> = [];
  const episodeMasterXRayCues: EpisodeXRayCue[] = [];
  const resolvedSeriesId =
    seriesId?.trim() ||
    episodePlans[0]?.series_id ||
    shotCards[0]?.series_id ||
    'series';

  for (const plan of sortedPlans) {
    const linkedEpisode =
      (plan.linked_episode_id ? episodeById.get(plan.linked_episode_id) : undefined) ??
      episodeByNumber.get(plan.episode_number) ??
      null;
    const episodeNumber = linkedEpisode?.episode_number ?? plan.episode_number;

    const epShots = shotCards
      .filter((s) => s.episode_plan_id === plan.id)
      .sort((a, b) => a.shot_number - b.shot_number);

    const shot01 = epShots.find((s) => s.shot_number === 1) ?? epShots[0] ?? null;
    const shot01WinningTake = shot01 ? winningTakeByShotId.get(shot01.id) : undefined;
    const masterBeats =
      shot01 &&
      shot01WinningTake &&
      shot01WinningTake.is_sequence_master_take === true
        ? sanitizeMasterBeatTimecodes(shot01WinningTake.beat_timecodes_json)
        : [];
    const beatByShotId = new Map<string, SequenceBeatTimecode>();
    const beatByShotNumber = new Map<number, SequenceBeatTimecode>();
    for (const beat of masterBeats) {
      if (beat.shotId) beatByShotId.set(beat.shotId, beat);
      beatByShotNumber.set(beat.shotNumber, beat);
    }

    let runningSec = 0;
    for (const shot of epShots) {
      const matchedBeat =
        masterBeats.length > 0
          ? beatByShotId.get(shot.id) ?? beatByShotNumber.get(shot.shot_number) ?? null
          : null;
      const duration = Number.isFinite(Number(shot.duration_seconds))
        ? Math.max(0.5, Number(shot.duration_seconds))
        : 5.0;
      const startSeconds = matchedBeat
        ? matchedBeat.startSec
        : Number(runningSec.toFixed(2));
      const endSeconds = matchedBeat
        ? matchedBeat.endSec
        : Number((runningSec + duration).toFixed(2));
      runningSec = Math.max(runningSec + duration, endSeconds);
      orderedShots.push({
        episodeNumber,
        planTitle: plan.title,
        shot,
        startSeconds,
        endSeconds,
      });
    }

    if (masterBeats.length > 0 && shot01) {
      const shotById = new Map<string, ForgeShotCard>(epShots.map((s) => [s.id, s]));
      const shotByNumber = new Map<number, ForgeShotCard>(
        epShots.map((s) => [s.shot_number, s])
      );
      for (let bIdx = 0; bIdx < masterBeats.length; bIdx += 1) {
        const beat = masterBeats[bIdx];
        const targetShot =
          (beat.shotId ? shotById.get(beat.shotId) : undefined) ??
          shotByNumber.get(beat.shotNumber) ??
          shot01;
        const chars = targetShot.character_asset_ids
          .map((id) => assetById.get(id))
          .filter((x): x is ForgeWorldAsset => Boolean(x));
        const loc = targetShot.location_asset_id
          ? assetById.get(targetShot.location_asset_id) ?? null
          : null;
        const lens = targetShot.lens_asset_id
          ? assetById.get(targetShot.lens_asset_id) ?? null
          : null;
        const assembled = assembleMasterShotPrompt({
          shot: targetShot,
          characters: chars,
          location: loc,
          lensLut: lens,
        });
        const platformSlug = normalizeTargetModelToPlatformSlug(
          targetShot.target_model?.trim() || shot01WinningTake?.platform_slug || 'Kling'
        );
        const spec = ODIN_PLATFORM_SPECS[platformSlug];
        const charTag = beat.characterCode ? ` · ${beat.characterCode}` : '';
        episodeMasterXRayCues.push({
          id: targetShot.id || `${shot01.id}-beat-${bIdx + 1}`,
          series_id: resolvedSeriesId,
          episode_id: linkedEpisode?.id ?? plan.linked_episode_id ?? null,
          episode_number: episodeNumber,
          shot_number: beat.shotNumber,
          start_seconds: beat.startSec,
          end_seconds: beat.endSec,
          scene_slugline:
            targetShot.scene_slugline ||
            `${plan.title} · ${beat.beatRole}${charTag}`,
          shot_type: targetShot.shot_type,
          camera_motion: targetShot.camera_motion,
          tool_slug: spec.affiliateToolSlug,
          model_label: spec.displayName,
          prompt_summary: assembled.positivePrompt,
          negative_prompt: assembled.negativePrompt,
          seed_lock: targetShot.seed_used || chars[0]?.seed_lock || null,
          character_names: chars.map((c) => c.name),
          human_craft_note:
            targetShot.human_craft_note ||
            `Sequence Master Spine beat (${beat.beatRole}${charTag})`,
          provenance_hash: null,
        });
      }
    }
  }

  // Fallback if shots exist without matching plan map
  if (orderedShots.length === 0 && shotCards.length > 0) {
    const fallbackShots = [...shotCards].sort((a, b) => a.shot_number - b.shot_number);
    const runningByEpisode = new Map<number, number>();
    for (const shot of fallbackShots) {
      const plan = planById.get(shot.episode_plan_id);
      const epNum = plan?.episode_number ?? 1;
      const cur = runningByEpisode.get(epNum) ?? 0;
      const duration = Number.isFinite(Number(shot.duration_seconds))
        ? Math.max(0.5, Number(shot.duration_seconds))
        : 5.0;
      const startSeconds = Number(cur.toFixed(2));
      const endSeconds = Number((cur + duration).toFixed(2));
      runningByEpisode.set(epNum, endSeconds);
      orderedShots.push({
        episodeNumber: epNum,
        planTitle: plan?.title ?? `Episode ${String(epNum).padStart(2, '0')}`,
        shot,
        startSeconds,
        endSeconds,
      });
    }
  }

  const prompt_ledger: PromptLedgerItem[] = orderedShots
    .map(({ episodeNumber, planTitle, shot, startSeconds, endSeconds }) => {
      const chars = shot.character_asset_ids
        .map((id) => assetById.get(id))
        .filter((x): x is ForgeWorldAsset => Boolean(x));
      const loc = shot.location_asset_id ? assetById.get(shot.location_asset_id) ?? null : null;
      const lens = shot.lens_asset_id ? assetById.get(shot.lens_asset_id) ?? null : null;
      const assembled = assembleMasterShotPrompt({
        shot,
        characters: chars,
        location: loc,
        lensLut: lens,
      });

      const cfgMatch = shot.sampler_cfg ? /(\d+(?:\.\d+)?)/.exec(shot.sampler_cfg) : null;
      const parsedCfg = cfgMatch ? Number(cfgMatch[1]) : undefined;

      const winningTake = winningTakeByShotId.get(shot.id);
      const rawModelCandidate =
        shot.target_model?.trim() || winningTake?.platform_slug || 'Kling';
      const platformSlug = normalizeTargetModelToPlatformSlug(rawModelCandidate);
      const spec = ODIN_PLATFORM_SPECS[platformSlug];

      const characterNames = chars.map((c) => c.name.trim()).filter(Boolean);
      const resolvedSeedLock =
        shot.seed_used?.trim() ||
        chars.find((c) => Boolean(c.seed_lock?.trim()))?.seed_lock?.trim() ||
        undefined;
      const sceneSlugline =
        shot.scene_slugline.trim() ||
        planTitle.trim() ||
        `Shot ${String(shot.shot_number).padStart(2, '0')}`;

      return {
        shot_timestamp: `${formatEpisodeShotTimestamp(episodeNumber, startSeconds)} · Sh.${String(shot.shot_number).padStart(2, '0')}`,
        positive_prompt: assembled.positivePrompt,
        negative_prompt: assembled.negativePrompt || undefined,
        sampler: shot.sampler_cfg?.trim() || shot.target_model,
        cfg: parsedCfg && Number.isFinite(parsedCfg) ? parsedCfg : undefined,
        episode_number: episodeNumber,
        shot_number: shot.shot_number,
        start_seconds: startSeconds,
        end_seconds: endSeconds,
        tool_slug: spec.affiliateToolSlug,
        model_label: spec.displayName,
        shot_type: shot.shot_type,
        camera_motion: shot.camera_motion,
        character_names: characterNames,
        seed_lock: resolvedSeedLock,
        scene_slugline: sceneSlugline,
        human_craft_note: shot.human_craft_note.trim(),
      };
    })
    .filter((item) => item.positive_prompt.trim().length > 0);

  const finalPromptLedger =
    prompt_ledger.length > 0 ? prompt_ledger : existingBible?.prompt_ledger ?? [];

  // 4. Compile World Lore Markdown
  const locations = worldAssets.filter((a) => a.asset_type === 'location');
  const props = worldAssets.filter((a) => a.asset_type === 'prop');
  const lenses = worldAssets.filter((a) => a.asset_type === 'lens_lut');
  const sounds = worldAssets.filter((a) => a.asset_type === 'sound_motif');

  const loreSections: string[] = [];
  if (locations.length > 0 || props.length > 0 || lenses.length > 0 || sounds.length > 0) {
    loreSections.push(`## ${seriesTitle} — Compiled World Vault`);
    if (locations.length > 0) {
      loreSections.push(
        '### Key Locations & Set Plates\n' +
          locations
            .map(
              (l) =>
                `- **${l.name}**${l.role_tag ? ` (${l.role_tag})` : ''}: ${l.visual_prompt || 'Architectural plate locked in Forge World Vault.'}`
            )
            .join('\n')
      );
    }
    if (props.length > 0) {
      loreSections.push(
        '### Canon Props & Artifacts\n' +
          props.map((p) => `- **${p.name}**: ${p.visual_prompt || p.role_tag || 'Key recurring artifact.'}`).join('\n')
      );
    }
    if (lenses.length > 0) {
      loreSections.push(
        '### Virtual Lens & Color LUT Architecture\n' +
          lenses
            .map((lens) => {
              const r = lens.camera_lut_rules;
              const specs = [r.lensStock, r.filmGrain, r.lightingPalette, r.colorLut]
                .filter(Boolean)
                .join(' · ');
              return `- **${lens.name}**: ${specs || lens.visual_prompt}`;
            })
            .join('\n')
      );
    }
    if (sounds.length > 0) {
      loreSections.push(
        '### Sonic & Score Motifs\n' +
          sounds.map((s) => `- **${s.name}**: ${s.voice_profile || s.visual_prompt || 'Recurring thematic cue.'}`).join('\n')
      );
    }
  } else if (existingBible?.world_lore_markdown) {
    loreSections.push(existingBible.world_lore_markdown);
  }

  const world_lore_markdown = loreSections.join('\n\n').trim() || null;

  // 5. Compile Timeline & Season Arc Rules Markdown
  const timelineLines: string[] = [];
  if (sortedPlans.length > 0) {
    timelineLines.push(`## Season Beat & Episode Continuity Ledger`);
    for (const plan of sortedPlans) {
      const epShotsCount = shotCards.filter((s) => s.episode_plan_id === plan.id).length;
      const summaryParts = [
        plan.logline_beat.trim(),
        plan.a_plot_beat.trim() ? `A-Plot: ${plan.a_plot_beat.trim()}` : '',
        plan.cliffhanger_hook.trim() ? `Hook: ${plan.cliffhanger_hook.trim()}` : '',
        plan.continuity_notes.trim() ? `Continuity: ${plan.continuity_notes.trim()}` : '',
      ].filter(Boolean);
      timelineLines.push(
        `- **S${String(plan.season_number).padStart(2, '0')}E${String(plan.episode_number).padStart(2, '0')} — ${plan.title}** [${plan.status}, ${epShotsCount} shots]: ${summaryParts.join(' · ') || 'Scheduled episodic chapter.'}`
      );
    }
  } else if (existingBible?.timeline_rules_markdown) {
    timelineLines.push(existingBible.timeline_rules_markdown);
  }

  const timeline_rules_markdown = timelineLines.join('\n').trim() || null;

  // 6. Compile Human Authorship Log (USCO & EU AI Act Art. 50 Provenance)
  const craftNotes = shotCards
    .map((s) => s.human_craft_note.trim())
    .filter(Boolean);
  const matchCutCount = shotCards.filter((s) => s.links_from_prev_end_frame).length;
  const scriptedEpisodesCount = episodePlans.filter((e) => e.script_markdown.trim().length > 0).length;

  const evaluatedPlatforms = Array.from(
    new Set(
      shotTakes
        .map((t) => resolveTakePlatformLabel(t.platform_slug))
        .filter(Boolean)
    )
  );
  const takeRationales = Array.from(
    new Set(
      [
        ...winningTakes.map((t) => (t.selection_rationale ?? '').trim()),
        ...shotTakes
          .filter((t) => !t.is_winning_take)
          .map((t) => (t.selection_rationale ?? '').trim()),
      ].filter(Boolean)
    )
  );

  const comfyWorkflowProvenance = shotTakes
    .map((take) => {
      const payload = take.dialect_payload;
      if (!payload || typeof payload !== 'object') return null;
      const rawSha = payload.workflowSha256 ?? payload.workflow_sha256;
      if (typeof rawSha !== 'string' || !rawSha.trim()) return null;
      const gpuName = typeof payload.gpuName === 'string' ? payload.gpuName.trim() : '';
      return {
        sha: rawSha.trim(),
        gpuName,
      };
    })
    .filter((item): item is { sha: string; gpuName: string } => item !== null);

  const uniqueComfyDigests = Array.from(
    new Set(comfyWorkflowProvenance.map((entry) => entry.sha))
  );
  const uniqueComfyGpus = Array.from(
    new Set(comfyWorkflowProvenance.map((entry) => entry.gpuName).filter(Boolean))
  );

  const takeCurationSummary =
    shotTakes.length > 0
      ? `Multi-take curation: evaluated ${shotTakes.length} ${shotTakes.length === 1 ? 'take' : 'takes'}${evaluatedPlatforms.length > 0 ? ` across ${evaluatedPlatforms.join('/')}` : ''}; locked ${winningTakes.length} winning ${winningTakes.length === 1 ? 'take' : 'takes'}.`
      : '';
  const takeRationaleSummary =
    takeRationales.length > 0
      ? `Human take selection rationales: ${takeRationales.slice(0, 6).join(' | ')}`
      : '';
  const comfyDigestSummary =
    uniqueComfyDigests.length > 0
      ? `ComfyUI workflow SHA-256 provenance (${uniqueComfyDigests.length} ${uniqueComfyDigests.length === 1 ? 'graph' : 'graphs'}): ${uniqueComfyDigests.slice(0, 6).join(', ')}${uniqueComfyDigests.length > 6 ? ` (+${uniqueComfyDigests.length - 6} more)` : ''}${uniqueComfyGpus.length > 0 ? ` on ${uniqueComfyGpus.slice(0, 3).join(', ')}` : ''}.`
      : '';

  const takeCraftSignalCount =
    shotTakes.length > 0
      ? Math.max(
          1,
          shotTakes.filter((t) => {
            const payload = t.dialect_payload;
            const hasWorkflowSha = Boolean(
              payload &&
                typeof payload === 'object' &&
                typeof (payload.workflowSha256 ?? payload.workflow_sha256) === 'string' &&
                String(payload.workflowSha256 ?? payload.workflow_sha256).trim().length > 0
            );
            return (
              Boolean(t.is_winning_take) ||
              (t.selection_rationale ?? '').trim().length > 0 ||
              hasWorkflowSha
            );
          }).length
        )
      : 0;
  const takeHoursContribution = shotTakes.length * 0.1 + winningTakes.length * 0.05;

  // Phase 26 Human-Authored Direction & Studio Pass Evidence (USCO & EU AI Act Art. 50)
  const codeCanvasTakeCount = shotTakes.filter(
    (t) => t.pass_type === 'code_canvas_plate'
  ).length;
  let vectorShotCount = 0;
  let vectorStrokeCount = 0;
  let actingDriveShotCount = 0;
  const actingDriveSources = new Set<string>();
  for (const shot of shotCards) {
    if (Array.isArray(shot.keyframe_vectors_json) && shot.keyframe_vectors_json.length > 0) {
      vectorShotCount += 1;
      vectorStrokeCount += shot.keyframe_vectors_json.length;
    }
    const hasShotDriveKey =
      typeof shot.driving_motion_r2_key === 'string' &&
      shot.driving_motion_r2_key.trim().length > 0;
    const hasShotDriveSource = Boolean(shot.driving_motion_source);
    if (hasShotDriveKey || hasShotDriveSource) {
      actingDriveShotCount += 1;
      if (shot.driving_motion_source) {
        actingDriveSources.add(
          shot.driving_motion_source === 'webcam_acting'
            ? 'webcam acting'
            : shot.driving_motion_source === 'uploaded_clip'
              ? 'uploaded stunt/reference clip'
              : 'Odin motion rig'
        );
      }
    }
  }
  const maskRepairTakeCount = shotTakes.filter(
    (t) =>
      t.pass_type === 'masked_inpaint' ||
      (typeof t.mask_r2_key === 'string' && t.mask_r2_key.trim().length > 0)
  ).length;
  const actingDriveTakeCount = shotTakes.filter(
    (t) =>
      t.pass_type === 'motion_transfer' ||
      (typeof t.driving_video_r2_key === 'string' && t.driving_video_r2_key.trim().length > 0)
  ).length;
  const lipsyncDubTakeCount = shotTakes.filter(
    (t) => t.pass_type === 'lipsync_dub'
  ).length;
  const upscale4kTakeCount = shotTakes.filter(
    (t) => t.pass_type === 'upscale_4k'
  ).length;
  const parallaxTakeCount = shotTakes.filter(
    (t) => t.pass_type === 'parallax_2_5d'
  ).length;

  const phase26EvidenceParts: string[] = [];
  if (codeCanvasTakeCount > 0) {
    phase26EvidenceParts.push(
      `${codeCanvasTakeCount} deterministic Code-Canvas motion ${codeCanvasTakeCount === 1 ? 'plate' : 'plates'}`
    );
  }
  if (vectorStrokeCount > 0) {
    phase26EvidenceParts.push(
      `${vectorStrokeCount} drawn keyframe motion ${vectorStrokeCount === 1 ? 'vector' : 'vectors'} across ${vectorShotCount} ${vectorShotCount === 1 ? 'shot' : 'shots'}`
    );
  }
  if (maskRepairTakeCount > 0) {
    phase26EvidenceParts.push(
      `${maskRepairTakeCount} painted RGBA repair ${maskRepairTakeCount === 1 ? 'mask' : 'masks'} (pixel-frozen outside mask)`
    );
  }
  const totalActingDrives = actingDriveShotCount + actingDriveTakeCount;
  if (totalActingDrives > 0) {
    const sourceLabel =
      actingDriveSources.size > 0
        ? ` (${Array.from(actingDriveSources).join(', ')})`
        : '';
    phase26EvidenceParts.push(
      `${actingDriveShotCount} shot / ${actingDriveTakeCount} take acting/motion ${totalActingDrives === 1 ? 'drive' : 'drives'}${sourceLabel}`
    );
  }
  if (lipsyncDubTakeCount > 0) {
    phase26EvidenceParts.push(
      `${lipsyncDubTakeCount} locked-voice lip-sync ${lipsyncDubTakeCount === 1 ? 'pass' : 'passes'}`
    );
  }
  if (parallaxTakeCount > 0) {
    phase26EvidenceParts.push(
      `${parallaxTakeCount} 2.5D depth parallax ${parallaxTakeCount === 1 ? 'plate' : 'plates'}`
    );
  }
  if (upscale4kTakeCount > 0) {
    phase26EvidenceParts.push(
      `${upscale4kTakeCount} 4K restoration ${upscale4kTakeCount === 1 ? 'pass' : 'passes'}`
    );
  }

  const phase26CraftLedgerNote =
    phase26EvidenceParts.length > 0
      ? `Directed motion & studio pass authorship: ${phase26EvidenceParts.join('; ')}.`
      : '';
  const phase26CraftSignalCount =
    codeCanvasTakeCount +
    vectorStrokeCount +
    maskRepairTakeCount +
    actingDriveShotCount +
    actingDriveTakeCount +
    lipsyncDubTakeCount +
    parallaxTakeCount +
    upscale4kTakeCount;
  const phase26HoursContribution =
    codeCanvasTakeCount * 0.15 +
    vectorStrokeCount * 0.05 +
    maskRepairTakeCount * 0.25 +
    (actingDriveShotCount + actingDriveTakeCount) * 0.2 +
    lipsyncDubTakeCount * 0.1 +
    parallaxTakeCount * 0.05 +
    upscale4kTakeCount * 0.05;

  const finalCraftComparisons: EmbeddedCraftComparison[] =
    craftComparisons !== undefined
      ? sanitizeEmbeddedCraftComparisons(craftComparisons)
      : existingBible?.human_authorship_log?.craft_comparisons
        ? sanitizeEmbeddedCraftComparisons(existingBible.human_authorship_log.craft_comparisons)
        : [];

  const normalizedFinishingProfiles = (finishingProfiles ?? [])
    .map((profile) =>
      normalizeFinishingProfileRow(
        profile,
        profile?.series_id || 'series',
        profile?.episode_plan_id || 'ep'
      )
    )
    .filter((profile): profile is ForgeFinishingProfile => profile !== null);

  const uniqueMasterShas = Array.from(
    new Set(
      normalizedFinishingProfiles.flatMap((profile) =>
        extractMasterSha256Entries(profile.leitmotif_notes).map(
          (entry) => entry.sha256
        )
      )
    )
  );

  const masterShaProvenanceNote =
    uniqueMasterShas.length > 0
      ? `Cloud FFmpeg Master MP4 SHA-256 provenance (${uniqueMasterShas.length} ${uniqueMasterShas.length === 1 ? 'master' : 'masters'}): ${uniqueMasterShas.slice(0, 6).join(', ')}.`
      : '';

  const finishingLookSummary: string | undefined =
    normalizedFinishingProfiles.length > 0
      ? normalizedFinishingProfiles.length === 1
        ? buildFinishingLookSummaryText(normalizedFinishingProfiles[0])
        : normalizedFinishingProfiles
            .slice(0, 6)
            .map((profile) => {
              const plan = planById.get(profile.episode_plan_id);
              const prefix = plan
                ? `E${String(plan.episode_number).padStart(2, '0')}: `
                : '';
              return `${prefix}${buildFinishingLookSummaryText(profile)}`;
            })
            .join(' | ')
      : existingBible?.human_authorship_log?.finishing_look_summary?.trim() || undefined;

  const previousEmbeddedCraftMinutes = (
    existingBible?.human_authorship_log?.craft_comparisons ?? []
  ).reduce(
    (sum, item) =>
      sum +
      (typeof item.manual_minutes_logged === 'number' &&
      Number.isFinite(item.manual_minutes_logged)
        ? Math.max(0, item.manual_minutes_logged)
        : 0),
    0
  );
  const previousLoggedHours =
    typeof existingBible?.human_authorship_log?.manual_inpainting_hours === 'number' &&
    Number.isFinite(existingBible.human_authorship_log.manual_inpainting_hours)
      ? Math.max(0, existingBible.human_authorship_log.manual_inpainting_hours)
      : 0;
  const previousBaseHours = Math.max(
    0,
    previousLoggedHours - previousEmbeddedCraftMinutes / 60
  );
  const workspaceBaseHours =
    episodePlans.length * 0.75 +
    worldAssets.length * 0.4 +
    shotCards.length * 0.15 +
    takeHoursContribution +
    phase26HoursContribution;
  const craftComparisonMinutes = finalCraftComparisons.reduce(
    (sum, item) => sum + item.manual_minutes_logged,
    0
  );
  const craftComparisonHours = craftComparisonMinutes / 60;

  const estimatedCraftHours = Number(
    (Math.max(previousBaseHours, workspaceBaseHours) + craftComparisonHours).toFixed(2)
  );

  const craftProofSummaryNote =
    finalCraftComparisons.length > 0
      ? `Visual craft proof ledger: ${finalCraftComparisons.length} before/after ${finalCraftComparisons.length === 1 ? 'comparison' : 'comparisons'} (${craftComparisonMinutes} min manual modification logged).`
      : '';

  const compiledCompositingNotes = [
    existingBible?.human_authorship_log?.compositing_notes?.trim(),
    `Forge Production OS compilation: ${episodePlans.length} episode plans (${scriptedEpisodesCount} scripted), ${shotCards.length} sequenced shots (${matchCutCount} match-cut end-frame continuity links).`,
    takeCurationSummary,
    phase26CraftLedgerNote,
    comfyDigestSummary,
    masterShaProvenanceNote,
    takeRationaleSummary,
    craftProofSummaryNote,
    craftNotes.length > 0 ? `Selected craft decisions: ${craftNotes.slice(0, 6).join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const defaultEditorLabel =
    uniqueComfyDigests.length > 0
      ? `${creatorName} (FableForge Episodic Sequencer + ComfyUI Local Bridge)`
      : `${creatorName} (FableForge Episodic Sequencer)`;

  const compiledVoiceProvenanceParts: string[] = [];
  if (sounds.length > 0) {
    compiledVoiceProvenanceParts.push(
      `Locked sonic motifs: ${sounds.map((s) => s.name).join(', ')}`
    );
  }
  if (lipsyncDubTakeCount > 0) {
    compiledVoiceProvenanceParts.push(
      `${lipsyncDubTakeCount} locked-voice lip-sync ${lipsyncDubTakeCount === 1 ? 'pass' : 'passes'} aligned to Room 4 A1 WAV stems`
    );
  }

  const human_authorship_log: HumanAuthorshipLog = {
    script_author: existingBible?.human_authorship_log?.script_author || creatorName || undefined,
    manual_inpainting_hours: estimatedCraftHours > 0 ? estimatedCraftHours : undefined,
    nle_editor: existingBible?.human_authorship_log?.nle_editor || defaultEditorLabel,
    compositing_notes: compiledCompositingNotes || undefined,
    voice_provenance:
      existingBible?.human_authorship_log?.voice_provenance ||
      (compiledVoiceProvenanceParts.length > 0
        ? compiledVoiceProvenanceParts.join(' · ')
        : undefined),
    craft_comparisons:
      finalCraftComparisons.length > 0 ? finalCraftComparisons : undefined,
    finishing_look_summary: finishingLookSummary,
  };

  const uscoReady = Boolean(
    human_authorship_log.script_author ||
      human_authorship_log.nle_editor ||
      human_authorship_log.compositing_notes ||
      finalCraftComparisons.length > 0 ||
      finishingLookSummary ||
      uniqueMasterShas.length > 0 ||
      phase26CraftSignalCount > 0
  );

  return {
    generation_stack,
    character_sheets: finalCharacterSheets,
    prompt_ledger: finalPromptLedger,
    world_lore_markdown,
    timeline_rules_markdown,
    human_authorship_log,
    summary: {
      generationStackCount: generation_stack.length,
      characterSheetCount: finalCharacterSheets.length,
      promptLedgerCount: finalPromptLedger.length,
      episodeBeatCount: sortedPlans.length,
      worldLoreLineCount: world_lore_markdown ? world_lore_markdown.split('\n').length : 0,
      humanCraftNotesCount:
        craftNotes.length +
        takeCraftSignalCount +
        finalCraftComparisons.length +
        phase26CraftSignalCount,
      estimatedCraftHours,
      uscoReady,
    },
    ...(episodeMasterXRayCues.length > 0
      ? { episode_xray_cues: episodeMasterXRayCues }
      : {}),
  };
}

export const MIGRATION_0005_SQL = `-- 0005_episodic_forge_world_vault.sql
CREATE TABLE IF NOT EXISTS public.forge_world_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('character', 'location', 'prop', 'lens_lut', 'sound_motif')),
  name TEXT NOT NULL,
  role_tag TEXT NOT NULL DEFAULT '',
  visual_prompt TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  seed_lock TEXT,
  model_checkpoint TEXT,
  lora_hash TEXT,
  voice_profile TEXT,
  reference_image_url TEXT,
  state_variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  camera_lut_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_world_assets_series
  ON public.forge_world_assets (series_id, asset_type, sort_order);

ALTER TABLE public.forge_world_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_world_assets_owner_all" ON public.forge_world_assets;
CREATE POLICY "forge_world_assets_owner_all" ON public.forge_world_assets FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_world_assets.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_world_assets.series_id AND c.auth_user_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.forge_episode_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  linked_episode_id UUID REFERENCES public.episodes(id) ON DELETE SET NULL,
  season_number INT NOT NULL DEFAULT 1 CHECK (season_number > 0),
  episode_number INT NOT NULL CHECK (episode_number > 0),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'concept' CHECK (status IN ('concept', 'scripted', 'boarding', 'rendering', 'published')),
  logline_beat TEXT NOT NULL DEFAULT '',
  a_plot_beat TEXT NOT NULL DEFAULT '',
  b_plot_beat TEXT NOT NULL DEFAULT '',
  cliffhanger_hook TEXT NOT NULL DEFAULT '',
  continuity_notes TEXT NOT NULL DEFAULT '',
  script_markdown TEXT NOT NULL DEFAULT '',
  target_duration_seconds INT NOT NULL DEFAULT 120 CHECK (target_duration_seconds BETWEEN 15 AND 3600),
  target_aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (target_aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (series_id, season_number, episode_number)
);

CREATE INDEX IF NOT EXISTS idx_forge_episode_plans_series
  ON public.forge_episode_plans (series_id, season_number, episode_number);

ALTER TABLE public.forge_episode_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_episode_plans_owner_all" ON public.forge_episode_plans;
CREATE POLICY "forge_episode_plans_owner_all" ON public.forge_episode_plans FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_episode_plans.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_episode_plans.series_id AND c.auth_user_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.forge_shot_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  episode_plan_id UUID NOT NULL REFERENCES public.forge_episode_plans(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  shot_number INT NOT NULL CHECK (shot_number > 0),
  scene_slugline TEXT NOT NULL DEFAULT '',
  shot_type TEXT NOT NULL DEFAULT 'medium' CHECK (shot_type IN ('establishing', 'wide', 'medium', 'close_up', 'extreme_close_up', 'insert', 'over_shoulder', 'pov')),
  camera_motion TEXT NOT NULL DEFAULT 'static' CHECK (camera_motion IN ('static', 'slow_push_in', 'pull_back', 'pan_left', 'pan_right', 'tracking_dolly', 'handheld', 'crane_up', 'whip_pan')),
  aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')),
  duration_seconds NUMERIC(5,1) NOT NULL DEFAULT 5.0 CHECK (duration_seconds >= 0.5 AND duration_seconds <= 120.0),
  target_model TEXT NOT NULL DEFAULT 'Kling',
  visual_prompt TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  seed_used TEXT,
  sampler_cfg TEXT,
  dialogue_line TEXT NOT NULL DEFAULT '',
  speaker_name TEXT NOT NULL DEFAULT '',
  sfx_ambient_note TEXT NOT NULL DEFAULT '',
  first_frame_url TEXT,
  last_frame_url TEXT,
  links_from_prev_end_frame BOOLEAN NOT NULL DEFAULT FALSE,
  character_asset_ids UUID[] NOT NULL DEFAULT '{}',
  wardrobe_variant_label TEXT,
  location_asset_id UUID REFERENCES public.forge_world_assets(id) ON DELETE SET NULL,
  lens_asset_id UUID REFERENCES public.forge_world_assets(id) ON DELETE SET NULL,
  human_craft_note TEXT NOT NULL DEFAULT '',
  render_status TEXT NOT NULL DEFAULT 'planned' CHECK (render_status IN ('planned', 'keyframed', 'rendered', 'locked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (episode_plan_id, shot_number)
);

CREATE INDEX IF NOT EXISTS idx_forge_shot_cards_episode ON public.forge_shot_cards (episode_plan_id, shot_number);
CREATE INDEX IF NOT EXISTS idx_forge_shot_cards_series ON public.forge_shot_cards (series_id);

ALTER TABLE public.forge_shot_cards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_shot_cards_owner_all" ON public.forge_shot_cards;
CREATE POLICY "forge_shot_cards_owner_all" ON public.forge_shot_cards FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_shot_cards.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_shot_cards.series_id AND c.auth_user_id = auth.uid()));`;
