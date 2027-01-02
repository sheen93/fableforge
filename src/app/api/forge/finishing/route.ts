import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import {
  normalizeFinishingProfileRow,
  sanitizeShotEditDecisions,
  VALID_FINISHING_FPS,
  VALID_LOOK_PRESET_SLUGS,
  VALID_ROOM_TONE_PRESETS,
} from '@/lib/forge/bible-compiler';
import { clampLutParameters } from '@/lib/forge/finishing-look-engine';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import { validateGeminiInteractionId } from '@/lib/forge/gemini-omni-protocol';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  FORGE_PRIVATE_NO_STORE_HEADERS,
  isRecord,
  optionalText,
  parseJsonBodyObject,
  trimText,
  UUID_RE,
  verifyEpisodePlanBelongsToSeries,
} from '@/lib/forge/ownership';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { SequenceTopologyMode } from '@/lib/types/phase6-odin-bridge.types';
import type {
  FinishingAudioPolicy,
  FinishingFps,
  ForgeFinishingProfile,
  ImpactFlashMarker,
  LookPresetSlug,
  RoomTonePresetSlug,
  SilenceGateWindow,
  SpotFoleyCue,
  SpotFoleyPresetSlug,
} from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const VALID_SEQUENCE_TOPOLOGY_MODES = new Set<SequenceTopologyMode>([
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

const VALID_SPOT_FOLEY_PRESETS = new Set<SpotFoleyPresetSlug>([
  'blink_pop',
  'dry_cough',
  'boxing_bell',
  'sub_punch_crack',
  'custom_url',
]);

function sanitizeSilenceWindows(raw: unknown): SilenceGateWindow[] {
  if (!Array.isArray(raw)) return [];
  const out: SilenceGateWindow[] = [];
  for (let i = 0; i < raw.length && out.length < 64; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const startSec = clampNumber(item.startSec ?? item.start_sec, 0, 300, 0, 2);
    const endSec = clampNumber(item.endSec ?? item.end_sec, startSec, 300, startSec + 0.5, 2);
    if (endSec <= startSec) continue;
    out.push({
      id: trimText(item.id, 64) || `silence-${i + 1}`,
      startSec,
      endSec,
      fadeMs: clampNumber(item.fadeMs ?? item.fade_ms ?? item.rampMs, 5, 250, 15, 0),
      label: trimText(item.label, 120) || 'Silence Drop',
    });
  }
  return out;
}

function sanitizeImpactFlashes(raw: unknown): ImpactFlashMarker[] {
  if (!Array.isArray(raw)) return [];
  const out: ImpactFlashMarker[] = [];
  for (let i = 0; i < raw.length && out.length < 64; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const rawFrames = Number(item.durationFrames ?? item.duration_frames ?? item.frameCount ?? 2);
    const durationFrames: 2 | 3 = rawFrames === 3 ? 3 : 2;
    const rawContrast = trimText(item.contrastMode ?? item.contrast_mode, 32);
    const contrastMode: 'bw_high_contrast' | 'inverted_ink' =
      rawContrast === 'inverted_ink' || item.invert === true
        ? 'inverted_ink'
        : 'bw_high_contrast';
    out.push({
      id: trimText(item.id, 64) || `flash-${i + 1}`,
      atSec: clampNumber(item.atSec ?? item.at_sec, 0, 300, 0, 2),
      durationFrames,
      contrastMode,
      label: trimText(item.label, 120) || 'Impact Flash',
    });
  }
  return out;
}

function sanitizeSpotFoleyCues(raw: unknown): SpotFoleyCue[] {
  if (!Array.isArray(raw)) return [];
  const out: SpotFoleyCue[] = [];
  for (let i = 0; i < raw.length && out.length < 64; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const rawPreset = trimText(item.preset, 40);
    const preset: SpotFoleyPresetSlug = VALID_SPOT_FOLEY_PRESETS.has(
      rawPreset as SpotFoleyPresetSlug
    )
      ? (rawPreset as SpotFoleyPresetSlug)
      : 'blink_pop';
    const rawCustomUrl = trimText(item.customUrl ?? item.custom_url, 2048);
    const customUrl =
      rawCustomUrl && isValidPublicHttpsMusicUrl(rawCustomUrl) ? rawCustomUrl : null;
    if (preset === 'custom_url' && !customUrl) continue;
    out.push({
      id: trimText(item.id, 64) || `foley-${i + 1}`,
      preset,
      atSec: clampNumber(item.atSec ?? item.at_sec, 0, 300, 0, 2),
      gainDb: clampNumber(item.gainDb ?? item.gain_db, -36, 12, 0, 1),
      ...(customUrl ? { customUrl } : {}),
      label: trimText(item.label, 120) || preset.replace(/_/g, ' '),
    });
  }
  return out;
}

function overlayPhase23FinishingFields(
  base: ForgeFinishingProfile,
  rawRow: unknown
): ForgeFinishingProfile {
  if (!isRecord(rawRow)) return base;
  const rawMode = trimText(rawRow.sequence_topology_mode ?? rawRow.sequenceTopologyMode, 40);
  const sequenceTopologyMode: SequenceTopologyMode = VALID_SEQUENCE_TOPOLOGY_MODES.has(
    rawMode as SequenceTopologyMode
  )
    ? (rawMode as SequenceTopologyMode)
    : (base.sequence_topology_mode ?? 'atomic_shots');
  const rawPolicy = trimText(rawRow.audio_policy ?? rawRow.audioPolicy, 40);
  const audioPolicy: FinishingAudioPolicy = VALID_AUDIO_POLICIES.has(
    rawPolicy as FinishingAudioPolicy
  )
    ? (rawPolicy as FinishingAudioPolicy)
    : (base.audio_policy ?? 'preserve_native');
  return {
    ...base,
    sequence_topology_mode: sequenceTopologyMode,
    silence_windows_json: sanitizeSilenceWindows(
      rawRow.silence_windows_json ?? rawRow.silenceWindows ?? base.silence_windows_json
    ),
    impact_flash_markers_json: sanitizeImpactFlashes(
      rawRow.impact_flash_markers_json ?? rawRow.impactFlashes ?? base.impact_flash_markers_json
    ),
    spot_foley_cues_json: sanitizeSpotFoleyCues(
      rawRow.spot_foley_cues_json ?? rawRow.spotFoleyCues ?? base.spot_foley_cues_json
    ),
    audio_policy: audioPolicy,
    static_paper_texture_enabled:
      typeof rawRow.static_paper_texture_enabled === 'boolean'
        ? rawRow.static_paper_texture_enabled
        : typeof rawRow.staticPaperTextureEnabled === 'boolean'
          ? rawRow.staticPaperTextureEnabled
          : Boolean(base.static_paper_texture_enabled),
  };
}

function isValidPublicHttpsMusicUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return false;
  }
  if (!isSafeExternalHttpUrl(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      isBlockedHostnameOrIp(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab]/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[api/forge/finishing] rejected invalid music_track_url:', err);
    return false;
  }
}

async function requireAuthenticatedRequest(): Promise<NextResponse | null> {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      );
    }
    return null;
  } catch (err) {
    console.warn('[api/forge/finishing] authentication probe failed:', err);
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }
}

export async function GET(request: NextRequest) {
  const unauthenticatedResponse = await requireAuthenticatedRequest();
  if (unauthenticatedResponse) return unauthenticatedResponse;

  const searchParams = request.nextUrl.searchParams;
  const seriesId = (
    searchParams.get('seriesId') ??
    searchParams.get('series_id') ??
    ''
  ).trim();
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const episodePlanId = (
    searchParams.get('episodePlanId') ??
    searchParams.get('episode_plan_id') ??
    ''
  ).trim();

  if (!episodePlanId) {
    return NextResponse.json(
      { error: 'episodePlanId is required.' },
      { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  const belongs = await verifyEpisodePlanBelongsToSeries(
    auth.db,
    episodePlanId,
    seriesId
  );
  if (!belongs) {
    return NextResponse.json(
      {
        error:
          'Episode plan does not belong to this series or could not be verified.',
      },
      { status: 403, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  if (!UUID_RE.test(episodePlanId)) {
    const { error: probeError } = await auth.db
      .from('forge_finishing_profiles')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        profile: null,
        schema0008Applied: false,
      });
    }

    return NextResponse.json(
      { error: 'A valid episodePlanId UUID is required.' },
      { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  const { data, error } = await auth.db
    .from('forge_finishing_profiles')
    .select('*')
    .eq('series_id', seriesId)
    .eq('episode_plan_id', episodePlanId)
    .maybeSingle();

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        profile: null,
        schema0008Applied: false,
      });
    }

    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          error,
          'Unable to load Forge finishing profile.'
        ),
      },
      { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  const profile = data
    ? normalizeFinishingProfileRow(data, seriesId, episodePlanId)
    : null;

  return NextResponse.json({
    profile: profile ? overlayPhase23FinishingFields(profile, data) : null,
    schema0008Applied: true,
  });
}

export async function PUT(request: NextRequest) {
  const unauthenticatedResponse = await requireAuthenticatedRequest();
  if (unauthenticatedResponse) return unauthenticatedResponse;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const searchParams = request.nextUrl.searchParams;
  const seriesId = extractSeriesId(body, searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const episodePlanId = trimText(
    body.episodePlanId ??
      body.episode_plan_id ??
      searchParams.get('episodePlanId') ??
      searchParams.get('episode_plan_id'),
    64
  );

  if (!episodePlanId) {
    return NextResponse.json(
      { error: 'episodePlanId is required.' },
      { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  const belongs = await verifyEpisodePlanBelongsToSeries(
    auth.db,
    episodePlanId,
    seriesId
  );
  if (!belongs) {
    return NextResponse.json(
      {
        error:
          'Episode plan does not belong to this series or could not be verified.',
      },
      { status: 403, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  // Validate fps (24 | 25 | 30)
  let fps: FinishingFps = 24;
  if (body.fps !== undefined && body.fps !== null) {
    const parsedFps =
      typeof body.fps === 'number' ? body.fps : Number(body.fps);
    if (
      !Number.isInteger(parsedFps) ||
      !VALID_FINISHING_FPS.has(parsedFps as FinishingFps)
    ) {
      return NextResponse.json(
        { error: 'fps must be 24, 25, or 30.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      );
    }
    fps = parsedFps as FinishingFps;
  }

  // Validate look_preset_slug
  const rawLookPreset = body.look_preset_slug ?? body.lookPresetSlug;
  let lookPresetSlug: LookPresetSlug = 'kodak_2383_print';
  if (rawLookPreset !== undefined && rawLookPreset !== null) {
    if (
      typeof rawLookPreset !== 'string' ||
      !VALID_LOOK_PRESET_SLUGS.has(rawLookPreset.trim() as LookPresetSlug)
    ) {
      return NextResponse.json(
        { error: 'Unsupported look_preset_slug.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      );
    }
    lookPresetSlug = rawLookPreset.trim() as LookPresetSlug;
  }

  // Clamp lut_parameters
  const rawLut = body.lut_parameters ?? body.lutParameters;
  if (rawLut !== undefined && rawLut !== null && !isRecord(rawLut)) {
    return NextResponse.json(
      { error: 'lut_parameters must be an object.' },
      { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }
  const lutRecord = isRecord(rawLut) ? rawLut : {};
  const lutParameters = clampLutParameters({
    contrast:
      lutRecord.contrast !== undefined ? Number(lutRecord.contrast) : undefined,
    warmth:
      lutRecord.warmth !== undefined ? Number(lutRecord.warmth) : undefined,
    saturation:
      lutRecord.saturation !== undefined
        ? Number(lutRecord.saturation)
        : undefined,
    halation:
      lutRecord.halation !== undefined ? Number(lutRecord.halation) : undefined,
    grain: lutRecord.grain !== undefined ? Number(lutRecord.grain) : undefined,
  });

  // Validate room_tone_preset
  const rawRoomTonePreset = body.room_tone_preset ?? body.roomTonePreset;
  let roomTonePreset: RoomTonePresetSlug = 'cinema_room_air';
  if (rawRoomTonePreset !== undefined && rawRoomTonePreset !== null) {
    if (
      typeof rawRoomTonePreset !== 'string' ||
      !VALID_ROOM_TONE_PRESETS.has(
        rawRoomTonePreset.trim() as RoomTonePresetSlug
      )
    ) {
      return NextResponse.json(
        { error: 'Unsupported room_tone_preset.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      );
    }
    roomTonePreset = rawRoomTonePreset.trim() as RoomTonePresetSlug;
  }

  // Validate optional room_tone_url via isSafeExternalHttpUrl()
  const rawRoomToneUrl = body.room_tone_url ?? body.roomToneUrl;
  let roomToneUrl: string | null = null;
  if (rawRoomToneUrl !== undefined && rawRoomToneUrl !== null) {
    if (typeof rawRoomToneUrl !== 'string') {
      return NextResponse.json(
        { error: 'room_tone_url must be a string or null.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      );
    }
    const trimmedUrl = rawRoomToneUrl.trim();
    if (trimmedUrl.length > 0) {
      if (!isSafeExternalHttpUrl(trimmedUrl)) {
        return NextResponse.json(
          { error: 'room_tone_url must be a valid HTTP or HTTPS URL.' },
          { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
        );
      }
      roomToneUrl = trimmedUrl.slice(0, 2000);
    }
  }

  const leitmotifNotes = trimText(
    body.leitmotif_notes ?? body.leitmotifNotes,
    2000
  );

  // Validate Phase 20 A3 soundtrack fields
  const rawMusicTrackUrl = body.music_track_url ?? body.musicTrackUrl;
  let musicTrackUrl: string | null = null;
  if (rawMusicTrackUrl !== undefined && rawMusicTrackUrl !== null) {
    if (typeof rawMusicTrackUrl !== 'string') {
      return NextResponse.json(
        { error: 'music_track_url must be an HTTPS URL string or null.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      );
    }
    const trimmedMusicUrl = rawMusicTrackUrl.trim();
    if (trimmedMusicUrl.length > 0) {
      if (!isValidPublicHttpsMusicUrl(trimmedMusicUrl)) {
        return NextResponse.json(
          { error: 'music_track_url must be a valid public HTTPS URL.' },
          { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
        );
      }
      musicTrackUrl = trimmedMusicUrl.slice(0, 2000);
    }
  }

  const musicTitle = optionalText(body.music_title ?? body.musicTitle, 160);
  const rawMusicVol = body.music_volume_db ?? body.musicVolumeDb;
  const musicVolumeDb = clampNumber(
    rawMusicVol !== undefined && rawMusicVol !== null ? rawMusicVol : -14,
    -28,
    -6,
    -14,
    1
  );
  const rawMusicAutoDuck = body.music_auto_duck ?? body.musicAutoDuck;
  const musicAutoDuck =
    typeof rawMusicAutoDuck === 'boolean' ? rawMusicAutoDuck : true;
  const rawMusicInteractionId = body.music_interaction_id ?? body.musicInteractionId;
  const musicInteractionId =
    typeof rawMusicInteractionId === 'string' && rawMusicInteractionId.trim()
      ? validateGeminiInteractionId(rawMusicInteractionId)
      : null;

  // Sanitize shot_edit_decisions
  const rawDecisions = body.shot_edit_decisions ?? body.shotEditDecisions;
  if (
    rawDecisions !== undefined &&
    rawDecisions !== null &&
    !isRecord(rawDecisions)
  ) {
    return NextResponse.json(
      { error: 'shot_edit_decisions must be an object keyed by shot id.' },
      { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }
  const shotEditDecisions = sanitizeShotEditDecisions(rawDecisions);

  // Validate Phase 23 sequence topology & graphic soundstage controls
  const rawTopologyMode = body.sequence_topology_mode ?? body.sequenceTopologyMode;
  let sequenceTopologyMode: SequenceTopologyMode = 'atomic_shots';
  if (rawTopologyMode !== undefined && rawTopologyMode !== null) {
    if (
      typeof rawTopologyMode !== 'string' ||
      !VALID_SEQUENCE_TOPOLOGY_MODES.has(rawTopologyMode.trim() as SequenceTopologyMode)
    ) {
      return NextResponse.json(
        { error: 'Unsupported sequence_topology_mode.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      );
    }
    sequenceTopologyMode = rawTopologyMode.trim() as SequenceTopologyMode;
  }

  const silenceWindowsJson = sanitizeSilenceWindows(
    body.silence_windows_json ?? body.silenceWindowsJson ?? body.silenceWindows
  );
  const impactFlashMarkersJson = sanitizeImpactFlashes(
    body.impact_flash_markers_json ??
      body.impactFlashMarkersJson ??
      body.impactFlashes
  );
  const spotFoleyCuesJson = sanitizeSpotFoleyCues(
    body.spot_foley_cues_json ?? body.spotFoleyCuesJson ?? body.spotFoleyCues
  );

  const rawAudioPolicy = body.audio_policy ?? body.audioPolicy;
  let audioPolicy: FinishingAudioPolicy = 'preserve_native';
  if (rawAudioPolicy !== undefined && rawAudioPolicy !== null) {
    if (
      typeof rawAudioPolicy !== 'string' ||
      !VALID_AUDIO_POLICIES.has(rawAudioPolicy.trim() as FinishingAudioPolicy)
    ) {
      return NextResponse.json(
        { error: 'Unsupported audio_policy.' },
        { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
      );
    }
    audioPolicy = rawAudioPolicy.trim() as FinishingAudioPolicy;
  }

  const rawStaticPaper =
    body.static_paper_texture_enabled ??
    body.staticPaperTextureEnabled ??
    body.staticPaperTexture;
  const staticPaperTextureEnabled = Boolean(rawStaticPaper);

  const now = new Date().toISOString();
  const syntheticProfile: ForgeFinishingProfile = {
    id:
      typeof body.id === 'string' && UUID_RE.test(body.id.trim())
        ? body.id.trim()
        : `local-finishing-${episodePlanId}`,
    series_id: seriesId,
    episode_plan_id: episodePlanId,
    fps,
    look_preset_slug: lookPresetSlug,
    lut_parameters: lutParameters,
    room_tone_preset: roomTonePreset,
    room_tone_url: roomToneUrl,
    leitmotif_notes: leitmotifNotes,
    music_track_url: musicTrackUrl,
    music_title: musicTitle,
    music_volume_db: musicVolumeDb,
    music_auto_duck: musicAutoDuck,
    music_interaction_id: musicInteractionId,
    sequence_topology_mode: sequenceTopologyMode,
    silence_windows_json: silenceWindowsJson,
    impact_flash_markers_json: impactFlashMarkersJson,
    spot_foley_cues_json: spotFoleyCuesJson,
    audio_policy: audioPolicy,
    static_paper_texture_enabled: staticPaperTextureEnabled,
    shot_edit_decisions: shotEditDecisions,
    created_at: now,
    updated_at: now,
  };

  if (!UUID_RE.test(episodePlanId)) {
    const { error: probeError } = await auth.db
      .from('forge_finishing_profiles')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0008Required: true,
        profile: syntheticProfile,
      });
    }

    return NextResponse.json(
      { error: 'A valid episodePlanId UUID is required.' },
      { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  const baseUpsertRow = {
    series_id: seriesId,
    episode_plan_id: episodePlanId,
    fps,
    look_preset_slug: lookPresetSlug,
    lut_parameters: lutParameters,
    room_tone_preset: roomTonePreset,
    room_tone_url: roomToneUrl,
    leitmotif_notes: leitmotifNotes,
    shot_edit_decisions: shotEditDecisions,
    updated_at: now,
  };

  const with0018Row = {
    ...baseUpsertRow,
    music_track_url: musicTrackUrl,
    music_title: musicTitle,
    music_volume_db: musicVolumeDb,
    music_auto_duck: musicAutoDuck,
    music_interaction_id: musicInteractionId,
  };

  const with0021Row = {
    ...with0018Row,
    sequence_topology_mode: sequenceTopologyMode,
    silence_windows_json: silenceWindowsJson,
    impact_flash_markers_json: impactFlashMarkersJson,
    spot_foley_cues_json: spotFoleyCuesJson,
    audio_policy: audioPolicy,
    static_paper_texture_enabled: staticPaperTextureEnabled,
  };

  let migration0021Required = false;
  let migration0018Required = false;
  let migration0023TopologyDowngraded = false;
  let { data: upsertedRow, error: upsertError } = await auth.db
    .from('forge_finishing_profiles')
    .upsert(with0021Row, {
      onConflict: 'series_id,episode_plan_id',
    })
    .select('*')
    .single();

  if (
    upsertError &&
    upsertError.code === '23514' &&
    sequenceTopologyMode === 'magi2_omni_edl' &&
    /sequence_topology_mode/i.test(`${upsertError.message ?? ''} ${upsertError.details ?? ''}`)
  ) {
    migration0023TopologyDowngraded = true;
    const pre0023TopoRes = await auth.db
      .from('forge_finishing_profiles')
      .upsert(
        { ...with0021Row, sequence_topology_mode: 'single_pass_edl' },
        { onConflict: 'series_id,episode_plan_id' }
      )
      .select('*')
      .single();
    upsertedRow = pre0023TopoRes.data;
    upsertError = pre0023TopoRes.error;
  }

  if (upsertError && isMissingColumnError(upsertError)) {
    migration0021Required = true;
    const pre0021Res = await auth.db
      .from('forge_finishing_profiles')
      .upsert(with0018Row, {
        onConflict: 'series_id,episode_plan_id',
      })
      .select('*')
      .single();
    upsertedRow = pre0021Res.data;
    upsertError = pre0021Res.error;
  }

  if (upsertError && isMissingColumnError(upsertError)) {
    migration0018Required = true;
    const retryRes = await auth.db
      .from('forge_finishing_profiles')
      .upsert(baseUpsertRow, {
        onConflict: 'series_id,episode_plan_id',
      })
      .select('*')
      .single();
    upsertedRow = retryRes.data;
    upsertError = retryRes.error;
  }

  if (upsertError) {
    if (isMissingSchemaError(upsertError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0008Required: true,
        migration0018Required,
        migration0021Required,
        profile: syntheticProfile,
      });
    }

    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          upsertError,
          'Unable to save Forge finishing profile.'
        ),
      },
      { status: 400, headers: FORGE_PRIVATE_NO_STORE_HEADERS }
    );
  }

  try {
    revalidateCatalogTags([CACHE_TAGS.SERIES]);
    if (auth.series.slug) {
      revalidatePath(`/series/${auth.series.slug}`);
      revalidatePath(`/series/${auth.series.slug}/certificate`);
    }
  } catch (err) {
    console.warn('[api/forge/finishing PUT] cache revalidation warning:', err);
  }

  const normalizedPersisted =
    normalizeFinishingProfileRow(upsertedRow, seriesId, episodePlanId) ??
    syntheticProfile;
  const overlaid = overlayPhase23FinishingFields(normalizedPersisted, upsertedRow);
  const persistedProfile: ForgeFinishingProfile = {
    ...overlaid,
    ...(migration0018Required
      ? {
          music_track_url: musicTrackUrl,
          music_title: musicTitle,
          music_volume_db: musicVolumeDb,
          music_auto_duck: musicAutoDuck,
          music_interaction_id: musicInteractionId,
        }
      : {}),
    ...(migration0021Required || migration0023TopologyDowngraded
      ? {
          sequence_topology_mode: sequenceTopologyMode,
          ...(migration0021Required
            ? {
                silence_windows_json: silenceWindowsJson,
                impact_flash_markers_json: impactFlashMarkersJson,
                spot_foley_cues_json: spotFoleyCuesJson,
                audio_policy: audioPolicy,
                static_paper_texture_enabled: staticPaperTextureEnabled,
              }
            : {}),
        }
      : {}),
  };

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0008Required: false,
    migration0018Required,
    migration0021Required,
    profile: persistedProfile,
  });
}
