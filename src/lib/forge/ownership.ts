import type { SupabaseClient, User } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { resolveForgeCapabilities, type ForgeCapabilities } from '@/lib/constants/classes';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { AspectRatio, Creator, Series } from '@/lib/types/database.types';
import type {
  BeatVfxRulesMap,
  CharacterAnatomyTiers,
  CharacterReferenceSheet,
  CharacterVoiceProfile,
  ForgeAssetType,
  ForgeBeatRole,
  ForgeCameraLutRules,
  ForgeCameraMotion,
  ForgeDialogueAudioMode,
  ForgeDialogueDeliveryMode,
  ForgeEpisodePlan,
  ForgeEpisodeStatus,
  ForgePromptDensityMode,
  ForgeReferenceBindingMode,
  ForgeRenderStatus,
  ForgeShotCard,
  ForgeShotType,
  ForgeStateVariant,
  ForgeTempoPacing,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  DrivingMotionSource,
  EconomyTierOverride,
  KeyframeMotionVectorKind,
  KeyframeMotionVectorPoint,
  KeyframeMotionVectorV1,
} from '@/lib/types/phase6-odin-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/ownership.ts is server-only and must never be imported into client components.'
  );
}

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const VALID_ASSET_TYPES = new Set<ForgeAssetType>([
  'character',
  'location',
  'prop',
  'lens_lut',
  'sound_motif',
]);

export const VALID_EPISODE_STATUSES = new Set<ForgeEpisodeStatus>([
  'concept',
  'scripted',
  'boarding',
  'rendering',
  'published',
]);

export const VALID_ASPECT_RATIOS = new Set<AspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
]);

export const VALID_SHOT_TYPES = new Set<ForgeShotType>([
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

export const VALID_CAMERA_MOTIONS = new Set<ForgeCameraMotion>([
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

export const VALID_RENDER_STATUSES = new Set<ForgeRenderStatus>([
  'planned',
  'keyframed',
  'rendered',
  'locked',
]);

export const VALID_DIALOGUE_DELIVERY_MODES = new Set<ForgeDialogueDeliveryMode>([
  'lip_sync',
  'telepathy_closed_mouth',
  'offscreen_vo',
]);

export const VALID_DIALOGUE_AUDIO_MODES = new Set<ForgeDialogueAudioMode>([
  'native_video',
  'tts_overlay_keep_sfx',
  'tts_replace_audio',
]);

export function sanitizeCharacterVoiceProfile(raw: unknown): CharacterVoiceProfile {
  if (!isRecord(raw)) return {};
  const profile: CharacterVoiceProfile = {};
  const voiceName = optionalText(raw.voiceName ?? raw.voice_name, 64);
  const customVoiceId = optionalText(raw.customVoiceId ?? raw.custom_voice_id, 120);
  const actingStyleCue = optionalText(raw.actingStyleCue ?? raw.acting_style_cue, 240);
  const sampleAudioUrl = sanitizeHttpUrl(raw.sampleAudioUrl ?? raw.sample_audio_url);
  if (voiceName) profile.voiceName = voiceName;
  if (customVoiceId) profile.customVoiceId = customVoiceId;
  if (actingStyleCue) profile.actingStyleCue = actingStyleCue;
  if (sampleAudioUrl) profile.sampleAudioUrl = sampleAudioUrl;
  return profile;
}

export const VALID_PROMPT_DENSITY_MODES = new Set<ForgePromptDensityMode>([
  'auto',
  'full_t2v',
  'compact_i2v',
]);

export const VALID_TEMPO_PACING = new Set<ForgeTempoPacing>([
  'snappy_sakuga',
  'balanced',
  'measured_cinema',
  'slow_burn',
]);

export const VALID_REFERENCE_BINDING_MODES = new Set<ForgeReferenceBindingMode>([
  'stylized_element_sheet',
  'decoupled_image_tag',
  'text_only',
]);

export const VALID_BEAT_ROLES = new Set<ForgeBeatRole>([
  'standard',
  'anticipation_coil',
  'impact_apex',
  'recoil_followthrough',
  'comic_hold',
  'elastic_snapback',
  'quiet_breath',
  'transition_wipe',
]);

export function sanitizeHttpUrlArray(raw: unknown, maxItems = 8): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = sanitizeHttpUrl(item);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeCharacterAnatomyTiers(raw: unknown): CharacterAnatomyTiers {
  if (!isRecord(raw)) return {};
  const tiers: CharacterAnatomyTiers = {};
  const head = optionalText(raw.head, 800);
  const upperTorso = optionalText(raw.upperTorso ?? raw.upper_torso, 1200);
  const fullBody = optionalText(raw.fullBody ?? raw.full_body, 1600);
  if (head) tiers.head = head;
  if (upperTorso) tiers.upperTorso = upperTorso;
  if (fullBody) tiers.fullBody = fullBody;
  return tiers;
}

function sanitizeStringArray(raw: unknown, maxItems = 12, maxItemChars = 80): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const clean = trimText(item, maxItemChars);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeBeatVfxRules(raw: unknown): BeatVfxRulesMap {
  if (!isRecord(raw)) return {};
  const result: BeatVfxRulesMap = {};
  for (const [roleKey, ruleRaw] of Object.entries(raw)) {
    if (!VALID_BEAT_ROLES.has(roleKey as ForgeBeatRole) || !isRecord(ruleRaw)) continue;
    const suppressTokens = sanitizeStringArray(ruleRaw.suppressTokens ?? ruleRaw.suppress_tokens, 16, 60);
    const allowTokens = sanitizeStringArray(ruleRaw.allowTokens ?? ruleRaw.allow_tokens, 16, 60);
    const directive = optionalText(ruleRaw.directive, 240);
    result[roleKey as ForgeBeatRole] = {
      ...(suppressTokens.length > 0 ? { suppressTokens } : {}),
      ...(allowTokens.length > 0 ? { allowTokens } : {}),
      ...(directive ? { directive } : {}),
    };
  }
  return result;
}

export function sanitizeCharacterReferenceSheet(raw: unknown): CharacterReferenceSheet {
  if (!isRecord(raw)) return {};
  const sheet: CharacterReferenceSheet = {};
  const front = sanitizeHttpUrl(raw.frontImageUrl);
  const threeQ = sanitizeHttpUrl(raw.threeQuarterImageUrl);
  const expr = sanitizeHttpUrl(raw.expressionSheetUrl);
  const clip = sanitizeHttpUrl(raw.referenceClipUrl);
  const voiceId = optionalText(raw.elementVoiceId, 160);
  if (front) sheet.frontImageUrl = front;
  if (threeQ) sheet.threeQuarterImageUrl = threeQ;
  if (expr) sheet.expressionSheetUrl = expr;
  if (clip) sheet.referenceClipUrl = clip;
  if (voiceId) sheet.elementVoiceId = voiceId;
  return sheet;
}

export const VALID_DRIVING_MOTION_SOURCES = new Set<DrivingMotionSource>([
  'webcam_acting',
  'uploaded_clip',
  'odin_motion_rig',
]);

export const VALID_ECONOMY_TIER_OVERRIDES = new Set<EconomyTierOverride>([
  'auto',
  'code_canvas_plate',
  'parallax_2_5d',
  'vertex_veo_lite',
  'wholesale_hub',
]);

export function sanitizeKeyframeMotionVectors(raw: unknown): KeyframeMotionVectorV1[] {
  if (!Array.isArray(raw)) return [];
  const out: KeyframeMotionVectorV1[] = [];
  for (let i = 0; i < raw.length && out.length < 32; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const rawKind = typeof item.kind === 'string' ? item.kind.trim() : '';
    const kind: KeyframeMotionVectorKind =
      rawKind === 'character_path' ? 'character_path' : 'camera_move';
    const rawPoints = Array.isArray(item.points) ? item.points : [];
    const points: KeyframeMotionVectorPoint[] = [];
    for (let p = 0; p < rawPoints.length && points.length < 64; p += 1) {
      const pt = rawPoints[p];
      if (!isRecord(pt)) continue;
      const x = Number(pt.x);
      const y = Number(pt.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      points.push({
        x: Math.max(0, Math.min(1, Number(x.toFixed(4)))),
        y: Math.max(0, Math.min(1, Number(y.toFixed(4)))),
      });
    }
    if (points.length < 2) continue;
    const id = trimText(item.id, 64) || `vec-${i + 1}`;
    const characterTag = optionalText(item.characterTag ?? item.character_tag, 64);
    const label = optionalText(item.label, 80);
    const rawRatio = Number(item.durationRatio ?? item.duration_ratio);
    const durationRatio =
      Number.isFinite(rawRatio) && rawRatio > 0 && rawRatio <= 1
        ? Number(rawRatio.toFixed(2))
        : undefined;
    out.push({
      id,
      kind,
      points,
      ...(characterTag ? { characterTag } : {}),
      ...(label ? { label } : {}),
      ...(durationRatio !== undefined ? { durationRatio } : {}),
    });
  }
  return out;
}

export function sanitizeVaultObjectKeyOrNull(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > 300 ||
    trimmed.startsWith('/') ||
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes('//') ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return null;
  }
  return /^(?:takes|driving-clips|masks|motion-rigs|stems)\/[a-zA-Z0-9/_-]+\.(?:mp4|webm|png|wav)$/.test(
    trimmed
  )
    ? trimmed
    : null;
}

export function sanitizeCharacterStateMap(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const result: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (count >= 24) break;
    const cleanKey = key.trim();
    if (!UUID_RE.test(cleanKey)) continue;
    const label = trimText(value, 80);
    if (!label) continue;
    result[cleanKey] = label;
    count += 1;
  }
  return result;
}

export const FORGE_PRIVATE_NO_STORE_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
} as const;

export type ForgeSeriesAuthorization =
  | {
      ok: true;
      user: User;
      supabase: SupabaseClient;
      db: SupabaseClient;
      creator: Creator | null;
      series: Series;
      isCurator: boolean;
      capabilities: ForgeCapabilities;
    }
  | {
      ok: false;
      response: NextResponse;
    };

export async function requireAuthenticatedRequest(): Promise<
  | { ok: true; user: User; supabase: SupabaseClient }
  | { ok: false; response: NextResponse }
> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Supabase is not configured.' },
        { status: 503, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  return { ok: true, user, supabase };
}

export async function authorizeForgeSeriesAccess(
  seriesId: string
): Promise<ForgeSeriesAuthorization> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Supabase is not configured.' },
        { status: 503, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  const cleanSeriesId = typeof seriesId === 'string' ? seriesId.trim() : '';
  if (!UUID_RE.test(cleanSeriesId)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'A valid seriesId UUID is required.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  const isCurator = isUserAdmin(user.email ?? null);
  const adminClient = isCurator ? createAdminClient() : null;
  const readClient = adminClient ?? supabase;

  const [{ data: creatorRow }, { data: seriesRow }] = await Promise.all([
    supabase
      .from('creators')
      .select('*')
      .eq('auth_user_id', user.id)
      .maybeSingle(),
    readClient
      .from('series')
      .select('*')
      .eq('id', cleanSeriesId)
      .maybeSingle(),
  ]);

  const creator = (creatorRow as Creator | null) ?? null;
  const series = (seriesRow as Series | null) ?? null;

  if (!series) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Series not found.' },
        { status: 404, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  const ownsSeries = Boolean(creator && series.creator_id === creator.id);

  if (!isCurator && !ownsSeries) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'You do not have permission to access this Forge series.' },
        { status: 403, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  const db = isCurator && !ownsSeries ? (adminClient ?? supabase) : supabase;
  const capabilities = resolveForgeCapabilities(creator, isCurator);

  return {
    ok: true,
    user,
    supabase,
    db,
    creator,
    series,
    isCurator,
    capabilities,
  };
}

export async function verifyEpisodePlanBelongsToSeries(
  client: SupabaseClient,
  episodePlanId: string,
  seriesId: string
): Promise<boolean> {
  const cleanPlanId = typeof episodePlanId === 'string' ? episodePlanId.trim() : '';
  const cleanSeriesId = typeof seriesId === 'string' ? seriesId.trim() : '';

  if (!cleanPlanId || !UUID_RE.test(cleanSeriesId)) {
    return false;
  }

  // Pre-0005 local/starter plans may carry non-UUID ids; probe table existence first.
  if (!UUID_RE.test(cleanPlanId)) {
    const { error: probeError } = await client
      .from('forge_episode_plans')
      .select('id')
      .limit(1);
    return Boolean(probeError && isMissingSchemaError(probeError));
  }

  const { data, error } = await client
    .from('forge_episode_plans')
    .select('id, series_id')
    .eq('id', cleanPlanId)
    .maybeSingle();

  if (error) {
    return isMissingSchemaError(error);
  }

  if (!data) {
    return false;
  }

  return (data as { series_id?: string }).series_id === cleanSeriesId;
}

export function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function trimText(val: unknown, maxLength: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLength) : '';
}

export function optionalText(val: unknown, maxLength: number): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, maxLength);
  return trimmed.length > 0 ? trimmed : null;
}

export function sanitizeHttpUrl(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return isSafeExternalHttpUrl(trimmed) ? trimmed : null;
}

export function clampNumber(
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

export function resolveAspectRatio(
  candidate: unknown,
  seriesDefault?: string | null
): AspectRatio {
  if (typeof candidate === 'string' && VALID_ASPECT_RATIOS.has(candidate as AspectRatio)) {
    return candidate as AspectRatio;
  }
  if (
    typeof seriesDefault === 'string' &&
    VALID_ASPECT_RATIOS.has(seriesDefault as AspectRatio)
  ) {
    return seriesDefault as AspectRatio;
  }
  return '16:9';
}

export function sanitizeStateVariants(raw: unknown): ForgeStateVariant[] {
  if (!Array.isArray(raw)) return [];
  const results: ForgeStateVariant[] = [];

  for (const item of raw) {
    if (!isRecord(item)) continue;
    const label = trimText(item.label, 80);
    if (!label) continue;

    const id = trimText(item.id, 64) || crypto.randomUUID();
    const episodeRange = trimText(item.episodeRange, 40);
    const promptDelta = trimText(item.promptDelta, 1500);
    const referenceImageUrl = sanitizeHttpUrl(item.referenceImageUrl);

    results.push({
      id,
      label,
      episodeRange,
      promptDelta,
      ...(referenceImageUrl ? { referenceImageUrl } : {}),
    });

    if (results.length >= 24) break;
  }

  return results;
}

export function sanitizeCameraLutRules(raw: unknown): ForgeCameraLutRules {
  if (!isRecord(raw)) return {};
  const rules: ForgeCameraLutRules = {};

  const lensStock = trimText(raw.lensStock, 160);
  const filmGrain = trimText(raw.filmGrain, 160);
  const lightingPalette = trimText(raw.lightingPalette, 200);
  const colorLut = trimText(raw.colorLut, 160);
  const aspectGuidance = trimText(raw.aspectGuidance, 160);

  if (lensStock) rules.lensStock = lensStock;
  if (filmGrain) rules.filmGrain = filmGrain;
  if (lightingPalette) rules.lightingPalette = lightingPalette;
  if (colorLut) rules.colorLut = colorLut;
  if (aspectGuidance) rules.aspectGuidance = aspectGuidance;

  return rules;
}

export function normalizeWorldAssetRow(raw: unknown): ForgeWorldAsset | null {
  if (!isRecord(raw)) return null;
  const id = trimText(raw.id, 64);
  const seriesId = trimText(raw.series_id, 64);
  const creatorId = trimText(raw.creator_id, 64);
  const name = trimText(raw.name, 120);
  const assetTypeRaw = typeof raw.asset_type === 'string' ? raw.asset_type : 'character';
  const assetType: ForgeAssetType = VALID_ASSET_TYPES.has(assetTypeRaw as ForgeAssetType)
    ? (assetTypeRaw as ForgeAssetType)
    : 'character';

  if (!id || !name) return null;

  const now = new Date().toISOString();
  const bindingModeRaw =
    typeof raw.reference_binding_mode === 'string'
      ? raw.reference_binding_mode.trim()
      : 'stylized_element_sheet';
  const referenceBindingMode: ForgeReferenceBindingMode =
    VALID_REFERENCE_BINDING_MODES.has(bindingModeRaw as ForgeReferenceBindingMode)
      ? (bindingModeRaw as ForgeReferenceBindingMode)
      : 'stylized_element_sheet';

  return {
    id,
    series_id: seriesId,
    creator_id: creatorId,
    asset_type: assetType,
    name,
    role_tag: trimText(raw.role_tag, 120),
    visual_prompt: trimText(raw.visual_prompt, 4000),
    negative_prompt: trimText(raw.negative_prompt, 2000),
    seed_lock: optionalText(raw.seed_lock, 120),
    model_checkpoint: optionalText(raw.model_checkpoint, 120),
    lora_hash: optionalText(raw.lora_hash, 300),
    voice_profile: optionalText(raw.voice_profile, 240),
    voice_profile_json: sanitizeCharacterVoiceProfile(raw.voice_profile_json),
    reference_image_url: sanitizeHttpUrl(raw.reference_image_url),
    reference_sheet_json: sanitizeCharacterReferenceSheet(raw.reference_sheet_json),
    raw_source_photo_url: sanitizeHttpUrl(raw.raw_source_photo_url),
    stylized_turnaround_url: sanitizeHttpUrl(raw.stylized_turnaround_url),
    element_sheet_urls: sanitizeHttpUrlArray(raw.element_sheet_urls, 8),
    reference_binding_mode: referenceBindingMode,
    anatomy_tiers_json: sanitizeCharacterAnatomyTiers(raw.anatomy_tiers_json),
    beat_vfx_rules_json: sanitizeBeatVfxRules(raw.beat_vfx_rules_json),
    state_variants: sanitizeStateVariants(raw.state_variants),
    camera_lut_rules: sanitizeCameraLutRules(raw.camera_lut_rules),
    sort_order: clampNumber(raw.sort_order, 0, 10000, 0),
    created_at: trimText(raw.created_at, 64) || now,
    updated_at: trimText(raw.updated_at, 64) || now,
  };
}

export function normalizeEpisodePlanRow(
  raw: unknown,
  seriesDefaultAspect?: string | null
): ForgeEpisodePlan | null {
  if (!isRecord(raw)) return null;
  const id = trimText(raw.id, 64);
  const seriesId = trimText(raw.series_id, 64);
  const title = trimText(raw.title, 160);
  if (!id || !title) return null;

  const statusRaw = typeof raw.status === 'string' ? raw.status : 'concept';
  const status: ForgeEpisodeStatus = VALID_EPISODE_STATUSES.has(
    statusRaw as ForgeEpisodeStatus
  )
    ? (statusRaw as ForgeEpisodeStatus)
    : 'concept';

  const now = new Date().toISOString();
  const linkedEpisodeId =
    typeof raw.linked_episode_id === 'string' && UUID_RE.test(raw.linked_episode_id.trim())
      ? raw.linked_episode_id.trim()
      : null;

  return {
    id,
    series_id: seriesId,
    linked_episode_id: linkedEpisodeId,
    season_number: clampNumber(raw.season_number, 1, 99, 1),
    episode_number: clampNumber(raw.episode_number, 1, 999, 1),
    title,
    status,
    logline_beat: trimText(raw.logline_beat, 2000),
    a_plot_beat: trimText(raw.a_plot_beat, 2000),
    b_plot_beat: trimText(raw.b_plot_beat, 2000),
    cliffhanger_hook: trimText(raw.cliffhanger_hook, 2000),
    continuity_notes: trimText(raw.continuity_notes, 4000),
    script_markdown: trimText(raw.script_markdown, 50000),
    target_duration_seconds: clampNumber(raw.target_duration_seconds, 15, 3600, 120),
    target_aspect_ratio: resolveAspectRatio(raw.target_aspect_ratio, seriesDefaultAspect),
    auto_prune_takes:
      typeof raw.auto_prune_takes === 'boolean' ? raw.auto_prune_takes : true,
    created_at: trimText(raw.created_at, 64) || now,
    updated_at: trimText(raw.updated_at, 64) || now,
  };
}

export function filterUuidArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!UUID_RE.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= 24) break;
  }

  return result;
}

export function normalizeShotCardRow(
  raw: unknown,
  seriesDefaultAspect?: string | null
): ForgeShotCard | null {
  if (!isRecord(raw)) return null;
  const id = trimText(raw.id, 64);
  const episodePlanId = trimText(raw.episode_plan_id, 64);
  const seriesId = trimText(raw.series_id, 64);
  if (!id) return null;

  const shotTypeRaw = typeof raw.shot_type === 'string' ? raw.shot_type : 'medium';
  const shotType: ForgeShotType = VALID_SHOT_TYPES.has(shotTypeRaw as ForgeShotType)
    ? (shotTypeRaw as ForgeShotType)
    : 'medium';

  const cameraMotionRaw =
    typeof raw.camera_motion === 'string' ? raw.camera_motion : 'static';
  const cameraMotion: ForgeCameraMotion = VALID_CAMERA_MOTIONS.has(
    cameraMotionRaw as ForgeCameraMotion
  )
    ? (cameraMotionRaw as ForgeCameraMotion)
    : 'static';

  const renderStatusRaw =
    typeof raw.render_status === 'string' ? raw.render_status : 'planned';
  const renderStatus: ForgeRenderStatus = VALID_RENDER_STATUSES.has(
    renderStatusRaw as ForgeRenderStatus
  )
    ? (renderStatusRaw as ForgeRenderStatus)
    : 'planned';

  const locationAssetId =
    typeof raw.location_asset_id === 'string' && UUID_RE.test(raw.location_asset_id.trim())
      ? raw.location_asset_id.trim()
      : null;

  const lensAssetId =
    typeof raw.lens_asset_id === 'string' && UUID_RE.test(raw.lens_asset_id.trim())
      ? raw.lens_asset_id.trim()
      : null;

  const now = new Date().toISOString();

  const characterIds = filterUuidArray(raw.character_asset_ids);
  const wardrobeLabel = optionalText(raw.wardrobe_variant_label, 80);
  const characterStateMap = sanitizeCharacterStateMap(raw.character_state_map);
  if (
    Object.keys(characterStateMap).length === 0 &&
    wardrobeLabel &&
    characterIds.length === 1
  ) {
    characterStateMap[characterIds[0]] = wardrobeLabel;
  }

  const deliveryRaw =
    typeof raw.dialogue_delivery_mode === 'string'
      ? raw.dialogue_delivery_mode.trim()
      : 'lip_sync';
  const dialogueDeliveryMode: ForgeDialogueDeliveryMode =
    VALID_DIALOGUE_DELIVERY_MODES.has(deliveryRaw as ForgeDialogueDeliveryMode)
      ? (deliveryRaw as ForgeDialogueDeliveryMode)
      : 'lip_sync';

  const densityRaw =
    typeof raw.prompt_density_mode === 'string'
      ? raw.prompt_density_mode.trim()
      : 'auto';
  const promptDensityMode: ForgePromptDensityMode =
    VALID_PROMPT_DENSITY_MODES.has(densityRaw as ForgePromptDensityMode)
      ? (densityRaw as ForgePromptDensityMode)
      : 'auto';

  const tempoRaw =
    typeof raw.tempo_pacing === 'string' ? raw.tempo_pacing.trim() : 'balanced';
  const tempoPacing: ForgeTempoPacing = VALID_TEMPO_PACING.has(
    tempoRaw as ForgeTempoPacing
  )
    ? (tempoRaw as ForgeTempoPacing)
    : 'balanced';

  const dialogueAudioModeRaw =
    typeof raw.dialogue_audio_mode === 'string'
      ? raw.dialogue_audio_mode.trim()
      : 'native_video';
  const dialogueAudioMode: ForgeDialogueAudioMode =
    VALID_DIALOGUE_AUDIO_MODES.has(dialogueAudioModeRaw as ForgeDialogueAudioMode)
      ? (dialogueAudioModeRaw as ForgeDialogueAudioMode)
      : 'native_video';

  const beatRoleRaw =
    typeof raw.beat_role === 'string' ? raw.beat_role.trim() : 'standard';
  const beatRole: ForgeBeatRole = VALID_BEAT_ROLES.has(beatRoleRaw as ForgeBeatRole)
    ? (beatRoleRaw as ForgeBeatRole)
    : 'standard';

  const rawCutRhythm = raw.cut_rhythm_seconds;
  const cutRhythmSeconds =
    rawCutRhythm === null || rawCutRhythm === undefined || rawCutRhythm === ''
      ? null
      : clampNumber(rawCutRhythm, 0.25, 30.0, 1.0, 2);

  const drivingMotionR2Key = sanitizeVaultObjectKeyOrNull(
    raw.driving_motion_r2_key ?? raw.drivingMotionR2Key
  );
  const rawDrivingSource =
    typeof (raw.driving_motion_source ?? raw.drivingMotionSource) === 'string'
      ? String(raw.driving_motion_source ?? raw.drivingMotionSource).trim()
      : '';
  const drivingMotionSource: DrivingMotionSource | null =
    VALID_DRIVING_MOTION_SOURCES.has(rawDrivingSource as DrivingMotionSource)
      ? (rawDrivingSource as DrivingMotionSource)
      : null;
  const keyframeVectorsJson = sanitizeKeyframeMotionVectors(
    raw.keyframe_vectors_json ?? raw.keyframeVectorsJson
  );
  const rawEconomyOverride =
    typeof (raw.economy_tier_override ?? raw.economyTierOverride) === 'string'
      ? String(raw.economy_tier_override ?? raw.economyTierOverride).trim()
      : '';
  const economyTierOverride: EconomyTierOverride | null =
    VALID_ECONOMY_TIER_OVERRIDES.has(rawEconomyOverride as EconomyTierOverride)
      ? (rawEconomyOverride as EconomyTierOverride)
      : null;

  return {
    id,
    episode_plan_id: episodePlanId,
    series_id: seriesId,
    shot_number: clampNumber(raw.shot_number, 1, 9999, 1),
    scene_slugline: trimText(raw.scene_slugline, 200),
    shot_type: shotType,
    camera_motion: cameraMotion,
    aspect_ratio: resolveAspectRatio(raw.aspect_ratio, seriesDefaultAspect),
    duration_seconds: clampNumber(raw.duration_seconds, 0.5, 120.0, 5.0, 1),
    target_model: trimText(raw.target_model, 80) || 'Kling',
    visual_prompt: trimText(raw.visual_prompt, 4000),
    negative_prompt: trimText(raw.negative_prompt, 2000),
    seed_used: optionalText(raw.seed_used, 120),
    sampler_cfg: optionalText(raw.sampler_cfg, 120),
    dialogue_line: trimText(raw.dialogue_line, 2000),
    speaker_name: trimText(raw.speaker_name, 80),
    sfx_ambient_note: trimText(raw.sfx_ambient_note, 500),
    override_dialogue_audio_url: sanitizeHttpUrl(raw.override_dialogue_audio_url),
    dialogue_audio_mode: dialogueAudioMode,
    first_frame_url: sanitizeHttpUrl(raw.first_frame_url),
    last_frame_url: sanitizeHttpUrl(raw.last_frame_url),
    links_from_prev_end_frame: Boolean(raw.links_from_prev_end_frame),
    character_asset_ids: characterIds,
    wardrobe_variant_label: wardrobeLabel,
    character_state_map: characterStateMap,
    dialogue_delivery_mode: dialogueDeliveryMode,
    prompt_density_mode: promptDensityMode,
    motion_blueprint_slug: optionalText(raw.motion_blueprint_slug, 100),
    tempo_pacing: tempoPacing,
    beat_role: beatRole,
    cut_rhythm_seconds: cutRhythmSeconds,
    extreme_angle_preset: optionalText(raw.extreme_angle_preset, 80),
    lock_snapback_end_frame: Boolean(raw.lock_snapback_end_frame),
    location_asset_id: locationAssetId,
    lens_asset_id: lensAssetId,
    human_craft_note: trimText(raw.human_craft_note, 1000),
    render_status: renderStatus,
    driving_motion_r2_key: drivingMotionR2Key,
    driving_motion_source: drivingMotionSource,
    keyframe_vectors_json: keyframeVectorsJson,
    economy_tier_override: economyTierOverride,
    created_at: trimText(raw.created_at, 64) || now,
    updated_at: trimText(raw.updated_at, 64) || now,
  };
}

export async function parseJsonBodyObject(
  request: NextRequest,
  allowEmpty = false
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  let rawText = '';
  try {
    rawText = await request.text();
  } catch (err) {
    console.warn('[api/forge] failed reading request body:', err);
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unable to read request body.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  if (!rawText.trim()) {
    if (allowEmpty) {
      return { ok: true, data: {} };
    }
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'JSON request body is required.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }

  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!isRecord(parsed)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Request body must be a JSON object.' },
          { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
        ),
      };
    }
    return { ok: true, data: parsed };
  } catch (err) {
    console.warn('[api/forge] invalid JSON body:', err);
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid JSON request body.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      ),
    };
  }
}

export function extractSeriesId(
  body: Record<string, unknown>,
  searchParams?: URLSearchParams
): string {
  const fromQuery = searchParams?.get('seriesId') ?? searchParams?.get('series_id') ?? '';
  if (fromQuery.trim()) return fromQuery.trim();
  if (typeof body.seriesId === 'string' && body.seriesId.trim()) {
    return body.seriesId.trim();
  }
  if (typeof body.series_id === 'string' && body.series_id.trim()) {
    return body.series_id.trim();
  }
  return '';
}
