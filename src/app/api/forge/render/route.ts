import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  isValidByokProviderSlug,
  isValidSeedanceEndpointId,
  resolvePreferredByokProviderForPlatform,
  sanitizeByokProviderConfig,
} from '@/lib/forge/bifrost-engines';
import {
  dispatchBifrostRender,
  isRenderCapableByokProvider,
  type CortexNativeExtras,
  type RenderCapableByokProvider,
} from '@/lib/forge/bifrost-server-adapters';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  isValidPosterDataUrl,
  normalizeGeminiByokProviderAlias,
  normalizeGeminiResolution,
  validateGeminiInteractionId,
} from '@/lib/forge/gemini-omni-protocol';
import {
  applyActiveOdinRunesToShot,
  computeOdinRuneSha256,
  detectShotMediumTag,
  shouldAutoDemoteRune,
  type OdinGoldenEvalReport,
  type OdinKnowledgeRune,
  type OdinMediumTag,
  type OdinRunePayloadV1,
  type OdinRuneScope,
  type OdinRuneStatus,
  type OdinRuneType,
} from '@/lib/forge/odin-directory-guardrails';
import { compileOdinCortexNativeExecutionPlan } from '@/lib/forge/odin-cortex-adapters';
import { getMotionBlueprintBySlug } from '@/lib/forge/odin-motion-blueprints';
import {
  normalizeTargetModelToPlatformSlug,
  ODIN_PLATFORM_SPECS,
} from '@/lib/forge/odin-platform-registry';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
  optionalText,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  resolveAspectRatio,
  trimText,
  UUID_RE,
  VALID_DIALOGUE_DELIVERY_MODES,
  VALID_SHOT_TYPES,
  VALID_TEMPO_PACING,
  verifyEpisodePlanBelongsToSeries,
} from '@/lib/forge/ownership';
import {
  calculateShotSparkCost,
  normalizeSparkEngineSlug,
  validateTrialWalletRenderPolicy,
} from '@/lib/forge/spark-credit-pricing';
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
  ForgeDialogueDeliveryMode,
  ForgeShotCard,
  ForgeShotType,
  ForgeTempoPacing,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ByokProviderConfig,
  ByokProviderSlug,
  ForgeShotTake,
  OdinPlatformSlug,
  OdinTakeEditMode,
  OdinTakeStatus,
  SeedanceRegion,
  SeedanceRenderOptions,
  SeedanceResolution,
  SeedanceVariant,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  BifrostBillingMode,
  ShotTakeBillingMode,
} from '@/lib/types/spark-credits.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const APPRENTICE_BYOK_BLOCK_MESSAGE =
  'Direct BYOK cloud rendering unlocks at Maker Level 2 (Artisan). Tier 1 Copy & Launchpad works immediately.';
const MISSING_KEY_MESSAGE =
  'Connect your personal API key in Bifrost / BYOK Vault or use 1-Click Studio Launchpad.';
const UNSUPPORTED_PLATFORM_MESSAGE =
  'Direct BYOK cloud rendering supports Runware, Vertex Veo 3.1 Lite, Seedance, Gemini Omni / Veo, Kling, Luma, Hailuo, Higgsfield, and Runway. Use Copy & Launchpad or Local ComfyUI Bridge for ComfyUI and ElevenLabs.';

const IDEMPOTENCY_WINDOW_MS = 15_000;
const IDEMPOTENCY_PRUNE_THRESHOLD = 500;

interface RecentDispatchEntry {
  createdAt: number;
  persistedToServer: boolean;
  take: ForgeShotTake;
}

const recentDispatches = new Map<string, RecentDispatchEntry>();

function pruneRecentDispatches(now: number): void {
  if (recentDispatches.size <= IDEMPOTENCY_PRUNE_THRESHOLD) return;
  for (const [key, entry] of recentDispatches.entries()) {
    if (now - entry.createdAt >= IDEMPOTENCY_WINDOW_MS) {
      recentDispatches.delete(key);
    }
  }
}

function buildDispatchIdempotencyKey(params: {
  billingMode: BifrostBillingMode;
  userId: string;
  seriesId: string;
  shotCardIdRaw: string | null;
  platformSlug: OdinPlatformSlug;
  compiledPrompt: string;
  effectiveResolution: string;
  effectiveDuration: number;
  callerIdempotencyKey: string;
}): string {
  const promptFingerprint = createHash('sha256')
    .update(params.compiledPrompt)
    .digest('hex')
    .slice(0, 16);
  const callerSegment = params.callerIdempotencyKey
    ? createHash('sha256')
        .update(params.callerIdempotencyKey)
        .digest('hex')
        .slice(0, 12)
    : 'auto';
  return `${params.billingMode}:${params.userId}:${params.seriesId}:${params.shotCardIdRaw ?? 'none'}:${params.platformSlug}:${params.effectiveResolution}:${params.effectiveDuration}:${promptFingerprint}:${callerSegment}`;
}

function isOdinPlatformSlug(val: unknown): val is OdinPlatformSlug {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, val)
  );
}

function hasInvalidEndpointId(rawConfig: unknown): boolean {
  if (!isRecord(rawConfig)) return false;
  if (typeof rawConfig.endpointId !== 'string') return false;
  const trimmed = rawConfig.endpointId.trim();
  return trimmed.length > 0 && !isValidSeedanceEndpointId(trimmed);
}

function isBlockedTargetHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || isBlockedHostnameOrIp(host)) {
    return true;
  }
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab][0-9a-f]?:/i.test(host)
    ) {
      return true;
    }
  }
  return false;
}

function sanitizePublicFrameUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    if (isBlockedTargetHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch (err) {
    console.warn('[api/forge/render] rejected invalid public frame URL:', err);
    return null;
  }
}

function sanitizeDialectPayload(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (Object.keys(result).length >= 32) break;
    const key = k.trim().slice(0, 80);
    if (!key) continue;
    if (key === 'posterDataUrl') {
      if (isValidPosterDataUrl(v)) {
        result[key] = v;
      }
      continue;
    }
    if (typeof v === 'string') {
      result[key] = v.trim().slice(0, 1000);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      result[key] = String(v);
    }
  }
  return result;
}

function parseSeedanceOptions(
  raw: unknown,
  topLevelResolution: string
): { options: Partial<SeedanceRenderOptions>; invalidEndpoint: boolean } {
  const options: Partial<SeedanceRenderOptions> = {};
  if (
    topLevelResolution === '480p' ||
    topLevelResolution === '720p' ||
    topLevelResolution === '1080p'
  ) {
    options.resolution = topLevelResolution;
  }

  if (!isRecord(raw)) {
    return { options, invalidEndpoint: false };
  }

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

  if (raw.durationSeconds === 5 || raw.durationSeconds === 10) {
    options.durationSeconds = raw.durationSeconds;
  } else if (raw.duration_seconds === 5 || raw.duration_seconds === 10) {
    options.durationSeconds = raw.duration_seconds;
  }

  if (typeof raw.cameraFixed === 'boolean') {
    options.cameraFixed = raw.cameraFixed;
  } else if (typeof raw.camera_fixed === 'boolean') {
    options.cameraFixed = raw.camera_fixed;
  }

  if (raw.region === 'ap-southeast' || raw.region === 'cn-beijing') {
    options.region = raw.region as SeedanceRegion;
  }

  if (typeof raw.endpointId === 'string' && raw.endpointId.trim().length > 0) {
    const trimmed = raw.endpointId.trim();
    if (!isValidSeedanceEndpointId(trimmed)) {
      return { options, invalidEndpoint: true };
    }
    options.endpointId = trimmed;
  }

  return { options, invalidEndpoint: false };
}

interface ResolvedRenderCredentials {
  byokProvider: RenderCapableByokProvider | null;
  apiKey: string | null;
  storedProviderConfig: ByokProviderConfig;
}

async function resolveRenderCredentials(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
  platformSlug: OdinPlatformSlug;
  explicitProviderRaw: string;
}): Promise<ResolvedRenderCredentials> {
  const activeProviders = new Set<ByokProviderSlug>();
  const keyByProvider = new Map<ByokProviderSlug, string>();
  const configByProvider = new Map<ByokProviderSlug, ByokProviderConfig>();

  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = params.request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const normalizedHeaderProvider = rawHeaderProvider
    ? normalizeGeminiByokProviderAlias(rawHeaderProvider)
    : '';
  const normalizedExplicit = params.explicitProviderRaw
    ? normalizeGeminiByokProviderAlias(params.explicitProviderRaw)
    : '';

  if (isCloudEncryptionConfigured()) {
    let rows: ReadonlyArray<unknown> = [];
    const { data, error } = await params.supabase
      .from('maker_provider_connections')
      .select('provider, encrypted_key_ciphertext, provider_config, storage_mode, is_active, updated_at')
      .eq('user_id', params.userId)
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingColumnError(error)) {
        const { data: fallbackData, error: fallbackError } = await params.supabase
          .from('maker_provider_connections')
          .select('provider, encrypted_key_ciphertext, storage_mode, is_active, updated_at')
          .eq('user_id', params.userId)
          .eq('storage_mode', 'encrypted_cloud')
          .eq('is_active', true)
          .order('updated_at', { ascending: false });

        if (!fallbackError && Array.isArray(fallbackData)) {
          rows = fallbackData;
        } else if (fallbackError && !isMissingSchemaError(fallbackError)) {
          console.warn(
            '[api/forge/render] fallback cloud key lookup warning:',
            fallbackError.message
          );
        }
      } else if (!isMissingSchemaError(error)) {
        console.warn('[api/forge/render] cloud key lookup warning:', error.message);
      }
    } else if (Array.isArray(data)) {
      rows = data;
    }

    for (const row of rows) {
      if (!isRecord(row)) continue;
      const slug = normalizeGeminiByokProviderAlias(trimText(row.provider, 40));
      if (!isValidByokProviderSlug(slug) || !isRenderCapableByokProvider(slug)) continue;
      if (keyByProvider.has(slug)) continue;
      if (typeof row.encrypted_key_ciphertext !== 'string') continue;

      try {
        const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
        keyByProvider.set(slug, decrypted);
        activeProviders.add(slug);
        configByProvider.set(slug, sanitizeByokProviderConfig(row.provider_config));
      } catch (err) {
        console.warn(
          '[api/forge/render] unable to decrypt stored BYOK key:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  // Header key overrides stored cloud key for its matching provider
  if (headerKey.length >= 6) {
    if (
      normalizedHeaderProvider &&
      isValidByokProviderSlug(normalizedHeaderProvider) &&
      isRenderCapableByokProvider(normalizedHeaderProvider)
    ) {
      keyByProvider.set(normalizedHeaderProvider, headerKey);
      activeProviders.add(normalizedHeaderProvider);
    } else if (!normalizedHeaderProvider) {
      const targetForUnlabeled =
        (isRenderCapableByokProvider(normalizedExplicit) ? normalizedExplicit : null) ??
        resolvePreferredByokProviderForPlatform(params.platformSlug, activeProviders);
      if (targetForUnlabeled && isRenderCapableByokProvider(targetForUnlabeled)) {
        keyByProvider.set(targetForUnlabeled, headerKey);
        activeProviders.add(targetForUnlabeled);
      }
    }
  }

  // Preserve server GEMINI_API_KEY fallback for Gemini Omni / Veo
  if (!keyByProvider.has('gemini_veo')) {
    const envGeminiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    if (envGeminiKey && isValidGeminiApiKeyFormat(envGeminiKey)) {
      keyByProvider.set('gemini_veo', envGeminiKey);
      activeProviders.add('gemini_veo');
    }
  }

  let selectedProvider: RenderCapableByokProvider | null = null;
  if (
    normalizedExplicit &&
    isRenderCapableByokProvider(normalizedExplicit) &&
    keyByProvider.has(normalizedExplicit)
  ) {
    selectedProvider = normalizedExplicit;
  } else {
    const preferred = resolvePreferredByokProviderForPlatform(
      params.platformSlug,
      activeProviders
    );
    if (preferred && isRenderCapableByokProvider(preferred)) {
      selectedProvider = preferred;
    }
  }

  if (!selectedProvider) {
    return { byokProvider: null, apiKey: null, storedProviderConfig: {} };
  }

  return {
    byokProvider: selectedProvider,
    apiKey: keyByProvider.get(selectedProvider) ?? null,
    storedProviderConfig: configByProvider.get(selectedProvider) ?? {},
  };
}

const VALID_TAKE_EDIT_MODES = new Set<OdinTakeEditMode>([
  'fresh_generate',
  'surgical_edit',
  'extend',
]);

function normalizeTakeEditMode(raw: unknown): OdinTakeEditMode {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_TAKE_EDIT_MODES.has(clean as OdinTakeEditMode)
    ? (clean as OdinTakeEditMode)
    : 'fresh_generate';
}

function normalizeTakeRow(raw: unknown): ForgeShotTake | null {
  if (!isRecord(raw)) return null;
  const id = trimText(raw.id, 64);
  const seriesId = trimText(raw.series_id, 64);
  if (!id || !seriesId) return null;

  const platformRaw = trimText(raw.platform_slug, 40).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(platformRaw)
    ? platformRaw
    : normalizeTargetModelToPlatformSlug(platformRaw);

  const statusRaw = trimText(raw.status, 32) as OdinTakeStatus;
  const status: OdinTakeStatus =
    statusRaw === 'awaiting_external' ||
    statusRaw === 'queued' ||
    statusRaw === 'rendering' ||
    statusRaw === 'succeeded' ||
    statusRaw === 'failed'
      ? statusRaw
      : 'queued';

  const billingModeRaw = trimText(raw.billing_mode, 32);
  const billingMode: ShotTakeBillingMode =
    billingModeRaw === 'spark_credits' ||
    billingModeRaw === 'launchpad' ||
    billingModeRaw === 'local_gpu'
      ? billingModeRaw
      : 'byok';
  const sparkCreditsCharged =
    raw.spark_credits_charged !== null && raw.spark_credits_charged !== undefined
      ? clampNumber(raw.spark_credits_charged, 0, 1_000_000, 0)
      : 0;
  const sparkHoldId = optionalText(raw.spark_hold_id, 64);
  const cleanDialect = sanitizeDialectPayload(raw.dialect_payload);
  const parentTakeIdRaw =
    optionalText(raw.parent_take_id, 64) ?? optionalText(cleanDialect._parentTakeId, 64);
  const parentTakeId =
    parentTakeIdRaw && UUID_RE.test(parentTakeIdRaw) ? parentTakeIdRaw : null;
  const editMode = normalizeTakeEditMode(raw.edit_mode ?? cleanDialect._editMode);
  const editInstruction =
    optionalText(raw.edit_instruction, 1500) ??
    optionalText(cleanDialect._editInstruction, 1500);

  const now = new Date().toISOString();
  return {
    id,
    shot_card_id: optionalText(raw.shot_card_id, 64),
    series_id: seriesId,
    episode_plan_id: optionalText(raw.episode_plan_id, 64),
    take_number: clampNumber(raw.take_number, 1, 50, 1),
    platform_slug: platformSlug,
    execution_mode: 'byok_api',
    compiled_prompt: trimText(raw.compiled_prompt, 8000),
    dialect_payload: cleanDialect,
    provider_job_id: optionalText(raw.provider_job_id, 240),
    provider_status_url:
      typeof raw.provider_status_url === 'string' && isSafeExternalHttpUrl(raw.provider_status_url)
        ? raw.provider_status_url.trim().slice(0, 2000)
        : null,
    status,
    preview_video_url:
      typeof raw.preview_video_url === 'string' && isSafeExternalHttpUrl(raw.preview_video_url)
        ? raw.preview_video_url.trim().slice(0, 2000)
        : null,
    preview_expires_at: optionalText(raw.preview_expires_at, 64),
    embed_provider: null,
    embed_external_id: null,
    duration_seconds:
      raw.duration_seconds !== null && raw.duration_seconds !== undefined
        ? clampNumber(raw.duration_seconds, 0.5, 120, 5, 1)
        : null,
    estimated_cost_usd:
      raw.estimated_cost_usd !== null && raw.estimated_cost_usd !== undefined
        ? clampNumber(raw.estimated_cost_usd, 0, 999, 0, 3)
        : null,
    is_winning_take: Boolean(raw.is_winning_take),
    selection_rationale: trimText(raw.selection_rationale, 1000),
    error_message: raw.error_message ? redactSecrets(trimText(raw.error_message, 500)) : null,
    billing_mode: billingMode,
    spark_credits_charged: sparkCreditsCharged,
    spark_hold_id: sparkHoldId,
    upstream_draft_id: optionalText(raw.upstream_draft_id, 120),
    compiler_signature: optionalText(raw.compiler_signature, 64),
    parent_take_id: parentTakeId,
    edit_mode: editMode,
    edit_instruction: editInstruction,
    created_at: trimText(raw.created_at, 64) || now,
    updated_at: trimText(raw.updated_at, 64) || now,
  };
}

const ODIN_VALID_MEDIUM_TAGS = new Set<OdinMediumTag>([
  '2d_anime',
  '2_5d_illustrated',
  '3d_cgi',
  'live_action_cinema',
  'archival_documentary',
  'all',
]);

const ODIN_VALID_RUNE_TYPES = new Set<OdinRuneType>([
  'dialect_rule',
  'lint_heuristic',
  'cinematography_recipe',
  'take_autopsy_lesson',
]);

function normalizeActiveOdinRuneRow(raw: unknown): OdinKnowledgeRune | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !UUID_RE.test(raw.id)) {
    return null;
  }
  const scope = raw.scope as OdinRuneScope;
  const status = raw.status as OdinRuneStatus;
  if (scope !== 'series' && scope !== 'maker' && scope !== 'global') return null;
  if (status !== 'active') return null;
  if (raw.golden_eval_passed !== true) return null;

  const mediumTags = Array.isArray(raw.medium_tags)
    ? raw.medium_tags.filter(
        (m): m is OdinMediumTag =>
          typeof m === 'string' && ODIN_VALID_MEDIUM_TAGS.has(m as OdinMediumTag)
      )
    : [];
  const aspectRatios = Array.isArray(raw.aspect_ratios)
    ? raw.aspect_ratios.filter((r): r is string => typeof r === 'string')
    : [];
  const nowIso = new Date().toISOString();

  return {
    id: raw.id,
    scope,
    status,
    owner_user_id: typeof raw.owner_user_id === 'string' ? raw.owner_user_id : null,
    series_id: typeof raw.series_id === 'string' ? raw.series_id : null,
    rune_type: ODIN_VALID_RUNE_TYPES.has(raw.rune_type as OdinRuneType)
      ? (raw.rune_type as OdinRuneType)
      : 'dialect_rule',
    slug: trimText(raw.slug, 80) || 'odin-rune',
    title: trimText(raw.title, 90) || 'Odin Rune',
    target_engine: trimText(raw.target_engine, 40) || 'all',
    medium_tags: mediumTags,
    aspect_ratios: aspectRatios,
    rule_payload: isRecord(raw.rule_payload) ? (raw.rule_payload as OdinRunePayloadV1) : {},
    source_citations: [],
    evidence_take_id: typeof raw.evidence_take_id === 'string' ? raw.evidence_take_id : null,
    golden_eval_passed: true,
    golden_eval_report: isRecord(raw.golden_eval_report)
      ? (raw.golden_eval_report as unknown as OdinGoldenEvalReport)
      : {
          passed: true,
          passedCount: 10,
          totalCount: 10,
          sampleBeforePrompt: '',
          sampleAfterPrompt: '',
          failureReasons: [],
        },
    quarantine_reason: null,
    applied_count: clampNumber(raw.applied_count, 0, 1_000_000, 0),
    crowned_count: clampNumber(raw.crowned_count, 0, 1_000_000, 0),
    version: clampNumber(raw.version, 1, 100_000, 1),
    sha256_hash: trimText(raw.sha256_hash, 128),
    promoted_from_series_id:
      typeof raw.promoted_from_series_id === 'string' ? raw.promoted_from_series_id : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : nowIso,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : nowIso,
  };
}

async function loadActiveOdinRunesForRender(
  userId: string,
  seriesId: string
): Promise<OdinKnowledgeRune[]> {
  const admin = createAdminClient();
  if (!admin) return [];

  try {
    const [seriesRes, makerRes, globalRes] = await Promise.all([
      admin
        .from('odin_knowledge_directory')
        .select('*')
        .eq('scope', 'series')
        .eq('status', 'active')
        .eq('golden_eval_passed', true)
        .eq('owner_user_id', userId)
        .eq('series_id', seriesId)
        .limit(20),
      admin
        .from('odin_knowledge_directory')
        .select('*')
        .eq('scope', 'maker')
        .eq('status', 'active')
        .eq('golden_eval_passed', true)
        .eq('owner_user_id', userId)
        .limit(20),
      admin
        .from('odin_knowledge_directory')
        .select('*')
        .eq('scope', 'global')
        .eq('status', 'active')
        .eq('golden_eval_passed', true)
        .limit(20),
    ]);

    if (
      (seriesRes.error && isMissingSchemaError(seriesRes.error)) ||
      (makerRes.error && isMissingSchemaError(makerRes.error)) ||
      (globalRes.error && isMissingSchemaError(globalRes.error))
    ) {
      return [];
    }

    const combined = [
      ...(seriesRes.data ?? []),
      ...(makerRes.data ?? []),
      ...(globalRes.data ?? []),
    ];
    return combined
      .map((r) => normalizeActiveOdinRuneRow(r))
      .filter((r): r is OdinKnowledgeRune => r !== null);
  } catch (err) {
    console.warn(
      '[api/forge/render] best-effort Odin Rune lookup skipped:',
      redactSecrets(err instanceof Error ? err.message : 'lookup error')
    );
    return [];
  }
}

async function recordAppliedOdinRunesBestEffort(
  userId: string,
  appliedRuneIds: readonly string[]
): Promise<void> {
  if (appliedRuneIds.length === 0) return;
  const admin = createAdminClient();
  if (!admin) return;

  const uniqueIds = Array.from(
    new Set(appliedRuneIds.filter((id) => UUID_RE.test(id)))
  ).slice(0, 6);
  if (uniqueIds.length === 0) return;

  const now = new Date().toISOString();
  try {
    for (const runeId of uniqueIds) {
      const { data: row, error: fetchErr } = await admin
        .from('odin_knowledge_directory')
        .select('id, scope, status, owner_user_id, series_id, slug, title, applied_count, crowned_count')
        .eq('id', runeId)
        .maybeSingle();

      if (fetchErr) {
        if (isMissingSchemaError(fetchErr)) return;
        console.warn('[api/forge/render] Odin Rune telemetry read warning:', fetchErr.message);
        continue;
      }
      if (!row || !isRecord(row)) continue;
      if (row.status !== 'active') continue;
      if (row.scope !== 'global' && row.owner_user_id !== userId) continue;

      const appliedCount = clampNumber(row.applied_count, 0, 1_000_000, 0);
      const crownedCount = clampNumber(row.crowned_count, 0, 1_000_000, 0);
      const nextApplied = appliedCount + 1;
      const shouldDemote = shouldAutoDemoteRune({
        appliedCount: nextApplied,
        crownedCount,
      });

      const updateFields = shouldDemote
        ? {
            applied_count: nextApplied,
            status: 'quarantined',
            quarantine_reason: `Auto-demoted after ${nextApplied} applied renders with 0 crowned wins.`,
            updated_at: now,
          }
        : {
            applied_count: nextApplied,
            updated_at: now,
          };

      const { error: updateErr } = await admin
        .from('odin_knowledge_directory')
        .update(updateFields)
        .eq('id', runeId);

      if (updateErr) {
        if (!isMissingSchemaError(updateErr)) {
          console.warn('[api/forge/render] Odin Rune telemetry update warning:', updateErr.message);
        }
        continue;
      }

      if (shouldDemote) {
        const auditSha = computeOdinRuneSha256({
          runeId,
          actor: userId,
          event: 'auto_demote_low_winrate',
          appliedCount: nextApplied,
          crownedCount,
          timestamp: now,
        });
        const { error: auditErr } = await admin.from('odin_directory_audit_log').insert({
          rune_id: runeId,
          actor_user_id: userId,
          event_type: 'auto_demote_low_winrate',
          previous_state: {
            status: 'active',
            applied_count: appliedCount,
            crowned_count: crownedCount,
          },
          next_state: {
            status: 'quarantined',
            applied_count: nextApplied,
            crowned_count: crownedCount,
            quarantine_reason: updateFields.quarantine_reason,
          },
          sha256_hash: auditSha,
        });
        if (auditErr && !isMissingSchemaError(auditErr)) {
          console.warn('[api/forge/render] Odin auto-demote audit warning:', auditErr.message);
        }
      }
    }
  } catch (err) {
    console.warn(
      '[api/forge/render] best-effort Odin Rune telemetry skipped:',
      redactSecrets(err instanceof Error ? err.message : 'telemetry error')
    );
  }
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const rawPlatform = trimText(body.platformSlug ?? body.platform_slug, 40).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(rawPlatform)
    ? rawPlatform
    : normalizeTargetModelToPlatformSlug(trimText(body.targetModel, 60));

  const explicitProviderRaw = trimText(body.byokProvider ?? body.byok_provider ?? '', 40);
  const rawBillingMode = trimText(
    body.billingMode ?? body.billing_mode ?? '',
    32
  ).toLowerCase();
  const sparkCandidate = normalizeSparkEngineSlug(platformSlug);

  let billingMode: BifrostBillingMode;
  if (rawBillingMode === 'spark_credits') {
    billingMode = 'spark_credits';
  } else if (rawBillingMode === 'byok') {
    billingMode = 'byok';
  } else if (!auth.capabilities.canUseAdvancedForge) {
    // Omitted billingMode on Lv. 1 Apprentice auto-routes to Spark Credits when supported.
    billingMode = sparkCandidate ? 'spark_credits' : 'byok';
  } else if (platformSlug === 'comfyui' || platformSlug === 'elevenlabs') {
    billingMode = 'byok';
  } else if (
    explicitProviderRaw &&
    !isRenderCapableByokProvider(normalizeGeminiByokProviderAlias(explicitProviderRaw))
  ) {
    return NextResponse.json({ error: UNSUPPORTED_PLATFORM_MESSAGE }, { status: 400 });
  } else if (sparkCandidate) {
    // Omitted billingMode on Lv. 2+: auto-resolve header/cloud BYOK at $0 before Spark Credits.
    const probeCreds = await resolveRenderCredentials({
      request,
      supabase: auth.supabase,
      userId: auth.user.id,
      platformSlug,
      explicitProviderRaw,
    });
    billingMode =
      probeCreds.byokProvider && probeCreds.apiKey ? 'byok' : 'spark_credits';
  } else {
    billingMode = 'byok';
  }

  if (billingMode !== 'spark_credits' && !auth.capabilities.canUseAdvancedForge) {
    return NextResponse.json({ error: APPRENTICE_BYOK_BLOCK_MESSAGE }, { status: 403 });
  }

  const managedEngine = billingMode === 'spark_credits' ? sparkCandidate : null;

  if (billingMode === 'spark_credits') {
    if (!managedEngine) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Spark Credits rendering currently supports Gemini Omni and ByteDance Seedance.',
        },
        { status: 400 }
      );
    }
  } else if (platformSlug === 'comfyui' || platformSlug === 'elevenlabs') {
    return NextResponse.json({ error: UNSUPPORTED_PLATFORM_MESSAGE }, { status: 400 });
  }

  if (billingMode !== 'spark_credits' && explicitProviderRaw) {
    const normalizedExplicit = normalizeGeminiByokProviderAlias(explicitProviderRaw);
    if (!isRenderCapableByokProvider(normalizedExplicit)) {
      return NextResponse.json({ error: UNSUPPORTED_PLATFORM_MESSAGE }, { status: 400 });
    }
  }

  const rawConfig = body.providerConfig ?? body.provider_config;
  if (billingMode !== 'spark_credits' && hasInvalidEndpointId(rawConfig)) {
    return NextResponse.json(
      {
        error:
          'Invalid endpointId format. Use 3–96 alphanumeric, dot, underscore, or hyphen characters without slashes.',
      },
      { status: 400 }
    );
  }
  const requestProviderConfig = sanitizeByokProviderConfig(rawConfig);

  const rawResolution = trimText(body.resolution, 16).toLowerCase();
  const parsedSeedance = parseSeedanceOptions(
    body.seedanceOptions ?? body.seedance_options,
    rawResolution
  );
  if (billingMode !== 'spark_credits' && parsedSeedance.invalidEndpoint) {
    return NextResponse.json(
      {
        error:
          'Invalid Seedance endpointId format. Use 3–96 alphanumeric, dot, underscore, or hyphen characters without slashes.',
      },
      { status: 400 }
    );
  }

  const rawEditMode = trimText(body.editMode ?? body.edit_mode, 32).toLowerCase();
  if (rawEditMode && !VALID_TAKE_EDIT_MODES.has(rawEditMode as OdinTakeEditMode)) {
    return NextResponse.json(
      { error: 'editMode must be fresh_generate, surgical_edit, or extend.' },
      { status: 400 }
    );
  }
  const requestedEditMode = normalizeTakeEditMode(rawEditMode);
  const editInstruction = optionalText(
    body.editInstruction ?? body.edit_instruction,
    1500
  );
  const rawThinkingLevel = trimText(body.thinkingLevel ?? body.thinking_level, 16).toLowerCase();
  const thinkingLevel: 'low' | 'high' | null =
    rawThinkingLevel === 'low' || rawThinkingLevel === 'high' ? rawThinkingLevel : null;
  const parentTakeIdRaw = trimText(body.parentTakeId ?? body.parent_take_id, 64);
  if (parentTakeIdRaw && !UUID_RE.test(parentTakeIdRaw)) {
    return NextResponse.json(
      { error: 'parentTakeId must be a valid UUID when provided.' },
      { status: 400 }
    );
  }

  const referenceImageUrls: string[] = [];
  const rawRefUrls = body.referenceImageUrls ?? body.reference_image_urls;
  if (Array.isArray(rawRefUrls)) {
    const seenRefs = new Set<string>();
    for (const candidate of rawRefUrls) {
      if (referenceImageUrls.length >= 6) break;
      if (typeof candidate !== 'string') continue;
      if (!isSafeExternalHttpUrl(candidate)) continue;
      const safeRef = sanitizePublicFrameUrl(candidate);
      if (safeRef && !seenRefs.has(safeRef)) {
        seenRefs.add(safeRef);
        referenceImageUrls.push(safeRef);
      }
    }
  }

  let compiledPrompt = trimText(body.compiledPrompt ?? body.compiled_prompt, 4000);
  if (!compiledPrompt && requestedEditMode !== 'fresh_generate' && editInstruction) {
    compiledPrompt = editInstruction;
  }
  if (!compiledPrompt) {
    return NextResponse.json(
      { error: 'compiledPrompt is required to dispatch a cloud render.' },
      { status: 400 }
    );
  }

  let negativePrompt = trimText(body.negativePrompt ?? body.negative_prompt, 1500);
  const aspectRatio: AspectRatio = resolveAspectRatio(
    body.aspectRatio ?? body.aspect_ratio,
    auth.series.primary_aspect_ratio
  );
  const durationSeconds = clampNumber(
    body.durationSeconds ?? body.duration_seconds,
    2,
    15,
    5,
    1
  );
  const firstFrameUrl = sanitizePublicFrameUrl(body.firstFrameUrl ?? body.first_frame_url);
  const lastFrameUrl = sanitizePublicFrameUrl(body.lastFrameUrl ?? body.last_frame_url);
  const geminiResolution = normalizeGeminiResolution(rawResolution);
  let dialectPayload = sanitizeDialectPayload(body.dialectPayload ?? body.dialect_payload);
  const callerIdempotencyKey = trimText(body.idempotencyKey ?? body.idempotency_key, 80);

  const shotCardIdRaw = trimText(body.shotCardId ?? body.shot_card_id, 64) || null;
  let episodePlanIdRaw = trimText(body.episodePlanId ?? body.episode_plan_id, 64) || null;

  // Rail A: Managed Spark Credits preflight (key availability check)
  const managedResolution =
    billingMode === 'spark_credits' && managedEngine
      ? resolveManagedEngineKey(managedEngine)
      : null;

  if (billingMode === 'spark_credits') {
    if (
      !managedResolution?.configured ||
      !managedResolution.byokProvider ||
      !managedResolution.apiKey
    ) {
      return NextResponse.json(
        {
          ok: false,
          code: 'managed_engine_unavailable',
          error:
            'Managed Spark Credits rendering is not enabled for this engine yet. Use your personal API key or try the other engine.',
        },
        { status: 503 }
      );
    }
  }

  // Verify optional episodePlanId and shotCardId ownership
  let dbEpisodePlanId: string | null = null;
  if (episodePlanIdRaw && UUID_RE.test(episodePlanIdRaw)) {
    const belongs = await verifyEpisodePlanBelongsToSeries(
      auth.db,
      episodePlanIdRaw,
      seriesId
    );
    if (!belongs) {
      return NextResponse.json(
        { error: 'Episode plan does not belong to this series.' },
        { status: 403 }
      );
    }
    const { data: planProbe, error: planErr } = await auth.db
      .from('forge_episode_plans')
      .select('id')
      .eq('id', episodePlanIdRaw)
      .maybeSingle();
    if (!planErr && planProbe) {
      dbEpisodePlanId = episodePlanIdRaw;
    }
  }

  let dbShotCardId: string | null = null;
  let dbShotType: string | undefined;
  let dbDialogueDeliveryMode: string | undefined;
  let dbCharacterCount: number | undefined;
  let dbMotionBlueprintSlug: string | null = null;
  let dbTempoPacing: ForgeTempoPacing | null = null;
  let dbFullShotCard: ForgeShotCard | null = null;
  if (shotCardIdRaw && UUID_RE.test(shotCardIdRaw)) {
    let shotRow: Record<string, unknown> | null = null;
    const shotRes = await auth.db
      .from('forge_shot_cards')
      .select('*')
      .eq('id', shotCardIdRaw)
      .maybeSingle();

    if (shotRes.error && isMissingSchemaError(shotRes.error)) {
      const legacyShotRes = await auth.db
        .from('forge_shot_cards')
        .select('id, series_id, episode_plan_id, shot_type, character_asset_ids')
        .eq('id', shotCardIdRaw)
        .maybeSingle();
      if (!legacyShotRes.error && legacyShotRes.data) {
        shotRow = legacyShotRes.data as Record<string, unknown>;
      }
    } else if (shotRes.error) {
      return NextResponse.json(
        { error: getReadableSupabaseError(shotRes.error, 'Unable to verify shot card.') },
        { status: 400 }
      );
    } else if (shotRes.data) {
      shotRow = shotRes.data as Record<string, unknown>;
    }

    if (shotRow) {
      const typedShot = shotRow as {
        id: string;
        series_id: string;
        episode_plan_id: string | null;
        shot_type?: unknown;
        dialogue_delivery_mode?: unknown;
        character_asset_ids?: unknown;
        motion_blueprint_slug?: unknown;
        tempo_pacing?: unknown;
      };
      if (typedShot.series_id !== seriesId) {
        return NextResponse.json(
          { error: 'Shot card belongs to a different series.' },
          { status: 403 }
        );
      }
      dbShotCardId = typedShot.id;
      if (typeof typedShot.shot_type === 'string') {
        dbShotType = typedShot.shot_type;
      }
      if (typeof typedShot.dialogue_delivery_mode === 'string') {
        dbDialogueDeliveryMode = typedShot.dialogue_delivery_mode;
      }
      if (Array.isArray(typedShot.character_asset_ids)) {
        dbCharacterCount = typedShot.character_asset_ids.length;
      }
      if (typeof typedShot.motion_blueprint_slug === 'string' && typedShot.motion_blueprint_slug.trim()) {
        dbMotionBlueprintSlug = typedShot.motion_blueprint_slug.trim();
      }
      if (
        typeof typedShot.tempo_pacing === 'string' &&
        VALID_TEMPO_PACING.has(typedShot.tempo_pacing.trim() as ForgeTempoPacing)
      ) {
        dbTempoPacing = typedShot.tempo_pacing.trim() as ForgeTempoPacing;
      }
      dbFullShotCard = normalizeShotCardRow(shotRow, auth.series.primary_aspect_ratio);
      if (!dbEpisodePlanId && typedShot.episode_plan_id) {
        dbEpisodePlanId = typedShot.episode_plan_id;
        episodePlanIdRaw = typedShot.episode_plan_id;
      }
    }
  }

  // Verify optional parentTakeId ownership & extract stateful edit lineage
  let verifiedParentTakeId: string | null = null;
  let previousInteractionId: string | null = null;
  let parentPreviewVideoUrl: string | null = null;
  if (parentTakeIdRaw) {
    const parentReader = createAdminClient() ?? auth.db;
    const { data: parentRow, error: parentErr } = await parentReader
      .from('forge_shot_takes')
      .select('id, series_id, provider_job_id, preview_video_url, dialect_payload')
      .eq('id', parentTakeIdRaw)
      .maybeSingle();

    if (parentErr) {
      if (!isMissingSchemaError(parentErr)) {
        return NextResponse.json(
          { error: getReadableSupabaseError(parentErr, 'Unable to verify parent take.') },
          { status: 400 }
        );
      }
    } else if (!parentRow || !isRecord(parentRow)) {
      return NextResponse.json(
        { error: 'Parent take not found.' },
        { status: 404 }
      );
    } else {
      if (parentRow.series_id !== seriesId) {
        return NextResponse.json(
          { error: 'Parent take belongs to a different series.' },
          { status: 403 }
        );
      }
      verifiedParentTakeId =
        typeof parentRow.id === 'string' ? parentRow.id : parentTakeIdRaw;
      const parentDialect = isRecord(parentRow.dialect_payload)
        ? parentRow.dialect_payload
        : null;
      const externalJobCandidate =
        (typeof parentRow.provider_job_id === 'string' ? parentRow.provider_job_id : null) ??
        (parentDialect && typeof parentDialect.interactionId === 'string'
          ? parentDialect.interactionId
          : null);
      previousInteractionId = validateGeminiInteractionId(externalJobCandidate);
      parentPreviewVideoUrl = sanitizePublicFrameUrl(parentRow.preview_video_url);
    }
  }

  const effectiveEditMode: OdinTakeEditMode =
    verifiedParentTakeId && requestedEditMode !== 'fresh_generate'
      ? requestedEditMode
      : requestedEditMode === 'fresh_generate'
        ? 'fresh_generate'
        : previousInteractionId || parentPreviewVideoUrl
          ? requestedEditMode
          : 'fresh_generate';

  const nowMs = Date.now();
  pruneRecentDispatches(nowMs);

  // Best-effort Odin Cortex v3 native multi-reference payload compilation (pre-0017 safe)
  const resolvedBlueprintSlug =
    trimText(
      body.motionBlueprintSlug ??
        body.motion_blueprint_slug ??
        dialectPayload.motionBlueprintSlug ??
        dialectPayload.motion_blueprint_slug ??
        dbMotionBlueprintSlug,
      100
    ) || null;
  const rawTempoCandidate = trimText(
    body.tempoPacing ??
      body.tempo_pacing ??
      dialectPayload.tempoPacing ??
      dialectPayload.tempo_pacing ??
      dbTempoPacing,
    32
  ) as ForgeTempoPacing;
  const resolvedTempoPacing: ForgeTempoPacing = VALID_TEMPO_PACING.has(rawTempoCandidate)
    ? rawTempoCandidate
    : 'balanced';
  const upstreamDraftId = optionalText(
    body.upstreamDraftId ?? body.upstream_draft_id ?? body.draftId ?? dialectPayload.draftId,
    120
  );

  let cortexNativeExtras: CortexNativeExtras | undefined;
  let compilerSignature: string | null = null;
  if (dbFullShotCard || resolvedBlueprintSlug) {
    let worldAssetsForCortex: ForgeWorldAsset[] = [];
    const fullAssetsRes = await auth.db
      .from('forge_world_assets')
      .select(
        'id, series_id, creator_id, asset_type, name, role_tag, visual_prompt, negative_prompt, reference_image_url, reference_sheet_json, state_variants, camera_lut_rules, sort_order, created_at, updated_at'
      )
      .eq('series_id', seriesId);
    if (!fullAssetsRes.error && Array.isArray(fullAssetsRes.data)) {
      worldAssetsForCortex = fullAssetsRes.data
        .map((row) => normalizeWorldAssetRow(row))
        .filter((a): a is ForgeWorldAsset => a !== null);
    } else if (fullAssetsRes.error && isMissingColumnError(fullAssetsRes.error)) {
      const legacyAssetsRes = await auth.db
        .from('forge_world_assets')
        .select(
          'id, series_id, creator_id, asset_type, name, role_tag, visual_prompt, negative_prompt, reference_image_url, state_variants, camera_lut_rules, sort_order, created_at, updated_at'
        )
        .eq('series_id', seriesId);
      if (!legacyAssetsRes.error && Array.isArray(legacyAssetsRes.data)) {
        worldAssetsForCortex = legacyAssetsRes.data
          .map((row) => normalizeWorldAssetRow(row))
          .filter((a): a is ForgeWorldAsset => a !== null);
      }
    }

    const motionBlueprint = getMotionBlueprintBySlug(resolvedBlueprintSlug);
    const shotForCortex: ForgeShotCard = dbFullShotCard
      ? {
          ...dbFullShotCard,
          first_frame_url: firstFrameUrl ?? dbFullShotCard.first_frame_url,
          last_frame_url: lastFrameUrl ?? dbFullShotCard.last_frame_url,
          motion_blueprint_slug:
            resolvedBlueprintSlug ?? dbFullShotCard.motion_blueprint_slug ?? null,
          tempo_pacing: resolvedTempoPacing,
          duration_seconds: durationSeconds,
          visual_prompt: compiledPrompt,
        }
      : {
          id: dbShotCardId ?? 'adhoc',
          episode_plan_id: dbEpisodePlanId ?? '',
          series_id: seriesId,
          shot_number: 1,
          scene_slugline: '',
          shot_type: 'medium',
          camera_motion: 'static',
          aspect_ratio: aspectRatio,
          duration_seconds: durationSeconds,
          target_model: platformSlug,
          visual_prompt: compiledPrompt,
          negative_prompt: negativePrompt,
          seed_used: null,
          sampler_cfg: null,
          dialogue_line: '',
          speaker_name: '',
          sfx_ambient_note: '',
          first_frame_url: firstFrameUrl,
          last_frame_url: lastFrameUrl,
          links_from_prev_end_frame: false,
          character_asset_ids: [],
          wardrobe_variant_label: null,
          motion_blueprint_slug: resolvedBlueprintSlug,
          tempo_pacing: resolvedTempoPacing,
          location_asset_id: null,
          lens_asset_id: null,
          human_craft_note: '',
          render_status: 'planned',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

    const cortexPlan = compileOdinCortexNativeExecutionPlan({
      shot: shotForCortex,
      worldAssets: worldAssetsForCortex,
      motionBlueprint,
      targetEngine: platformSlug,
      promoteFromDraftId: upstreamDraftId,
    });
    compilerSignature = cortexPlan.compilerSignature;
    cortexNativeExtras = {
      elements: cortexPlan.boundElements.map((el) => ({
        tag: el.elementTag,
        name: el.name,
        frontal_image_url: el.frontalImageUrl,
        reference_image_urls: el.referenceImageUrls,
        voice_id: el.voiceId,
      })),
      motionReferenceVideoUrl: cortexPlan.motionReferenceVideoUrl,
      multiPrompt: cortexPlan.multiPrompt,
      indexedReferences: cortexPlan.indexedReferences,
      draftId: cortexPlan.promoteFromDraftId,
    };
    dialectPayload = {
      ...dialectPayload,
      ...(cortexPlan.motionBlueprintSlug
        ? { motionBlueprintSlug: cortexPlan.motionBlueprintSlug }
        : {}),
      tempoPacing: cortexPlan.tempoPacing,
      compilerSignature: cortexPlan.compilerSignature,
    };
  }

  // Best-effort Eye of Odin 2.0 active Rune injection (graceful pre-0016 fallback)
  let appliedOdinRuneIds: string[] = [];
  const activeRunes = await loadActiveOdinRunesForRender(auth.user.id, seriesId);
  if (activeRunes.length > 0) {
    const mediumTag = detectShotMediumTag({
      visualPrompt: compiledPrompt,
      targetModel: platformSlug,
      seriesGenres: Array.isArray(auth.series.genre_tags) ? auth.series.genre_tags : [],
    });
    const rawShotType = trimText(
      body.shotType ??
        body.shot_type ??
        dialectPayload.shotType ??
        dialectPayload.shot_type ??
        dbShotType,
      40
    )
      .toLowerCase()
      .replace(/[-\s]+/g, '_');
    const normalizedShotType =
      rawShotType === 'over_the_shoulder' ? 'over_shoulder' : rawShotType;
    const shotType: ForgeShotType | undefined = VALID_SHOT_TYPES.has(
      normalizedShotType as ForgeShotType
    )
      ? (normalizedShotType as ForgeShotType)
      : undefined;

    const rawDeliveryMode = trimText(
      body.dialogueDeliveryMode ??
        body.dialogue_delivery_mode ??
        dialectPayload.dialogueDeliveryMode ??
        dialectPayload.dialogue_delivery_mode ??
        dbDialogueDeliveryMode,
      40
    );
    const dialogueDeliveryMode: ForgeDialogueDeliveryMode | undefined =
      VALID_DIALOGUE_DELIVERY_MODES.has(rawDeliveryMode as ForgeDialogueDeliveryMode)
        ? (rawDeliveryMode as ForgeDialogueDeliveryMode)
        : undefined;

    const rawCharCount =
      body.characterCount ??
      body.character_count ??
      dialectPayload.characterCount ??
      dialectPayload.character_count ??
      dbCharacterCount;
    const parsedCharCount =
      rawCharCount !== undefined && rawCharCount !== null && rawCharCount !== ''
        ? typeof rawCharCount === 'number'
          ? rawCharCount
          : Number(rawCharCount)
        : Number.NaN;
    const characterCount =
      Number.isFinite(parsedCharCount) && parsedCharCount >= 0
        ? Math.round(parsedCharCount)
        : undefined;

    const runeResult = applyActiveOdinRunesToShot({
      positivePrompt: compiledPrompt,
      negativePrompt,
      targetEngine: platformSlug,
      mediumTag,
      aspectRatio,
      isCompactI2v: Boolean(firstFrameUrl) || dialectPayload.promptDensityMode === 'compact_i2v',
      activeRunes,
      ...(shotType ? { shotType } : {}),
      ...(dialogueDeliveryMode ? { dialogueDeliveryMode } : {}),
      ...(characterCount !== undefined ? { characterCount } : {}),
      visualPrompt: compiledPrompt,
    });
    if (runeResult.appliedRunes.length > 0) {
      // Reserve headroom for the injected [Odin Rune — ...] tail so it is never truncated.
      const baseLen = compiledPrompt.length;
      const tailSlice =
        runeResult.positivePrompt.length > baseLen
          ? runeResult.positivePrompt.slice(baseLen)
          : '';
      const maxPromptChars = 4000;
      if (runeResult.positivePrompt.length <= maxPromptChars) {
        compiledPrompt = runeResult.positivePrompt;
      } else if (tailSlice.length > 0 && tailSlice.length < maxPromptChars - 200) {
        const trimmedBase = compiledPrompt
          .slice(0, maxPromptChars - tailSlice.length)
          .trimEnd();
        compiledPrompt = `${trimmedBase}${tailSlice}`.slice(0, maxPromptChars);
      } else {
        compiledPrompt = runeResult.positivePrompt.slice(0, maxPromptChars);
      }
      negativePrompt = runeResult.negativePrompt.slice(0, 1500);
      appliedOdinRuneIds = runeResult.appliedRunes.map((r) => r.id);
      dialectPayload = {
        ...dialectPayload,
        appliedRuneIds: appliedOdinRuneIds.join(',').slice(0, 1000),
      };
    }
  }

  // =========================================================================
  // RAIL A: Managed Spark Credits Rendering (Lv. 1..Lv. 5 & Curators)
  // =========================================================================
  if (
    billingMode === 'spark_credits' &&
    managedEngine &&
    managedResolution?.byokProvider &&
    managedResolution.apiKey
  ) {
    const admin = createAdminClient();
    if (!admin) {
      return NextResponse.json(
        {
          ok: false,
          code: 'spark_schema_pending',
          error: 'Spark Credits tables are not active yet. Use your personal API key for now.',
        },
        { status: 503 }
      );
    }

    const { data: walletRow, error: walletErr } = await admin
      .from('spark_credit_wallets')
      .select('lifetime_purchased_credits')
      .eq('user_id', auth.user.id)
      .maybeSingle();

    if (walletErr) {
      if (isMissingSchemaError(walletErr)) {
        return NextResponse.json(
          {
            ok: false,
            code: 'spark_schema_pending',
            error:
              'Spark Credits tables are not active yet. Use your personal API key for now.',
          },
          { status: 503 }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(
            walletErr,
            'Unable to verify Spark Credits wallet.'
          ),
        },
        { status: 500 }
      );
    }

    const lifetimePurchasedCredits = isRecord(walletRow)
      ? clampNumber(walletRow.lifetime_purchased_credits, 0, 100_000_000, 0)
      : 0;

    const effectiveResolution =
      managedEngine === 'seedance'
        ? (parsedSeedance.options.resolution ?? '720p')
        : geminiResolution;
    const effectiveVariant: SeedanceVariant | undefined =
      managedEngine === 'seedance'
        ? (parsedSeedance.options.variant ?? 'seedance_lite')
        : undefined;
    const effectiveDuration =
      managedEngine === 'seedance'
        ? (parsedSeedance.options.durationSeconds ?? (durationSeconds >= 8 ? 10 : 5))
        : durationSeconds;

    const policy = validateTrialWalletRenderPolicy({
      lifetimePurchasedCredits,
      isCurator: auth.isCurator,
      engineSlug: managedEngine,
      variant: effectiveVariant,
      resolution: effectiveResolution,
      durationSeconds: effectiveDuration,
    });

    if (!policy.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: 'trial_wallet_upgrade_required',
          error:
            policy.reason ??
            'Top up any Spark pack to unlock this render configuration.',
          upgradeRequired: true,
        },
        { status: 403 }
      );
    }

    const sparkCost = calculateShotSparkCost({
      engineSlug: managedEngine,
      variant: effectiveVariant,
      resolution: effectiveResolution,
      durationSeconds: effectiveDuration,
    });

    const maxConcurrent =
      auth.isCurator || (auth.creator?.maker_level ?? 1) >= 3 ? 4 : 2;

    const idempotencyKey = buildDispatchIdempotencyKey({
      billingMode: 'spark_credits',
      userId: auth.user.id,
      seriesId,
      shotCardIdRaw,
      platformSlug,
      compiledPrompt,
      effectiveResolution: sparkCost.normalizedResolution,
      effectiveDuration: sparkCost.clampedDurationSeconds,
      callerIdempotencyKey,
    });

    const cachedDispatch = recentDispatches.get(idempotencyKey);
    if (cachedDispatch && nowMs - cachedDispatch.createdAt < IDEMPOTENCY_WINDOW_MS) {
      return NextResponse.json({
        ok: true,
        idempotentReplay: true,
        persistedToServer: cachedDispatch.persistedToServer,
        billingMode: 'spark_credits',
        sparkOutcome: 'held',
        sparkCreditsCharged: cachedDispatch.take.spark_credits_charged ?? sparkCost.credits,
        take: cachedDispatch.take,
      });
    }

    if (!callerIdempotencyKey) {
      const dupWindowIso = new Date(nowMs - IDEMPOTENCY_WINDOW_MS).toISOString();
      let dupQuery = auth.db
        .from('forge_shot_takes')
        .select('*')
        .eq('series_id', seriesId)
        .eq('platform_slug', platformSlug)
        .eq('billing_mode', 'spark_credits')
        .eq('compiled_prompt', compiledPrompt)
        .in('status', ['queued', 'rendering'])
        .gte('created_at', dupWindowIso);
      dupQuery = dbShotCardId
        ? dupQuery.eq('shot_card_id', dbShotCardId)
        : dupQuery.is('shot_card_id', null);

      const { data: existingDupRows, error: dupErr } = await dupQuery
        .order('created_at', { ascending: false })
        .limit(1);

      if (!dupErr && Array.isArray(existingDupRows) && existingDupRows.length > 0) {
        const existingTake = normalizeTakeRow(existingDupRows[0]);
        if (existingTake) {
          recentDispatches.set(idempotencyKey, {
            createdAt: nowMs,
            persistedToServer: true,
            take: existingTake,
          });
          return NextResponse.json({
            ok: true,
            idempotentReplay: true,
            persistedToServer: true,
            billingMode: 'spark_credits',
            sparkOutcome: 'held',
            sparkCreditsCharged: existingTake.spark_credits_charged ?? sparkCost.credits,
            take: existingTake,
          });
        }
      } else if (dupErr && !isMissingSchemaError(dupErr)) {
        console.warn('[api/forge/render] spark idempotency lookup warning:', dupErr.message);
      }
    }

    const rpcIdempotencyKey = callerIdempotencyKey
      ? idempotencyKey
      : `${idempotencyKey}:w${Math.floor(nowMs / IDEMPOTENCY_WINDOW_MS)}`;

    const reserve = await reserveSparkCreditsRpc({
      userId: auth.user.id,
      seriesId,
      shotCardId: dbShotCardId,
      idempotencyKey: rpcIdempotencyKey,
      engineSlug: managedEngine,
      modelVariant: sparkCost.normalizedVariant,
      resolution: sparkCost.normalizedResolution,
      durationSeconds: sparkCost.clampedDurationSeconds,
      credits: sparkCost.credits,
      wholesaleUsd: sparkCost.estimatedWholesaleUsd,
      maxConcurrent,
    });

    if (!reserve.ok) {
      if (reserve.schemaMissing || reserve.errorCode === 'admin_client_unavailable') {
        return NextResponse.json(
          {
            ok: false,
            code: 'spark_schema_pending',
            error: 'Spark Credits tables are not active yet.',
          },
          { status: 503 }
        );
      }
      if (reserve.errorCode === 'insufficient_credits') {
        return NextResponse.json(
          {
            ok: false,
            code: 'insufficient_spark_credits',
            error: 'Not enough Spark Credits for this render.',
            requiredCredits: sparkCost.credits,
            availableCredits: reserve.availableCredits,
          },
          { status: 402 }
        );
      }
      if (reserve.errorCode === 'max_concurrent_holds') {
        return NextResponse.json(
          {
            ok: false,
            code: 'max_concurrent_holds',
            error:
              'Too many Spark renders are already in flight. Wait for one to finish first.',
          },
          { status: 429, headers: { 'Retry-After': '5' } }
        );
      }
      if (reserve.errorCode === 'invalid_request') {
        return NextResponse.json(
          { ok: false, error: 'Invalid Spark Credits render request.' },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { ok: false, error: 'Unable to reserve Spark Credits for this render.' },
        { status: 500 }
      );
    }

    if (reserve.alreadyExisted) {
      const { data: replayRows, error: replayErr } = await auth.db
        .from('forge_shot_takes')
        .select('*')
        .eq('series_id', seriesId)
        .eq('spark_hold_id', reserve.holdId)
        .limit(1);

      if (!replayErr && Array.isArray(replayRows) && replayRows.length > 0) {
        const existingTake = normalizeTakeRow(replayRows[0]);
        if (existingTake) {
          recentDispatches.set(idempotencyKey, {
            createdAt: nowMs,
            persistedToServer: true,
            take: existingTake,
          });
          return NextResponse.json({
            ok: true,
            idempotentReplay: true,
            persistedToServer: true,
            billingMode: 'spark_credits',
            sparkOutcome: 'held',
            sparkCreditsCharged: existingTake.spark_credits_charged ?? sparkCost.credits,
            availableCredits: reserve.availableCredits,
            heldCredits: reserve.heldCredits,
            take: existingTake,
          });
        }
      }

      return NextResponse.json(
        {
          ok: false,
          code: 'idempotency_conflict',
          error:
            'A Spark render with this request key is already being processed or finished. Retry to start a new take.',
        },
        { status: 409 }
      );
    }

    const effectiveDialectWithLineage: Record<string, string> = {
      ...dialectPayload,
      ...(verifiedParentTakeId ? { _parentTakeId: verifiedParentTakeId } : {}),
      ...(effectiveEditMode !== 'fresh_generate' ? { _editMode: effectiveEditMode } : {}),
      ...(editInstruction ? { _editInstruction: editInstruction.slice(0, 1000) } : {}),
    };

    const sparkHasLockedA1 = Boolean(
    body.hasLockedA1Voice ??
      body.has_locked_a1_voice ??
      dialectPayload.hasLockedA1Voice === 'true'
  );
  const sparkIsMotionControl = Boolean(
    body.isMotionControl ??
      body.is_motion_control ??
      dialectPayload.isMotionControl === 'true'
  );
  const sparkSiteOrigin = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
  const sparkRunwareWebhookUrl =
    sparkSiteOrigin.startsWith('https://') && !sparkSiteOrigin.includes('localhost')
      ? `${sparkSiteOrigin}/api/webhooks/runware`
      : null;

  let dispatchResult: Awaited<ReturnType<typeof dispatchBifrostRender>>;
    try {
      dispatchResult = await dispatchBifrostRender({
        byokProvider: managedResolution.byokProvider,
        platformSlug,
        apiKey: managedResolution.apiKey,
        compiledPrompt,
        negativePrompt,
        aspectRatio,
        durationSeconds: sparkCost.clampedDurationSeconds,
        geminiResolution,
        seedanceOptions: {
          ...parsedSeedance.options,
          variant: effectiveVariant,
          resolution:
            managedEngine === 'seedance'
              ? (sparkCost.normalizedResolution as SeedanceResolution)
              : parsedSeedance.options.resolution,
          durationSeconds:
            managedEngine === 'seedance'
              ? sparkCost.clampedDurationSeconds >= 8
                ? 10
                : 5
              : parsedSeedance.options.durationSeconds,
          endpointId: managedResolution.providerConfig.endpointId,
          region: managedResolution.providerConfig.region,
        },
        providerConfig: managedResolution.providerConfig,
        firstFrameUrl,
        lastFrameUrl,
        dialectPayload: effectiveDialectWithLineage,
        ...(cortexNativeExtras ? { cortexNativeExtras } : {}),
        ...(previousInteractionId ? { previousInteractionId } : {}),
        editMode: effectiveEditMode,
        ...(editInstruction ? { editInstruction } : {}),
        ...(parentPreviewVideoUrl ? { parentPreviewVideoUrl } : {}),
        ...(referenceImageUrls.length > 0 ? { referenceImageUrls } : {}),
        ...(thinkingLevel ? { thinkingLevel } : {}),
        hasLockedA1Voice: sparkHasLockedA1,
        dialogueDeliveryMode: dbDialogueDeliveryMode ?? null,
        isMotionControl: sparkIsMotionControl,
        ...(managedResolution.byokProvider === 'runware' && sparkRunwareWebhookUrl
          ? { webhookURL: sparkRunwareWebhookUrl }
          : {}),
      });
    } catch (err) {
      const releaseRes = await releaseSparkHoldRpc(reserve.holdId, 'dispatch_failed');
      const safeMsg = redactSecrets(
        err instanceof Error ? err.message : 'Unable to start managed render.',
        [managedResolution.apiKey]
      );
      return NextResponse.json(
        {
          ok: false,
          error: safeMsg,
          sparkOutcome: 'refunded',
          sparkCreditsRefunded: releaseRes.creditsRefunded || sparkCost.credits,
          availableCredits: releaseRes.availableCredits,
        },
        { status: 502 }
      );
    }

    if (!dispatchResult.ok) {
      const releaseRes = await releaseSparkHoldRpc(reserve.holdId, 'dispatch_failed');
      return NextResponse.json(
        {
          ok: false,
          error: redactSecrets(dispatchResult.error, [managedResolution.apiKey]),
          normalizedError: dispatchResult.normalizedError,
          sparkOutcome: 'refunded',
          sparkCreditsRefunded: releaseRes.creditsRefunded || sparkCost.credits,
          availableCredits: releaseRes.availableCredits,
        },
        { status: dispatchResult.httpStatus }
      );
    }

    const now = new Date().toISOString();
    const persistedDialectPayload: Record<string, string> = {
      ...dispatchResult.effectiveDialectPayload,
      billingMode: 'spark_credits',
      byokProvider: managedResolution.byokProvider,
    };

    const buildSparkFallbackTake = (takeNumber: number): ForgeShotTake => ({
      id: `local-take-${crypto.randomUUID()}`,
      shot_card_id: shotCardIdRaw,
      series_id: seriesId,
      episode_plan_id: episodePlanIdRaw,
      take_number: takeNumber,
      platform_slug: platformSlug,
      execution_mode: 'byok_api',
      compiled_prompt: compiledPrompt,
      dialect_payload: persistedDialectPayload,
      provider_job_id: dispatchResult.providerJobId,
      provider_status_url: dispatchResult.providerStatusUrl,
      status: 'queued',
      preview_video_url: null,
      preview_expires_at: null,
      embed_provider: null,
      embed_external_id: null,
      duration_seconds: dispatchResult.effectiveDurationSeconds,
      estimated_cost_usd: dispatchResult.estimatedCostUsd,
      is_winning_take: false,
      selection_rationale: '',
      error_message: null,
      billing_mode: 'spark_credits',
      spark_credits_charged: sparkCost.credits,
      spark_hold_id: reserve.holdId,
      upstream_draft_id: upstreamDraftId,
      compiler_signature: compilerSignature,
      parent_take_id: verifiedParentTakeId,
      edit_mode: effectiveEditMode,
      edit_instruction: editInstruction,
      created_at: now,
      updated_at: now,
    });

    let maxQuery = auth.db
      .from('forge_shot_takes')
      .select('take_number')
      .eq('series_id', seriesId);
    maxQuery = dbShotCardId
      ? maxQuery.eq('shot_card_id', dbShotCardId)
      : maxQuery.is('shot_card_id', null);

    const { data: latestTakes, error: latestErr } = await maxQuery
      .order('take_number', { ascending: false })
      .limit(1);

    if (latestErr) {
      const releaseRes = await releaseSparkHoldRpc(
        reserve.holdId,
        'take_number_lookup_failed'
      );
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(latestErr, 'Unable to compute take number.'),
          sparkOutcome: 'refunded',
          sparkCreditsRefunded: releaseRes.creditsRefunded || sparkCost.credits,
          availableCredits: releaseRes.availableCredits,
        },
        { status: isMissingSchemaError(latestErr) ? 503 : 400 }
      );
    }

    const currentMax =
      Array.isArray(latestTakes) && latestTakes.length > 0
        ? Number((latestTakes[0] as { take_number: number }).take_number) || 0
        : 0;
    const nextTakeNumber = Math.min(50, Math.max(1, currentMax + 1));

    const sparkInsertBase = {
      shot_card_id: dbShotCardId,
      series_id: seriesId,
      episode_plan_id: dbEpisodePlanId,
      take_number: nextTakeNumber,
      platform_slug: platformSlug,
      execution_mode: 'byok_api' as const,
      compiled_prompt: compiledPrompt,
      dialect_payload: persistedDialectPayload,
      provider_job_id: dispatchResult.providerJobId,
      provider_status_url: dispatchResult.providerStatusUrl,
      status: 'queued' as const,
      duration_seconds: dispatchResult.effectiveDurationSeconds,
      estimated_cost_usd: dispatchResult.estimatedCostUsd,
      is_winning_take: false,
      selection_rationale: '',
      billing_mode: 'spark_credits' as const,
      spark_credits_charged: sparkCost.credits,
      spark_hold_id: reserve.holdId,
      updated_at: now,
    };

    let { data: insertedTake, error: insertErr } = await auth.db
      .from('forge_shot_takes')
      .insert({
        ...sparkInsertBase,
        ...(compilerSignature ? { compiler_signature: compilerSignature } : {}),
        ...(upstreamDraftId ? { upstream_draft_id: upstreamDraftId } : {}),
        parent_take_id: verifiedParentTakeId,
        edit_mode: effectiveEditMode,
        edit_instruction: editInstruction,
        ...(dispatchResult.providerMeta ? { provider_meta: dispatchResult.providerMeta } : {}),
      })
      .select('*')
      .single();

    if (insertErr && isMissingColumnError(insertErr)) {
      const pre0023Spark = await auth.db
        .from('forge_shot_takes')
        .insert({
          ...sparkInsertBase,
          ...(compilerSignature ? { compiler_signature: compilerSignature } : {}),
          ...(upstreamDraftId ? { upstream_draft_id: upstreamDraftId } : {}),
          parent_take_id: verifiedParentTakeId,
          edit_mode: effectiveEditMode,
          edit_instruction: editInstruction,
        })
        .select('*')
        .single();
      insertedTake = pre0023Spark.data;
      insertErr = pre0023Spark.error;
    }

    if (insertErr && isMissingColumnError(insertErr)) {
      const pre0018Spark = await auth.db
        .from('forge_shot_takes')
        .insert({
          ...sparkInsertBase,
          ...(compilerSignature ? { compiler_signature: compilerSignature } : {}),
          ...(upstreamDraftId ? { upstream_draft_id: upstreamDraftId } : {}),
        })
        .select('*')
        .single();
      insertedTake = pre0018Spark.data;
      insertErr = pre0018Spark.error;
    }

    if (insertErr && isMissingColumnError(insertErr)) {
      const retrySpark = await auth.db
        .from('forge_shot_takes')
        .insert(sparkInsertBase)
        .select('*')
        .single();
      insertedTake = retrySpark.data;
      insertErr = retrySpark.error;
    }

    if (insertErr) {
      const releaseRes = await releaseSparkHoldRpc(reserve.holdId, 'take_insert_failed');
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(
            insertErr,
            'Render started, but take logging failed.'
          ),
          sparkOutcome: 'refunded',
          sparkCreditsRefunded: releaseRes.creditsRefunded || sparkCost.credits,
          availableCredits: releaseRes.availableCredits,
        },
        { status: isMissingSchemaError(insertErr) ? 503 : 400 }
      );
    }

    const normalizedTake =
      normalizeTakeRow(insertedTake) ?? buildSparkFallbackTake(nextTakeNumber);
    recentDispatches.set(idempotencyKey, {
      createdAt: Date.now(),
      persistedToServer: true,
      take: normalizedTake,
    });

    await recordAppliedOdinRunesBestEffort(auth.user.id, appliedOdinRuneIds);

    return NextResponse.json(
      {
        ok: true,
        persistedToServer: true,
        migration0006Required: false,
        billingMode: 'spark_credits',
        sparkOutcome: 'held',
        sparkCreditsCharged: sparkCost.credits,
        availableCredits: reserve.availableCredits,
        heldCredits: reserve.heldCredits,
        take: normalizedTake,
      },
      { status: 201 }
    );
  }

  // =========================================================================
  // RAIL B: Personal BYOK Rendering (Lv. 2+ Artisan & Curators)
  // =========================================================================
  // Auto-resolve BYOK provider & credentials (direct vendor key first, fal.ai Hub fallback)
  const credentials = await resolveRenderCredentials({
    request,
    supabase: auth.supabase,
    userId: auth.user.id,
    platformSlug,
    explicitProviderRaw,
  });

  if (!credentials.byokProvider || !credentials.apiKey) {
    return NextResponse.json({ error: MISSING_KEY_MESSAGE }, { status: 400 });
  }
  const byokProvider: RenderCapableByokProvider = credentials.byokProvider;
  const apiKey = credentials.apiKey;

  if (byokProvider === 'gemini_veo' && !isValidGeminiApiKeyFormat(apiKey)) {
    return NextResponse.json(
      {
        error:
          'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
      },
      { status: 400 }
    );
  }

  const effectiveProviderConfig: ByokProviderConfig = {
    ...credentials.storedProviderConfig,
    ...requestProviderConfig,
  };

  // 15-second idempotent duplicate dispatch guard (in-memory + DB)
  const byokEffectiveResolution =
    platformSlug === 'seedance'
      ? (parsedSeedance.options.resolution ?? '720p')
      : geminiResolution;
  const byokEffectiveDuration =
    platformSlug === 'seedance'
      ? (parsedSeedance.options.durationSeconds ?? (durationSeconds >= 8 ? 10 : 5))
      : durationSeconds;

  const idempotencyKey = buildDispatchIdempotencyKey({
    billingMode: 'byok',
    userId: auth.user.id,
    seriesId,
    shotCardIdRaw,
    platformSlug,
    compiledPrompt,
    effectiveResolution: byokEffectiveResolution,
    effectiveDuration: byokEffectiveDuration,
    callerIdempotencyKey,
  });

  const cachedDispatch = recentDispatches.get(idempotencyKey);
  if (cachedDispatch && nowMs - cachedDispatch.createdAt < IDEMPOTENCY_WINDOW_MS) {
    return NextResponse.json({
      ok: true,
      idempotentReplay: true,
      persistedToServer: cachedDispatch.persistedToServer,
      take: cachedDispatch.take,
    });
  }

  if (!callerIdempotencyKey) {
    const dupWindowIso = new Date(nowMs - IDEMPOTENCY_WINDOW_MS).toISOString();
    let dupQuery = auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('series_id', seriesId)
      .eq('platform_slug', platformSlug)
      .eq('compiled_prompt', compiledPrompt)
      .in('status', ['queued', 'rendering'])
      .gte('created_at', dupWindowIso);
    dupQuery = dbShotCardId
      ? dupQuery.eq('shot_card_id', dbShotCardId)
      : dupQuery.is('shot_card_id', null);

    const { data: existingDupRows, error: dupErr } = await dupQuery
      .order('created_at', { ascending: false })
      .limit(1);

    if (!dupErr && Array.isArray(existingDupRows) && existingDupRows.length > 0) {
      const existingTake = normalizeTakeRow(existingDupRows[0]);
      if (existingTake) {
        recentDispatches.set(idempotencyKey, {
          createdAt: nowMs,
          persistedToServer: true,
          take: existingTake,
        });
        return NextResponse.json({
          ok: true,
          idempotentReplay: true,
          persistedToServer: true,
          take: existingTake,
        });
      }
    } else if (dupErr && !isMissingSchemaError(dupErr)) {
      console.warn('[api/forge/render] idempotency lookup warning:', dupErr.message);
    }
  }

  const hasLockedA1Voice = Boolean(
    body.hasLockedA1Voice ??
      body.has_locked_a1_voice ??
      dialectPayload.hasLockedA1Voice === 'true'
  );
  const isMotionControl = Boolean(
    body.isMotionControl ??
      body.is_motion_control ??
      dialectPayload.isMotionControl === 'true'
  );
  const explicitGenerateAudio =
    typeof body.generateAudio === 'boolean'
      ? body.generateAudio
      : typeof body.generate_audio === 'boolean'
        ? body.generate_audio
        : undefined;
  const resolvedDialogueDeliveryMode =
    optionalText(
      body.dialogueDeliveryMode ??
        body.dialogue_delivery_mode ??
        dialectPayload.dialogueDeliveryMode ??
        dbDialogueDeliveryMode,
      48
    ) ?? null;
  const siteOrigin = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
  const runwareWebhookUrl =
    siteOrigin.startsWith('https://') && !siteOrigin.includes('localhost')
      ? `${siteOrigin}/api/webhooks/runware`
      : null;

  const byokDialectWithLineage: Record<string, string> = {
    ...dialectPayload,
    ...(verifiedParentTakeId ? { _parentTakeId: verifiedParentTakeId } : {}),
    ...(effectiveEditMode !== 'fresh_generate' ? { _editMode: effectiveEditMode } : {}),
    ...(editInstruction ? { _editInstruction: editInstruction.slice(0, 1000) } : {}),
  };

  const dispatchResult = await dispatchBifrostRender({
    byokProvider,
    platformSlug,
    apiKey,
    compiledPrompt,
    negativePrompt,
    aspectRatio,
    durationSeconds,
    geminiResolution,
    seedanceOptions: parsedSeedance.options,
    providerConfig: effectiveProviderConfig,
    firstFrameUrl,
    lastFrameUrl,
    dialectPayload: byokDialectWithLineage,
    ...(cortexNativeExtras ? { cortexNativeExtras } : {}),
    ...(previousInteractionId ? { previousInteractionId } : {}),
    editMode: effectiveEditMode,
    ...(editInstruction ? { editInstruction } : {}),
    ...(parentPreviewVideoUrl ? { parentPreviewVideoUrl } : {}),
    ...(referenceImageUrls.length > 0 ? { referenceImageUrls } : {}),
    ...(thinkingLevel ? { thinkingLevel } : {}),
    hasLockedA1Voice,
    dialogueDeliveryMode: resolvedDialogueDeliveryMode,
    isMotionControl,
    ...(explicitGenerateAudio !== undefined ? { generateAudio: explicitGenerateAudio } : {}),
    ...(byokProvider === 'runware' && runwareWebhookUrl ? { webhookURL: runwareWebhookUrl } : {}),
  });

  if (!dispatchResult.ok) {
    return NextResponse.json(
      {
        error: dispatchResult.error,
        normalizedError: dispatchResult.normalizedError,
      },
      { status: dispatchResult.httpStatus }
    );
  }

  const now = new Date().toISOString();
  const { error: verifyErr } = await auth.supabase
    .from('maker_provider_connections')
    .update({ last_verified_at: now, updated_at: now })
    .eq('user_id', auth.user.id)
    .in('provider', [...getProviderLookupAliases(byokProvider)]);
  if (verifyErr && !isMissingSchemaError(verifyErr)) {
    console.warn('[api/forge/render] connection verify timestamp update warning:', verifyErr.message);
  }

  const buildSyntheticTake = (takeNumber: number): ForgeShotTake => ({
    id: `local-take-${crypto.randomUUID()}`,
    shot_card_id: shotCardIdRaw,
    series_id: seriesId,
    episode_plan_id: episodePlanIdRaw,
    take_number: takeNumber,
    platform_slug: platformSlug,
    execution_mode: 'byok_api',
    compiled_prompt: compiledPrompt,
    dialect_payload: dispatchResult.effectiveDialectPayload,
    provider_job_id: dispatchResult.providerJobId,
    provider_status_url: dispatchResult.providerStatusUrl,
    status: 'queued',
    preview_video_url: null,
    preview_expires_at: null,
    embed_provider: null,
    embed_external_id: null,
    duration_seconds: dispatchResult.effectiveDurationSeconds,
    estimated_cost_usd: dispatchResult.estimatedCostUsd,
    is_winning_take: false,
    selection_rationale: '',
    error_message: null,
    billing_mode: 'byok',
    spark_credits_charged: 0,
    spark_hold_id: null,
    upstream_draft_id: upstreamDraftId,
    compiler_signature: compilerSignature,
    parent_take_id: verifiedParentTakeId,
    edit_mode: effectiveEditMode,
    edit_instruction: editInstruction,
    created_at: now,
    updated_at: now,
  });

  // Determine next take_number and insert queued take row
  let maxQuery = auth.db
    .from('forge_shot_takes')
    .select('take_number')
    .eq('series_id', seriesId);
  maxQuery = dbShotCardId
    ? maxQuery.eq('shot_card_id', dbShotCardId)
    : maxQuery.is('shot_card_id', null);

  const { data: latestTakes, error: latestErr } = await maxQuery
    .order('take_number', { ascending: false })
    .limit(1);

  if (latestErr) {
    if (isMissingSchemaError(latestErr)) {
      const syntheticTake = buildSyntheticTake(1);
      recentDispatches.set(idempotencyKey, {
        createdAt: Date.now(),
        persistedToServer: false,
        take: syntheticTake,
      });
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        take: syntheticTake,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(latestErr, 'Unable to compute take number.') },
      { status: 400 }
    );
  }

  const currentMax =
    Array.isArray(latestTakes) && latestTakes.length > 0
      ? Number((latestTakes[0] as { take_number: number }).take_number) || 0
      : 0;
  const nextTakeNumber = Math.min(50, Math.max(1, currentMax + 1));

  const insertBasePayload = {
    shot_card_id: dbShotCardId,
    series_id: seriesId,
    episode_plan_id: dbEpisodePlanId,
    take_number: nextTakeNumber,
    platform_slug: platformSlug,
    execution_mode: 'byok_api' as const,
    compiled_prompt: compiledPrompt,
    dialect_payload: dispatchResult.effectiveDialectPayload,
    provider_job_id: dispatchResult.providerJobId,
    provider_status_url: dispatchResult.providerStatusUrl,
    status: 'queued' as const,
    duration_seconds: dispatchResult.effectiveDurationSeconds,
    estimated_cost_usd: dispatchResult.estimatedCostUsd,
    is_winning_take: false,
    selection_rationale: '',
    updated_at: now,
  };

  let { data: insertedTake, error: insertErr } = await auth.db
    .from('forge_shot_takes')
    .insert({
      ...insertBasePayload,
      billing_mode: 'byok',
      spark_credits_charged: 0,
      ...(compilerSignature ? { compiler_signature: compilerSignature } : {}),
      ...(upstreamDraftId ? { upstream_draft_id: upstreamDraftId } : {}),
      parent_take_id: verifiedParentTakeId,
      edit_mode: effectiveEditMode,
      edit_instruction: editInstruction,
      ...(dispatchResult.providerMeta ? { provider_meta: dispatchResult.providerMeta } : {}),
    })
    .select('*')
    .single();

  if (insertErr && isMissingColumnError(insertErr)) {
    const pre0023Retry = await auth.db
      .from('forge_shot_takes')
      .insert({
        ...insertBasePayload,
        billing_mode: 'byok',
        spark_credits_charged: 0,
        ...(compilerSignature ? { compiler_signature: compilerSignature } : {}),
        ...(upstreamDraftId ? { upstream_draft_id: upstreamDraftId } : {}),
        parent_take_id: verifiedParentTakeId,
        edit_mode: effectiveEditMode,
        edit_instruction: editInstruction,
      })
      .select('*')
      .single();
    insertedTake = pre0023Retry.data;
    insertErr = pre0023Retry.error;
  }

  if (insertErr && isMissingColumnError(insertErr)) {
    const pre0018Retry = await auth.db
      .from('forge_shot_takes')
      .insert({
        ...insertBasePayload,
        billing_mode: 'byok',
        spark_credits_charged: 0,
        ...(compilerSignature ? { compiler_signature: compilerSignature } : {}),
        ...(upstreamDraftId ? { upstream_draft_id: upstreamDraftId } : {}),
      })
      .select('*')
      .single();
    insertedTake = pre0018Retry.data;
    insertErr = pre0018Retry.error;
  }

  if (insertErr && isMissingColumnError(insertErr)) {
    const midRetry = await auth.db
      .from('forge_shot_takes')
      .insert({
        ...insertBasePayload,
        billing_mode: 'byok',
        spark_credits_charged: 0,
      })
      .select('*')
      .single();
    insertedTake = midRetry.data;
    insertErr = midRetry.error;
  }

  if (insertErr && isMissingColumnError(insertErr)) {
    const retryResult = await auth.db
      .from('forge_shot_takes')
      .insert(insertBasePayload)
      .select('*')
      .single();
    insertedTake = retryResult.data;
    insertErr = retryResult.error;
  }

  if (insertErr) {
    if (isMissingSchemaError(insertErr)) {
      const syntheticTake = buildSyntheticTake(nextTakeNumber);
      recentDispatches.set(idempotencyKey, {
        createdAt: Date.now(),
        persistedToServer: false,
        take: syntheticTake,
      });
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        take: syntheticTake,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(insertErr, 'Render started, but take logging failed.') },
      { status: 400 }
    );
  }

  const normalizedTake = normalizeTakeRow(insertedTake) ?? buildSyntheticTake(nextTakeNumber);
  recentDispatches.set(idempotencyKey, {
    createdAt: Date.now(),
    persistedToServer: true,
    take: normalizedTake,
  });

  await recordAppliedOdinRunesBestEffort(auth.user.id, appliedOdinRuneIds);

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0006Required: false,
      take: normalizedTake,
    },
    { status: 201 }
  );
}
