import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  sanitizeShotEditDecisions,
} from '@/lib/forge/bible-compiler';
import {
  isValidByokProviderSlug,
  isValidSeedanceEndpointId,
  sanitizeByokProviderConfig,
} from '@/lib/forge/bifrost-engines';
import {
  dispatchHiggsfieldMagi2Render,
  dispatchKlingMultiPromptRender,
  dispatchSeedanceSequenceRender,
  type KlingElementRefInput,
} from '@/lib/forge/bifrost-server-adapters';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import {
  getProviderLookupAliases,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import {
  BEAT_ROLE_VFX_MAP,
  compileFilmstripToSequencePacket,
} from '@/lib/forge/odin-sequence-compiler';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  resolveAspectRatio,
  trimText,
  UUID_RE,
  verifyEpisodePlanBelongsToSeries,
} from '@/lib/forge/ownership';
import { calculateSequenceSparkCost } from '@/lib/forge/spark-credit-pricing';
import {
  releaseSparkHoldRpc,
  reserveSparkCreditsRpc,
  resolveManagedEngineKey,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeBeatRole,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ByokProviderConfig,
  ByokProviderSlug,
  ForgeShotTake,
  OdinPlatformSlug,
  SeedanceRegion,
  SeedanceRenderOptions,
  SeedanceResolution,
  SeedanceVariant,
  SequenceBeatTimecode,
  SequenceTopologyMode,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  ImpactFlashMarker,
  ShotEditDecision,
  SilenceGateWindow,
} from '@/lib/types/phase8-finishing-nle.types';
import type { BifrostBillingMode } from '@/lib/types/spark-credits.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX = 12;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_RATE_MAP_KEYS = 500;

const VALID_TOPOLOGY_MODES = new Set<SequenceTopologyMode>([
  'atomic_shots',
  'single_pass_edl',
  'kling_multi_prompt',
  'auto_chain_macro',
  'magi2_omni_edl',
]);

const APPRENTICE_BYOK_BLOCK_MESSAGE =
  'Direct BYOK sequence rendering unlocks at Maker Level 2 (Artisan). Use Spark Credits or Auto-Chain planning.';

const userSequenceTimestamps = new Map<string, number[]>();
const activeMagi2Users = new Map<string, number>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (userSequenceTimestamps.size > MAX_RATE_MAP_KEYS) {
    for (const [key, entries] of userSequenceTimestamps.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        userSequenceTimestamps.delete(key);
      } else {
        userSequenceTimestamps.set(key, fresh);
      }
    }
  }

  const existing = (userSequenceTimestamps.get(userId) ?? []).filter(
    (ts) => ts > windowStart
  );
  if (existing.length >= RATE_LIMIT_MAX) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    userSequenceTimestamps.set(userId, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  userSequenceTimestamps.set(userId, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function isSafePublicHttpsRef(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  if (!isSafeExternalHttpUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      isBlockedHostnameOrIp(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab][0-9a-f]?:/i.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch (err) {
    console.warn('[api/forge/render/sequence] rejected unsafe ref URL:', err);
    return null;
  }
}

function collectSafeStylizedSheets(
  worldAssets: ReadonlyArray<ForgeWorldAsset>
): { sheetUrls: string[]; elementRefs: KlingElementRefInput[] } {
  const sheetUrls: string[] = [];
  const seenUrls = new Set<string>();
  const elementRefs: KlingElementRefInput[] = [];

  for (const asset of worldAssets) {
    if (asset.asset_type !== 'character') continue;
    if (asset.reference_binding_mode === 'text_only') continue;

    // Strictly prefer stylized turnaround sheets; never bind raw_source_photo_url.
    const candidates = [
      asset.stylized_turnaround_url ?? '',
      ...(asset.element_sheet_urls ?? []),
      asset.reference_sheet_json?.frontImageUrl ?? '',
      asset.reference_sheet_json?.threeQuarterImageUrl ?? '',
      asset.reference_image_url ?? '',
    ];

    const assetSafeUrls: string[] = [];
    for (const raw of candidates) {
      if (raw && asset.raw_source_photo_url && raw.trim() === asset.raw_source_photo_url.trim()) {
        continue;
      }
      const safe = isSafePublicHttpsRef(raw);
      if (safe && !assetSafeUrls.includes(safe)) {
        assetSafeUrls.push(safe);
      }
      if (safe && !seenUrls.has(safe) && sheetUrls.length < 6) {
        seenUrls.add(safe);
        sheetUrls.push(safe);
      }
    }

    if (assetSafeUrls.length > 0 && elementRefs.length < 4) {
      elementRefs.push({
        tag: `@Element${elementRefs.length + 1}`,
        name: asset.name,
        frontalImageUrl: assetSafeUrls[0],
        referenceImageUrls: assetSafeUrls.slice(1, 4),
        voiceId: asset.reference_sheet_json?.elementVoiceId ?? null,
      });
    }
  }

  return { sheetUrls, elementRefs };
}

function buildFinishingDerivedMarkers(
  shots: ReadonlyArray<ForgeShotCard>,
  beatTimecodes: ReadonlyArray<SequenceBeatTimecode>
): {
  editDecisions: Record<string, ShotEditDecision>;
  silenceWindows: SilenceGateWindow[];
  impactFlashMarkers: ImpactFlashMarker[];
} {
  const tcById = new Map(beatTimecodes.map((tc) => [tc.shotId, tc]));
  const editDecisions: Record<string, ShotEditDecision> = {};
  const silenceWindows: SilenceGateWindow[] = [];
  const impactFlashMarkers: ImpactFlashMarker[] = [];

  for (const shot of shots) {
    const role: ForgeBeatRole = shot.beat_role ?? 'standard';
    editDecisions[shot.id] = {
      shotCardId: shot.id,
      trimInSeconds: 0,
      trimOutSeconds: 0,
      jlAudioOffsetSeconds: 0,
      transition: role === 'transition_wipe' ? 'match_cut' : 'hard_cut',
      canvasAnnotations: [],
    };
    const tc = tcById.get(shot.id);
    if (!tc) continue;
    if (role === 'comic_hold' || role === 'quiet_breath') {
      silenceWindows.push({
        id: `seq-silence-${shot.shot_number}`,
        startSec: tc.startSec,
        endSec: tc.endSec,
        fadeMs: 15,
        label: `${BEAT_ROLE_VFX_MAP[role].label} (Beat ${shot.shot_number})`,
      });
    }
    if (role === 'impact_apex') {
      impactFlashMarkers.push({
        id: `seq-flash-${shot.shot_number}`,
        atSec: tc.startSec,
        durationFrames: 2,
        contrastMode: 'bw_high_contrast',
        label: `Impact Apex (Beat ${shot.shot_number})`,
      });
    }
  }

  return { editDecisions, silenceWindows, impactFlashMarkers };
}

function parseSeedanceOptions(
  raw: unknown,
  topLevelResolution: string
): Partial<SeedanceRenderOptions> {
  const options: Partial<SeedanceRenderOptions> = {};
  if (
    topLevelResolution === '480p' ||
    topLevelResolution === '720p' ||
    topLevelResolution === '1080p'
  ) {
    options.resolution = topLevelResolution;
  }
  if (!isRecord(raw)) return options;
  if (raw.variant === 'seedance_pro' || raw.variant === 'seedance_lite') {
    options.variant = raw.variant as SeedanceVariant;
  }
  if (
    raw.resolution === '480p' ||
    raw.resolution === '720p' ||
    raw.resolution === '1080p'
  ) {
    options.resolution = raw.resolution as SeedanceResolution;
  }
  if (typeof raw.cameraFixed === 'boolean') {
    options.cameraFixed = raw.cameraFixed;
  }
  if (raw.region === 'ap-southeast' || raw.region === 'cn-beijing') {
    options.region = raw.region as SeedanceRegion;
  }
  if (typeof raw.endpointId === 'string' && isValidSeedanceEndpointId(raw.endpointId.trim())) {
    options.endpointId = raw.endpointId.trim();
  }
  return options;
}

async function resolveByokForProvider(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
  candidates: ReadonlyArray<'seedance' | 'kling' | 'fal_ai' | 'higgsfield'>;
}): Promise<{
  provider: 'seedance' | 'kling' | 'fal_ai' | 'higgsfield';
  apiKey: string;
  providerConfig: ByokProviderConfig;
} | null> {
  const headerKey =
    params.request.headers.get('x-byok-key')?.trim() ||
    params.request.headers.get('x-ff-byok-key')?.trim() ||
    '';
  const rawHeaderProvider =
    params.request.headers.get('x-byok-provider')?.trim() ||
    params.request.headers.get('x-ff-byok-provider')?.trim() ||
    '';
  const normHeader = rawHeaderProvider
    ? normalizeGeminiByokProviderAlias(rawHeaderProvider)
    : '';

  if (headerKey.length >= 6) {
    for (const candidate of params.candidates) {
      if (!normHeader || normHeader === candidate) {
        return { provider: candidate, apiKey: headerKey, providerConfig: {} };
      }
    }
  }

  if (!isCloudEncryptionConfigured()) {
    return null;
  }

  const lookupAliases = params.candidates.flatMap((c) => [...getProviderLookupAliases(c)]);
  const { data, error } = await params.supabase
    .from('maker_provider_connections')
    .select('provider, encrypted_key_ciphertext, provider_config, storage_mode, is_active, updated_at')
    .eq('user_id', params.userId)
    .in('provider', lookupAliases)
    .eq('storage_mode', 'encrypted_cloud')
    .eq('is_active', true)
    .order('updated_at', { ascending: false });

  if (error) {
    if (!isMissingSchemaError(error) && !isMissingColumnError(error)) {
      console.warn('[api/forge/render/sequence] cloud key lookup warning:', error.message);
    }
    return null;
  }

  const byProvider = new Map<ByokProviderSlug, { apiKey: string; config: ByokProviderConfig }>();
  if (Array.isArray(data)) {
    for (const row of data) {
      if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') continue;
      const slug = normalizeGeminiByokProviderAlias(trimText(row.provider, 40));
      if (!isValidByokProviderSlug(slug) || byProvider.has(slug)) continue;
      try {
        byProvider.set(slug, {
          apiKey: decryptByokKey(row.encrypted_key_ciphertext),
          config: sanitizeByokProviderConfig(row.provider_config),
        });
      } catch (err) {
        console.warn(
          '[api/forge/render/sequence] decrypt warning:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  for (const candidate of params.candidates) {
    const entry = byProvider.get(candidate);
    if (entry) {
      return { provider: candidate, apiKey: entry.apiKey, providerConfig: entry.config };
    }
  }
  return null;
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many sequence render requests. Please wait a few minutes.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const episodePlanId = trimText(body.episodePlanId ?? body.episode_plan_id, 64);
  if (!UUID_RE.test(episodePlanId)) {
    return NextResponse.json(
      { ok: false, error: 'A valid episodePlanId UUID is required.' },
      { status: 400 }
    );
  }

  const belongs = await verifyEpisodePlanBelongsToSeries(
    auth.db,
    episodePlanId,
    seriesId
  );
  if (!belongs) {
    return NextResponse.json(
      { ok: false, error: 'Episode plan does not belong to this series.' },
      { status: 403 }
    );
  }

  const rawMode = trimText(body.mode ?? body.topologyMode ?? body.topology_mode, 40);
  if (!VALID_TOPOLOGY_MODES.has(rawMode as SequenceTopologyMode)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'mode must be one of atomic_shots, single_pass_edl, kling_multi_prompt, auto_chain_macro, or magi2_omni_edl.',
      },
      { status: 400 }
    );
  }
  const mode = rawMode as SequenceTopologyMode;

  const rawEngine = trimText(body.engineSlug ?? body.engine_slug, 40).toLowerCase();
  const engineSlug: OdinPlatformSlug =
    mode === 'magi2_omni_edl'
      ? 'higgsfield'
      : mode === 'kling_multi_prompt'
        ? 'kling'
        : mode === 'single_pass_edl'
          ? 'seedance'
          : rawEngine === 'kling' || rawEngine === 'veo' || rawEngine === 'runway' || rawEngine === 'luma' || rawEngine === 'higgsfield' || rawEngine === 'hailuo'
            ? rawEngine
            : 'seedance';

  const [shotsRes, assetsRes, finishingRes] = await Promise.all([
    auth.db
      .from('forge_shot_cards')
      .select('*')
      .eq('series_id', seriesId)
      .eq('episode_plan_id', episodePlanId)
      .order('shot_number', { ascending: true }),
    auth.db
      .from('forge_world_assets')
      .select('*')
      .eq('series_id', seriesId)
      .order('sort_order', { ascending: true }),
    auth.db
      .from('forge_finishing_profiles')
      .select('*')
      .eq('series_id', seriesId)
      .eq('episode_plan_id', episodePlanId)
      .maybeSingle(),
  ]);

  if (shotsRes.error) {
    if (isMissingSchemaError(shotsRes.error)) {
      return NextResponse.json(
        { ok: false, error: 'Shot Cards schema is not installed yet.' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(shotsRes.error, 'Unable to load episode shots.') },
      { status: 400 }
    );
  }

  const shots = (shotsRes.data ?? [])
    .map((row) => normalizeShotCardRow(row, auth.series.primary_aspect_ratio))
    .filter((s): s is ForgeShotCard => s !== null);

  if (shots.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'Add at least one shot card before compiling a sequence.' },
      { status: 400 }
    );
  }

  const worldAssets =
    !assetsRes.error && Array.isArray(assetsRes.data)
      ? assetsRes.data
          .map((row) => normalizeWorldAssetRow(row))
          .filter((a): a is ForgeWorldAsset => a !== null)
      : [];

  const aspectRatio: AspectRatio = resolveAspectRatio(
    body.aspectRatio ?? body.aspect_ratio ?? shots[0]?.aspect_ratio,
    auth.series.primary_aspect_ratio
  );
  const styleSummary = trimText(body.styleSummary ?? body.style_summary, 800);
  const storyLogline = trimText(body.storyLogline ?? body.story_logline, 800);

  const packet = compileFilmstripToSequencePacket({
    topologyMode: mode,
    engineSlug,
    aspectRatio,
    shots,
    worldAssets,
    styleSummary: styleSummary || undefined,
    storyLogline: storyLogline || undefined,
  });

  // Compute & persist Room 4 edit decisions, silence gates, impact flashes & topology mode
  const derived = buildFinishingDerivedMarkers(shots, packet.beatTimecodes);
  const existingProfile =
    !finishingRes.error && finishingRes.data && isRecord(finishingRes.data)
      ? finishingRes.data
      : null;
  const mergedEditDecisions: Record<string, ShotEditDecision> = {
    ...sanitizeShotEditDecisions(existingProfile?.shot_edit_decisions),
    ...derived.editDecisions,
  };
  const now = new Date().toISOString();
  const baseFinishingRow = {
    series_id: seriesId,
    episode_plan_id: episodePlanId,
    fps:
      existingProfile && (existingProfile.fps === 24 || existingProfile.fps === 25 || existingProfile.fps === 30)
        ? existingProfile.fps
        : 24,
    look_preset_slug:
      existingProfile && typeof existingProfile.look_preset_slug === 'string'
        ? existingProfile.look_preset_slug
        : 'kodak_2383_print',
    lut_parameters:
      existingProfile && isRecord(existingProfile.lut_parameters)
        ? existingProfile.lut_parameters
        : { contrast: 1, warmth: 0, saturation: 1, halation: 0.15, grain: 0.1 },
    room_tone_preset:
      existingProfile && typeof existingProfile.room_tone_preset === 'string'
        ? existingProfile.room_tone_preset
        : 'cinema_room_air',
    room_tone_url:
      existingProfile && typeof existingProfile.room_tone_url === 'string'
        ? existingProfile.room_tone_url
        : null,
    leitmotif_notes:
      existingProfile && typeof existingProfile.leitmotif_notes === 'string'
        ? existingProfile.leitmotif_notes
        : '',
    shot_edit_decisions: mergedEditDecisions,
    updated_at: now,
  };

  let finishingPersisted = false;
  let migration0021Required = false;

  const { error: finFullErr } = await auth.db
    .from('forge_finishing_profiles')
    .upsert(
      {
        ...baseFinishingRow,
        sequence_topology_mode: mode,
        silence_windows_json: derived.silenceWindows,
        impact_flash_markers_json: derived.impactFlashMarkers,
      },
      { onConflict: 'series_id,episode_plan_id' }
    );

  if (!finFullErr) {
    finishingPersisted = true;
  } else if (isMissingColumnError(finFullErr) || finFullErr.code === '23514') {
    migration0021Required = isMissingColumnError(finFullErr);
    const { error: finFallbackErr } = await auth.db
      .from('forge_finishing_profiles')
      .upsert(baseFinishingRow, { onConflict: 'series_id,episode_plan_id' });
    finishingPersisted = !finFallbackErr;
  } else if (!isMissingSchemaError(finFullErr)) {
    console.warn('[api/forge/render/sequence] finishing profile upsert warning:', finFullErr.message);
  }

  // Stateless planning modes — return immediately with zero upstream polls
  if (mode === 'auto_chain_macro' || mode === 'atomic_shots') {
    return NextResponse.json({
      ok: true,
      mode,
      engineSlug,
      aspectRatio: packet.aspectRatio,
      wireAspectRatio: packet.wireAspectRatio,
      totalDurationSeconds: packet.totalDurationSeconds,
      beatTimecodes: packet.beatTimecodes,
      compiledPrompt: packet.compiledPrompt,
      klingMultiPrompt: packet.klingMultiPrompt,
      elementRefs: packet.elementRefs,
      macroWavePlan: packet.macroWavePlan,
      silenceWindows: derived.silenceWindows,
      impactFlashMarkers: derived.impactFlashMarkers,
      lintIssues: packet.lintIssues,
      estimatedSparkCredits: packet.estimatedSparkCredits,
      finishingPersisted,
      migration0021Required,
    });
  }

  // Enforce hard duration ceilings for single-pass sequence renders
  const overflowIssue = packet.lintIssues.find((i) => i.code === 'SEQUENCE_DURATION_OVERFLOW');
  if (overflowIssue) {
    return NextResponse.json(
      {
        ok: false,
        code: 'sequence_duration_overflow',
        error: overflowIssue.title,
        lintIssues: packet.lintIssues,
      },
      { status: 422 }
    );
  }

  const rawBillingMode = trimText(body.billingMode ?? body.billing_mode, 32).toLowerCase();
  if (rawBillingMode && rawBillingMode !== 'byok' && rawBillingMode !== 'spark_credits') {
    return NextResponse.json(
      { ok: false, error: 'billingMode must be "byok" or "spark_credits".' },
      { status: 400 }
    );
  }

  const byokCandidates: ReadonlyArray<'seedance' | 'kling' | 'fal_ai' | 'higgsfield'> =
    mode === 'magi2_omni_edl'
      ? ['higgsfield']
      : mode === 'single_pass_edl'
        ? ['seedance', 'fal_ai']
        : ['fal_ai', 'kling'];

  // Per-user maxConcurrentJobs: 1 guard for MAGI-2 Omni EDL renders
  if (mode === 'magi2_omni_edl') {
    const nowTs = Date.now();
    const lastStarted = activeMagi2Users.get(authPrecheck.user.id) ?? 0;
    if (lastStarted > nowTs - 120_000) {
      return NextResponse.json(
        {
          ok: false,
          code: 'magi2_concurrency_limit',
          error: 'Only 1 MAGI-2 Omni EDL sequence render can run per director at a time. Wait for your active MAGI-2 render to finish.',
        },
        { status: 429, headers: { 'Retry-After': '15' } }
      );
    }
    const { data: activeRows, error: activeErr } = await auth.db
      .from('forge_shot_takes')
      .select('id')
      .eq('series_id', seriesId)
      .eq('platform_slug', 'higgsfield')
      .in('status', ['queued', 'rendering'])
      .limit(4);
    if (!activeErr && Array.isArray(activeRows) && activeRows.length >= 1) {
      return NextResponse.json(
        {
          ok: false,
          code: 'magi2_concurrency_limit',
          error: 'An active Higgsfield MAGI-2 render is already running for this series (max 1 concurrent job).',
        },
        { status: 429, headers: { 'Retry-After': '15' } }
      );
    }
  }

  let byokCred: Awaited<ReturnType<typeof resolveByokForProvider>> = null;
  if (rawBillingMode !== 'spark_credits') {
    byokCred = await resolveByokForProvider({
      request,
      supabase: auth.supabase,
      userId: auth.user.id,
      candidates: byokCandidates,
    });
  }

  let usedBillingMode: BifrostBillingMode;
  if (rawBillingMode === 'spark_credits') {
    usedBillingMode = 'spark_credits';
  } else if (rawBillingMode === 'byok') {
    if (!auth.capabilities.canUseAdvancedForge) {
      return NextResponse.json({ ok: false, error: APPRENTICE_BYOK_BLOCK_MESSAGE }, { status: 403 });
    }
    if (!byokCred) {
      return NextResponse.json(
        {
          ok: false,
          error:
            mode === 'magi2_omni_edl'
              ? 'Connect a personal Higgsfield key in Bifrost to run MAGI-2 Omni EDL renders.'
              : mode === 'single_pass_edl'
                ? 'Connect a personal Seedance or fal.ai key in Bifrost for $0 Spark sequence renders.'
                : 'Connect a personal Kling or fal.ai key in Bifrost for $0 Spark multi-prompt renders.',
        },
        { status: 400 }
      );
    }
    usedBillingMode = 'byok';
  } else {
    usedBillingMode = byokCred && auth.capabilities.canUseAdvancedForge ? 'byok' : 'spark_credits';
  }

  const hasNativeAudio = shots.some(
    (s) => s.dialogue_line.trim().length > 0 && (s.dialogue_audio_mode ?? 'native_video') === 'native_video'
  );
  const pricing = calculateSequenceSparkCost({
    mode,
    engineSlug,
    totalDurationSeconds: packet.totalDurationSeconds,
    shotDurations: packet.beatTimecodes.map((tc) => tc.durationSec),
    hasNativeAudio,
  });

  // Resolve active dispatch provider & API key
  let dispatchProvider: 'seedance' | 'kling' | 'fal_ai' | 'higgsfield';
  let dispatchApiKey: string;
  let dispatchConfig: ByokProviderConfig = {};

  if (usedBillingMode === 'byok' && byokCred) {
    dispatchProvider = byokCred.provider;
    dispatchApiKey = byokCred.apiKey;
    dispatchConfig = byokCred.providerConfig;
  } else if (mode === 'magi2_omni_edl') {
    const managedHfKey = (process.env.BIFROST_MANAGED_HIGGSFIELD_KEY ?? '').trim();
    if (managedHfKey.length < 6) {
      return NextResponse.json(
        {
          ok: false,
          code: 'managed_engine_unavailable',
          error: 'Managed Higgsfield MAGI-2 rendering is not enabled yet. Connect a personal Higgsfield key in Bifrost.',
        },
        { status: 503 }
      );
    }
    dispatchProvider = 'higgsfield';
    dispatchApiKey = managedHfKey;
  } else if (mode === 'single_pass_edl') {
    const managedSeedance = resolveManagedEngineKey('seedance');
    if (
      !managedSeedance.configured ||
      !managedSeedance.apiKey ||
      (managedSeedance.byokProvider !== 'seedance' && managedSeedance.byokProvider !== 'fal_ai')
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: 'managed_engine_unavailable',
          error: 'Managed Seedance sequence rendering is not enabled yet. Connect your personal key in Bifrost.',
        },
        { status: 503 }
      );
    }
    dispatchProvider = managedSeedance.byokProvider;
    dispatchApiKey = managedSeedance.apiKey;
    dispatchConfig = managedSeedance.providerConfig;
  } else {
    const managedFalKey = process.env.BIFROST_MANAGED_FAL_KEY?.trim() ?? '';
    if (managedFalKey.length < 6) {
      return NextResponse.json(
        {
          ok: false,
          code: 'managed_engine_unavailable',
          error: 'Managed Kling Multi-Prompt rendering is not enabled yet. Connect a personal fal.ai or Kling key in Bifrost.',
        },
        { status: 503 }
      );
    }
    dispatchProvider = 'fal_ai';
    dispatchApiKey = managedFalKey;
  }

  const admin = createAdminClient();
  let activeHoldId: string | null = null;
  let creditsHeld = 0;

  if (usedBillingMode === 'spark_credits') {
    const reserve = await reserveSparkCreditsRpc(
      {
        userId: auth.user.id,
        seriesId,
        shotCardId: shots[0]?.id && UUID_RE.test(shots[0].id) ? shots[0].id : null,
        idempotencyKey: `sequence:${mode}:${auth.user.id}:${seriesId}:${episodePlanId}:${randomUUID()}`,
        engineSlug: 'seedance',
        modelVariant: mode,
        resolution: trimText(body.resolution, 16) || '720p',
        // Clamp durationSeconds RPC arg to <= 30 for pre-0021 CHECK safety while holding exact credits!
        durationSeconds: Math.min(30, Math.max(1, Math.round(pricing.billableSeconds))),
        credits: pricing.credits,
        wholesaleUsd: pricing.estimatedWholesaleUsd,
        maxConcurrent: 3,
        ttlMinutes: 30,
      },
      admin
    );

    if (!reserve.ok) {
      if (reserve.schemaMissing || reserve.errorCode === 'admin_client_unavailable') {
        return NextResponse.json(
          {
            ok: false,
            code: 'spark_schema_pending',
            error: 'Spark Credits tables are not active yet. Connect your personal API key in Bifrost.',
          },
          { status: 503 }
        );
      }
      if (reserve.errorCode === 'insufficient_credits') {
        return NextResponse.json(
          {
            ok: false,
            code: 'insufficient_spark_credits',
            error: `Sequence render requires ${pricing.credits} Spark Credits.`,
            requiredCredits: pricing.credits,
            availableCredits: reserve.availableCredits,
          },
          { status: 402 }
        );
      }
      return NextResponse.json(
        { ok: false, error: 'Unable to reserve Spark Credits for sequence render.' },
        { status: reserve.errorCode === 'max_concurrent_holds' ? 429 : 500 }
      );
    }

    activeHoldId = reserve.holdId;
    creditsHeld = pricing.credits;
  }

  const { sheetUrls, elementRefs } = collectSafeStylizedSheets(worldAssets);
  const seedanceOptions = parseSeedanceOptions(
    body.seedanceOptions ?? body.seedance_options,
    trimText(body.resolution, 16).toLowerCase()
  );
  const firstFrameUrl = isSafePublicHttpsRef(shots[0]?.first_frame_url);
  const lastFrameUrl = isSafePublicHttpsRef(shots[shots.length - 1]?.last_frame_url);
  const coveredShotIds = shots.map((s) => s.id).filter((id) => UUID_RE.test(id));
  const negativePrompt = Array.from(
    new Set(
      shots
        .flatMap((s) => s.negative_prompt.split(','))
        .map((c) => c.trim())
        .filter(Boolean)
    )
  )
    .slice(0, 20)
    .join(', ');

  const dispatchResult =
    mode === 'magi2_omni_edl'
      ? await dispatchHiggsfieldMagi2Render({
          apiKey: dispatchApiKey,
          compiledPrompt: packet.compiledPrompt,
          aspectRatio,
          durationSeconds: Math.max(4, Math.min(30, packet.totalDurationSeconds)),
          idempotencyKey: `magi2:${auth.user.id}:${seriesId}:${episodePlanId}:${randomUUID()}`,
          dialectPayload: {
            sequenceTopologyMode: mode,
            coveredShotIds: coveredShotIds.join(','),
            billingMode: usedBillingMode,
          },
        })
      : mode === 'single_pass_edl'
        ? await dispatchSeedanceSequenceRender({
            byokProvider: dispatchProvider === 'seedance' ? 'seedance' : 'fal_ai',
            apiKey: dispatchApiKey,
            compiledPrompt: packet.compiledPrompt,
            aspectRatio,
            durationSeconds: Math.max(15, Math.min(30, packet.totalDurationSeconds)),
            seedanceOptions,
            providerConfig: dispatchConfig,
            firstFrameUrl,
            stylizedSheetUrls: sheetUrls,
            dialectPayload: {
              sequenceTopologyMode: mode,
              coveredShotIds: coveredShotIds.join(','),
              billingMode: usedBillingMode,
            },
          })
        : await dispatchKlingMultiPromptRender({
            byokProvider: dispatchProvider === 'kling' ? 'kling' : 'fal_ai',
            apiKey: dispatchApiKey,
            compiledPrompt: packet.compiledPrompt,
            negativePrompt,
            aspectRatio,
            durationSeconds: Math.max(15, Math.min(45, packet.totalDurationSeconds)),
            multiPrompt: packet.klingMultiPrompt,
            elements: elementRefs,
            firstFrameUrl,
            lastFrameUrl,
            dialectPayload: {
              sequenceTopologyMode: mode,
              coveredShotIds: coveredShotIds.join(','),
              billingMode: usedBillingMode,
            },
          });

  if (dispatchResult.ok && mode === 'magi2_omni_edl') {
    activeMagi2Users.set(auth.user.id, Date.now());
  }

  if (!dispatchResult.ok) {
    if (activeHoldId) {
      await releaseSparkHoldRpc(activeHoldId, 'sequence_dispatch_failed', admin);
    }
    return NextResponse.json(
      {
        ok: false,
        error: dispatchResult.error,
        normalizedError: dispatchResult.normalizedError,
        ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
      },
      { status: dispatchResult.httpStatus }
    );
  }

  // Insert Shot 01 master take row with 42703-safe retry fallback
  const shot01Id = shots[0]?.id && UUID_RE.test(shots[0].id) ? shots[0].id : null;
  let nextTakeNumber = 1;
  if (shot01Id) {
    const { data: latestTakes } = await auth.db
      .from('forge_shot_takes')
      .select('take_number')
      .eq('series_id', seriesId)
      .eq('shot_card_id', shot01Id)
      .order('take_number', { ascending: false })
      .limit(1);
    if (Array.isArray(latestTakes) && latestTakes.length > 0 && isRecord(latestTakes[0])) {
      nextTakeNumber = Math.min(50, Math.max(1, Number(latestTakes[0].take_number ?? 0) + 1));
    }
  }

  const baseTakeRow = {
    shot_card_id: shot01Id,
    series_id: seriesId,
    episode_plan_id: episodePlanId,
    take_number: nextTakeNumber,
    platform_slug: engineSlug,
    execution_mode: 'byok_api' as const,
    compiled_prompt: packet.compiledPrompt.slice(0, 8000),
    dialect_payload: dispatchResult.effectiveDialectPayload,
    provider_job_id: dispatchResult.providerJobId,
    provider_status_url: dispatchResult.providerStatusUrl,
    status: 'queued' as const,
    duration_seconds: dispatchResult.effectiveDurationSeconds,
    estimated_cost_usd: dispatchResult.estimatedCostUsd,
    is_winning_take: false,
    selection_rationale: `Sequence master take (${mode}, ${shots.length} beats, ${packet.totalDurationSeconds}s)`,
    updated_at: now,
  };

  const with0013Row = {
    ...baseTakeRow,
    billing_mode: usedBillingMode,
    spark_credits_charged: creditsHeld,
    spark_hold_id: activeHoldId,
  };

  const with0021Row = {
    ...with0013Row,
    is_sequence_master_take: true,
    covered_shot_ids: coveredShotIds,
    beat_timecodes_json: packet.beatTimecodes,
  };

  const with0023Row = {
    ...with0021Row,
    ...(dispatchResult.providerMeta ? { provider_meta: dispatchResult.providerMeta } : {}),
  };

  let insertedRow: Record<string, unknown> | null = null;
  let insertErr: { code?: string | null; message?: string | null; details?: string | null } | null = null;

  const fullRes = await auth.db
    .from('forge_shot_takes')
    .insert(with0023Row)
    .select('*')
    .single();
  insertedRow = fullRes.data as Record<string, unknown> | null;
  insertErr = fullRes.error;

  if (insertErr && isMissingColumnError(insertErr)) {
    const pre0023Res = await auth.db
      .from('forge_shot_takes')
      .insert(with0021Row)
      .select('*')
      .single();
    insertedRow = pre0023Res.data as Record<string, unknown> | null;
    insertErr = pre0023Res.error;
  }

  if (insertErr && isMissingColumnError(insertErr)) {
    migration0021Required = true;
    const pre0021Res = await auth.db
      .from('forge_shot_takes')
      .insert(with0013Row)
      .select('*')
      .single();
    insertedRow = pre0021Res.data as Record<string, unknown> | null;
    insertErr = pre0021Res.error;
  }

  if (insertErr && isMissingColumnError(insertErr)) {
    const legacyRes = await auth.db
      .from('forge_shot_takes')
      .insert(baseTakeRow)
      .select('*')
      .single();
    insertedRow = legacyRes.data as Record<string, unknown> | null;
    insertErr = legacyRes.error;
  }

  let takeId = `local-seq-${randomUUID()}`;
  let take: ForgeShotTake | null = null;

  if (insertErr) {
    if (!isMissingSchemaError(insertErr)) {
      console.warn('[api/forge/render/sequence] take insert warning:', insertErr.message);
    }
    take = {
      id: takeId,
      ...baseTakeRow,
      preview_video_url: null,
      preview_expires_at: null,
      embed_provider: null,
      embed_external_id: null,
      error_message: null,
      billing_mode: usedBillingMode,
      spark_credits_charged: creditsHeld,
      spark_hold_id: activeHoldId,
      is_sequence_master_take: true,
      covered_shot_ids: coveredShotIds,
      beat_timecodes_json: packet.beatTimecodes,
      created_at: now,
    };
  } else if (insertedRow && typeof insertedRow.id === 'string') {
    takeId = insertedRow.id;
    take = {
      id: takeId,
      ...baseTakeRow,
      preview_video_url: null,
      preview_expires_at: null,
      embed_provider: null,
      embed_external_id: null,
      error_message: null,
      billing_mode: usedBillingMode,
      spark_credits_charged: creditsHeld,
      spark_hold_id: activeHoldId,
      is_sequence_master_take: true,
      covered_shot_ids: coveredShotIds,
      beat_timecodes_json: packet.beatTimecodes,
      created_at:
        typeof insertedRow.created_at === 'string' ? insertedRow.created_at : now,
    };
  }

  return NextResponse.json(
    {
      ok: true,
      mode,
      engineSlug,
      takeId,
      providerJobId: dispatchResult.providerJobId,
      providerStatusUrl: dispatchResult.providerStatusUrl,
      wireAspectRatio: packet.wireAspectRatio,
      totalDurationSeconds: dispatchResult.effectiveDurationSeconds,
      beatTimecodes: packet.beatTimecodes,
      coveredShotIds,
      compiledPrompt: packet.compiledPrompt,
      estimatedSparkCredits: pricing.credits,
      creditsHeld,
      billingMode: usedBillingMode,
      finishingPersisted,
      migration0021Required,
      lintIssues: packet.lintIssues,
      take,
    },
    { status: 202 }
  );
}
