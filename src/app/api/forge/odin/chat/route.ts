import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  normalizeGeminiByokProviderAlias,
  validateGeminiMediaProxyTarget,
} from '@/lib/forge/gemini-omni-protocol';
import type { OdinShotDnaEntry } from '@/lib/forge/odin-cortex-adapters';
import {
  buildOdinCounselSystemPrompt,
  computeMemoryEngramSha256,
  filterRecalledMemoryEngrams,
  ODIN_COUNSEL_DEEP_MODEL_CHAIN,
  ODIN_COUNSEL_FAST_MODEL_CHAIN,
  ODIN_COUNSEL_MAX_REASONING_SUMMARY_CHARS,
  ODIN_COUNSEL_ROLLING_SUMMARY_TURN_THRESHOLD,
  runDeterministicOfflineOdinCounsel,
  selectOdinCounselComputeGear,
  validateAndSanitizeOdinCounselResponse,
} from '@/lib/forge/odin-counsel-engine';
import {
  findMatchingLearnedRunes,
  isSafeOdinCitationHttpsUrl,
  ODIN_MAX_INLINE_VIDEO_BYTES,
  quarantineAndSanitizeUntrustedText,
  validateOdinBenchmarkYoutubeUrl,
  type OdinAppliedRuneBadge,
  type OdinCitation,
  type OdinGoldenEvalReport,
  type OdinKnowledgeRune,
  type OdinMediumTag,
  type OdinRunePayloadV1,
  type OdinRuneScope,
  type OdinRuneStatus,
  type OdinRuneType,
} from '@/lib/forge/odin-directory-guardrails';
import {
  generateOdinEmbedding768,
  rankShotDnaLocally,
} from '@/lib/forge/odin-foundry-cartridge';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  normalizeEpisodePlanRow,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
  VALID_TEMPO_PACING,
} from '@/lib/forge/ownership';
import {
  calculateOdinCounselSparkCost,
  ODIN_COUNSEL_FREE_DAILY_TURNS,
} from '@/lib/forge/spark-credit-pricing';
import {
  releaseSparkHoldRpc,
  reserveSparkCreditsRpc,
  resolveManagedEngineKey,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeTempoPacing,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  OdinAgenticSubTool,
  OdinChatMessageRecord,
  OdinChatThreadRecord,
  OdinComputeOverrideMode,
  OdinComputeTelemetry,
  OdinCounselBillingMode,
  OdinCounselGetResponse,
  OdinCounselMediaAttachment,
  OdinCounselTurnResponse,
  OdinCounselWorkspaceAction,
  OdinCounselWorkspaceDigest,
  OdinEngramKind,
  OdinEngramStatus,
  OdinExecutedComputeGear,
  OdinMemoryConsentMode,
  OdinMemoryEngramRecord,
  OdinMemoryProposal,
  OdinRecalledContextSummary,
  OdinVoiceRegister,
} from '@/lib/types/phase21-odin-counsel.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const RETRYABLE_STATUSES = new Set<number>([404, 429, 503]);
const MAX_KEYFRAME_BYTES = 4 * 1024 * 1024;
const SAFE_VIDEO_MIME_RE = /^video\/[a-z0-9.+-]+$/i;
const SAFE_IMAGE_MIME_RE = /^image\/(?:png|jpeg|webp|gif)$/i;

const GENERAL_RATE_LIMIT_MAX = 20;
const RATE_LIMIT_MIN_WINDOW_MS = 60_000;
const DEEP_RATE_LIMIT_MIN_MAX = 8;
const DEEP_RATE_LIMIT_DAY_MAX = 40;
const RATE_LIMIT_DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_RATE_MAP_KEYS = 1000;

const VALID_VOICE_REGISTERS = new Set<OdinVoiceRegister>([
  'norse_showrunner',
  'chief_sakkan',
  'allfather_architect',
]);
const VALID_COMPUTE_OVERRIDES = new Set<OdinComputeOverrideMode>([
  'auto',
  'deep_think',
  'web_docs',
  'python_math',
]);
const VALID_CONSENT_MODES = new Set<OdinMemoryConsentMode>([
  'ask_every_time',
  'auto_with_undo',
  'off',
]);
const VALID_ENGRAM_KINDS = new Set<OdinEngramKind>([
  'taste_preference',
  'series_canon_fact',
  'workflow_habit',
  'correction_lesson',
]);
const VALID_ENGRAM_STATUSES = new Set<OdinEngramStatus>([
  'pending_consent',
  'active',
  'archived',
]);
const VALID_RUNE_TYPES = new Set<OdinRuneType>([
  'dialect_rule',
  'lint_heuristic',
  'cinematography_recipe',
  'take_autopsy_lesson',
]);
const VALID_MEDIUM_TAGS = new Set<OdinMediumTag>([
  '2d_anime',
  '2_5d_illustrated',
  '3d_cgi',
  'live_action_cinema',
  'archival_documentary',
  'all',
]);
const VALID_GEARS = new Set<OdinExecutedComputeGear>([
  'instant_reflex',
  'fast_flash',
  'deep_think',
  'agentic_tools_multimodal',
]);
const VALID_BILLING_MODES = new Set<OdinCounselBillingMode>([
  'byok',
  'spark_credits',
  'free_daily',
  'offline_reflex',
]);
const VALID_SOURCE_KINDS = new Set<OdinShotDnaEntry['sourceKind']>([
  'video_ingest',
  'doc_ingest',
  'chat_cartridge',
  'curated_seed',
]);

type GeminiMediaPart =
  | { inline_data: { mime_type: string; data: string } }
  | { file_data: { mime_type?: string; file_uri: string } };

type GeminiContentPart = GeminiMediaPart | { text: string };
type GeminiToolSpec =
  | { google_search: Record<string, never> }
  | { url_context: Record<string, never> }
  | { code_execution: Record<string, never> };

const generalRateTimestamps = new Map<string, number[]>();
const deepRateTimestamps = new Map<string, number[]>();
const freeDailyFallbackTimestamps = new Map<string, number[]>();

function pruneTimestampMap(map: Map<string, number[]>, cutoff: number): void {
  if (map.size <= MAX_RATE_MAP_KEYS) return;
  for (const [key, entries] of map.entries()) {
    const fresh = entries.filter((ts) => ts > cutoff);
    if (fresh.length === 0) {
      map.delete(key);
    } else {
      map.set(key, fresh);
    }
  }
}

function checkGeneralRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const minStart = now - RATE_LIMIT_MIN_WINDOW_MS;
  pruneTimestampMap(generalRateTimestamps, minStart);
  const entries = (generalRateTimestamps.get(userId) ?? []).filter((ts) => ts > minStart);
  if (entries.length >= GENERAL_RATE_LIMIT_MAX) {
    const oldest = entries[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_MIN_WINDOW_MS - now) / 1000));
    generalRateTimestamps.set(userId, entries);
    return { allowed: false, retryAfterSec };
  }
  entries.push(now);
  generalRateTimestamps.set(userId, entries);
  return { allowed: true, retryAfterSec: 0 };
}

function checkDeepRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSec: number;
  reason?: string;
} {
  const now = Date.now();
  const dayStart = now - RATE_LIMIT_DAY_WINDOW_MS;
  const minStart = now - RATE_LIMIT_MIN_WINDOW_MS;
  pruneTimestampMap(deepRateTimestamps, dayStart);
  const dayEntries = (deepRateTimestamps.get(userId) ?? []).filter((ts) => ts > dayStart);
  const minEntries = dayEntries.filter((ts) => ts > minStart);

  if (minEntries.length >= DEEP_RATE_LIMIT_MIN_MAX) {
    const oldest = minEntries[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_MIN_WINDOW_MS - now) / 1000));
    deepRateTimestamps.set(userId, dayEntries);
    return {
      allowed: false,
      retryAfterSec,
      reason: 'Deep Think & Agentic Tool rate limit reached (8 per minute). Please wait briefly.',
    };
  }
  if (dayEntries.length >= DEEP_RATE_LIMIT_DAY_MAX) {
    const oldest = dayEntries[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_DAY_WINDOW_MS - now) / 1000));
    deepRateTimestamps.set(userId, dayEntries);
    return {
      allowed: false,
      retryAfterSec,
      reason: 'Daily Deep Think & Agentic Tool quota reached (40 per 24h). Try again tomorrow.',
    };
  }
  dayEntries.push(now);
  deepRateTimestamps.set(userId, dayEntries);
  return { allowed: true, retryAfterSec: 0 };
}

function getFallbackFreeDailyUsedCount(userId: string): number {
  const cutoff = Date.now() - RATE_LIMIT_DAY_WINDOW_MS;
  pruneTimestampMap(freeDailyFallbackTimestamps, cutoff);
  const entries = (freeDailyFallbackTimestamps.get(userId) ?? []).filter((ts) => ts > cutoff);
  freeDailyFallbackTimestamps.set(userId, entries);
  return entries.length;
}

function recordFallbackFreeDailyTurn(userId: string): void {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_DAY_WINDOW_MS;
  pruneTimestampMap(freeDailyFallbackTimestamps, cutoff);
  const entries = (freeDailyFallbackTimestamps.get(userId) ?? []).filter((ts) => ts > cutoff);
  entries.push(now);
  freeDailyFallbackTimestamps.set(userId, entries);
}

function isSafeCounselMediaHttpsUrl(rawUrl: string): boolean {
  if (!isSafeOdinCitationHttpsUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host.includes(':') &&
      (/^fe[89ab][0-9a-f]?:/i.test(host) ||
        host.startsWith('fc') ||
        host.startsWith('fd') ||
        host === '::1' ||
        host === '::' ||
        host.startsWith('::ffff:'))
    ) {
      return false;
    }
    return true;
  } catch (err) {
    void err;
    return false;
  }
}

function isGeminiFilesUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com' &&
      parsed.pathname.startsWith('/v1beta/files/')
    );
  } catch (err) {
    void err;
    return false;
  }
}

function toCanonicalGeminiFileUri(validatedDownloadUri: string): string | null {
  try {
    const parsed = new URL(validatedDownloadUri);
    if (parsed.hostname.toLowerCase() !== 'generativelanguage.googleapis.com') {
      return null;
    }
    const cleanPath = parsed.pathname.replace(/:download$/, '');
    if (!/^\/v1beta\/files\/[A-Za-z0-9._-]+$/.test(cleanPath)) {
      return null;
    }
    return `${parsed.origin}${cleanPath}`;
  } catch (err) {
    console.warn('[api/forge/odin/chat] unable to canonicalize Gemini file URI:', err);
    return null;
  }
}

function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.byteLength < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'image/gif';
  return null;
}

async function readResponseBytesWithLimit(res: Response, maxBytes: number): Promise<Buffer | null> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) return null;
  }
  if (!res.body) {
    const ab = await res.arrayBuffer();
    return ab.byteLength <= maxBytes ? Buffer.from(ab) : null;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch((cancelErr: unknown) => {
          console.warn('[api/forge/odin/chat] stream cancel warning:', cancelErr);
        });
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

async function resolveStoredByokGeminiKey(
  supabase: SupabaseClient,
  userId: string
): Promise<string | null> {
  if (!isCloudEncryptionConfigured()) return null;
  const { data, error } = await supabase
    .from('maker_provider_connections')
    .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
    .eq('user_id', userId)
    .in('provider', [...getProviderLookupAliases('gemini_veo')])
    .eq('storage_mode', 'encrypted_cloud')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1);

  if (error) {
    if (!isMissingSchemaError(error) && !isMissingColumnError(error)) {
      console.warn('[api/forge/odin/chat] stored Gemini key lookup warning:', error.message);
    }
    return null;
  }
  const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
  if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') return null;

  try {
    const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
    return isValidGeminiApiKeyFormat(decrypted) ? decrypted : null;
  } catch (err) {
    console.warn(
      '[api/forge/odin/chat] failed to decrypt stored Gemini key:',
      redactSecrets(err instanceof Error ? err.message : 'decrypt error')
    );
    return null;
  }
}

function scrubText(raw: string, maxLen: number): string {
  return quarantineAndSanitizeUntrustedText(raw, { stripUrls: true }).sanitizedText.slice(0, maxLen);
}

function formatPgVector(vec: number[] | null): string | null {
  if (!vec || vec.length !== 768) return null;
  return `[${vec.map((n) => (Number.isFinite(n) ? n.toFixed(6) : '0')).join(',')}]`;
}

function normalizeThreadRow(raw: unknown): OdinChatThreadRecord | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.user_id !== 'string') return null;
  const now = new Date().toISOString();
  const voiceRaw = trimText(raw.voice_register, 40) as OdinVoiceRegister;
  const consentRaw = trimText(raw.memory_consent_mode, 40) as OdinMemoryConsentMode;
  const computeRaw = trimText(raw.default_compute_mode, 40) as OdinComputeOverrideMode;
  return {
    id: raw.id,
    user_id: raw.user_id,
    series_id: typeof raw.series_id === 'string' ? raw.series_id : null,
    episode_plan_id: typeof raw.episode_plan_id === 'string' ? raw.episode_plan_id : null,
    title: trimText(raw.title, 120) || 'Director Counsel',
    rolling_summary: typeof raw.rolling_summary === 'string' ? raw.rolling_summary : null,
    voice_register: VALID_VOICE_REGISTERS.has(voiceRaw) ? voiceRaw : 'norse_showrunner',
    memory_consent_mode: VALID_CONSENT_MODES.has(consentRaw) ? consentRaw : 'ask_every_time',
    default_compute_mode: VALID_COMPUTE_OVERRIDES.has(computeRaw) ? computeRaw : 'auto',
    message_count: clampNumber(raw.message_count, 0, 1_000_000, 0),
    last_message_at: typeof raw.last_message_at === 'string' ? raw.last_message_at : now,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : now,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : now,
  };
}

function normalizeMessageRow(raw: unknown): OdinChatMessageRecord | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.thread_id !== 'string') return null;
  const now = new Date().toISOString();
  const gearRaw = trimText(raw.compute_gear_used, 40) as OdinExecutedComputeGear;
  const billingRaw = trimText(raw.billing_mode, 40) as OdinCounselBillingMode;
  const telRaw = isRecord(raw.compute_telemetry_json) ? raw.compute_telemetry_json : {};
  const recalledRaw = isRecord(raw.recalled_context_json) ? raw.recalled_context_json : {};

  const computeTelemetry: OdinComputeTelemetry = {
    gear: VALID_GEARS.has(telRaw.gear as OdinExecutedComputeGear)
      ? (telRaw.gear as OdinExecutedComputeGear)
      : VALID_GEARS.has(gearRaw)
        ? gearRaw
        : 'fast_flash',
    subToolsUsed: Array.isArray(telRaw.subToolsUsed)
      ? (telRaw.subToolsUsed.filter((s): s is OdinAgenticSubTool => typeof s === 'string'))
      : [],
    modelUsed: trimText(telRaw.modelUsed ?? raw.model_used, 120) || 'odin-counsel',
    ...(typeof telRaw.reasoningSummary === 'string' ? { reasoningSummary: telRaw.reasoningSummary } : {}),
    ...(typeof telRaw.pythonCodeSnippet === 'string' ? { pythonCodeSnippet: telRaw.pythonCodeSnippet } : {}),
    ...(typeof telRaw.pythonResultSummary === 'string' ? { pythonResultSummary: telRaw.pythonResultSummary } : {}),
    ...(Array.isArray(telRaw.citations)
      ? {
          citations: telRaw.citations
            .filter((c): c is Record<string, unknown> => isRecord(c) && typeof c.uri === 'string' && isSafeOdinCitationHttpsUrl(c.uri))
            .map((c) => ({ title: trimText(c.title, 120) || 'Grounded Source', uri: String(c.uri).trim() })),
        }
      : {}),
    ...(typeof telRaw.shortCircuitReason === 'string' ? { shortCircuitReason: telRaw.shortCircuitReason } : {}),
  };

  const recalledContext: OdinRecalledContextSummary = {
    shotDnaTitles: Array.isArray(recalledRaw.shotDnaTitles)
      ? recalledRaw.shotDnaTitles.filter((x): x is string => typeof x === 'string')
      : [],
    runeTitles: Array.isArray(recalledRaw.runeTitles)
      ? recalledRaw.runeTitles.filter((x): x is string => typeof x === 'string')
      : [],
    memorySummaries: Array.isArray(recalledRaw.memorySummaries)
      ? recalledRaw.memorySummaries.filter((x): x is string => typeof x === 'string')
      : [],
    crownRigRates: Array.isArray(recalledRaw.crownRigRates)
      ? recalledRaw.crownRigRates
          .filter((r): r is Record<string, unknown> => isRecord(r) && typeof r.motionBlueprintSlug === 'string')
          .map((r) => ({
            motionBlueprintSlug: String(r.motionBlueprintSlug),
            wins: clampNumber(r.wins, 0, 1_000_000, 0),
            sampleCount: clampNumber(r.sampleCount, 0, 1_000_000, 0),
          }))
      : [],
  };

  return {
    id: raw.id,
    thread_id: raw.thread_id,
    user_id: typeof raw.user_id === 'string' ? raw.user_id : '',
    role: raw.role === 'assistant' ? 'assistant' : 'user',
    content: typeof raw.content === 'string' ? raw.content : '',
    focused_shot_id: typeof raw.focused_shot_id === 'string' ? raw.focused_shot_id : null,
    focused_take_id: typeof raw.focused_take_id === 'string' ? raw.focused_take_id : null,
    compute_gear_used: VALID_GEARS.has(gearRaw) ? gearRaw : 'fast_flash',
    compute_telemetry_json: computeTelemetry,
    action_proposals_json: Array.isArray(raw.action_proposals_json)
      ? (raw.action_proposals_json as OdinCounselWorkspaceAction[])
      : [],
    memory_proposals_json: Array.isArray(raw.memory_proposals_json)
      ? (raw.memory_proposals_json as OdinMemoryProposal[])
      : [],
    recalled_context_json: recalledContext,
    billing_mode: VALID_BILLING_MODES.has(billingRaw) ? billingRaw : 'byok',
    spark_credits_charged: clampNumber(raw.spark_credits_charged, 0, 1000, 0),
    model_used: typeof raw.model_used === 'string' ? raw.model_used : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : now,
  };
}

function normalizeEngramRow(raw: unknown): OdinMemoryEngramRecord | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.user_id !== 'string') return null;
  const now = new Date().toISOString();
  const kindRaw = trimText(raw.engram_kind, 40) as OdinEngramKind;
  const statusRaw = trimText(raw.status, 32) as OdinEngramStatus;
  return {
    id: raw.id,
    user_id: raw.user_id,
    series_id: typeof raw.series_id === 'string' ? raw.series_id : null,
    engram_kind: VALID_ENGRAM_KINDS.has(kindRaw) ? kindRaw : 'taste_preference',
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    trigger_tags: Array.isArray(raw.trigger_tags)
      ? raw.trigger_tags.filter((t): t is string => typeof t === 'string')
      : [],
    source_message_id: typeof raw.source_message_id === 'string' ? raw.source_message_id : null,
    confidence_score: clampNumber(raw.confidence_score, 0, 1, 0.9, 2),
    applied_count: clampNumber(raw.applied_count, 0, 1_000_000, 0),
    status: VALID_ENGRAM_STATUSES.has(statusRaw) ? statusRaw : 'pending_consent',
    sha256_hash: trimText(raw.sha256_hash, 128),
    created_at: typeof raw.created_at === 'string' ? raw.created_at : now,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : now,
  };
}

function normalizeShotDnaRow(raw: unknown): OdinShotDnaEntry | null {
  if (!isRecord(raw)) return null;
  const slug = trimText(raw.slug, 80);
  const title = trimText(raw.title, 120);
  if (!slug || !title) return null;
  const sourceKindRaw = trimText(raw.source_kind, 32) as OdinShotDnaEntry['sourceKind'];
  const tempoRaw = trimText(raw.tempo_pacing, 32) as ForgeTempoPacing;
  return {
    id: typeof raw.id === 'string' ? raw.id : undefined,
    slug,
    title,
    sourceKind: VALID_SOURCE_KINDS.has(sourceKindRaw) ? sourceKindRaw : 'chat_cartridge',
    sourceLabel: typeof raw.source_label === 'string' ? raw.source_label : null,
    sourceUrl:
      typeof raw.source_url === 'string' && isSafeOdinCitationHttpsUrl(raw.source_url)
        ? raw.source_url
        : null,
    mediumTag: trimText(raw.medium_tag, 40) || 'all',
    aspectRatio: trimText(raw.aspect_ratio, 16) || 'all',
    shotType: trimText(raw.shot_type, 32) || 'medium',
    cameraMotion: trimText(raw.camera_motion, 32) || 'static',
    tempoPacing: VALID_TEMPO_PACING.has(tempoRaw) ? tempoRaw : 'balanced',
    dnaSummary: trimText(raw.dna_summary, 600),
    cameraBlockingRule: trimText(raw.camera_blocking_rule, 400),
    lightingGradeRule: typeof raw.lighting_grade_rule === 'string' ? raw.lighting_grade_rule : null,
    audioLayeringRule: typeof raw.audio_layering_rule === 'string' ? raw.audio_layering_rule : null,
    antiFailureGuardrails: Array.isArray(raw.anti_failure_guardrails)
      ? raw.anti_failure_guardrails.filter((g): g is string => typeof g === 'string')
      : [],
    enginePayloadTemplates: isRecord(raw.engine_payload_templates) ? raw.engine_payload_templates : {},
    motionBlueprintSlug: typeof raw.motion_blueprint_slug === 'string' ? raw.motion_blueprint_slug : null,
    winCount: clampNumber(raw.win_count, 0, 1_000_000, 0),
    sampleCount: clampNumber(raw.sample_count, 0, 1_000_000, 0),
    status: 'active',
    sha256Hash: trimText(raw.sha256_hash, 128),
  };
}

function normalizeRuneDbRow(raw: unknown): OdinKnowledgeRune | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null;
  const now = new Date().toISOString();
  const sourceCitations: OdinCitation[] = [];
  if (Array.isArray(raw.source_citations)) {
    for (const item of raw.source_citations) {
      if (isRecord(item) && typeof item.uri === 'string' && isSafeOdinCitationHttpsUrl(item.uri)) {
        sourceCitations.push({
          title: trimText(item.title, 120) || 'Grounded Source',
          uri: item.uri.trim(),
        });
      }
    }
  }
  return {
    id: raw.id,
    scope: (raw.scope as OdinRuneScope) ?? 'series',
    status: (raw.status as OdinRuneStatus) ?? 'quarantined',
    owner_user_id: typeof raw.owner_user_id === 'string' ? raw.owner_user_id : null,
    series_id: typeof raw.series_id === 'string' ? raw.series_id : null,
    rune_type: VALID_RUNE_TYPES.has(raw.rune_type as OdinRuneType)
      ? (raw.rune_type as OdinRuneType)
      : 'dialect_rule',
    slug: trimText(raw.slug, 80) || 'odin-rune',
    title: trimText(raw.title, 90) || 'Odin Rune',
    target_engine: trimText(raw.target_engine, 40) || 'all',
    medium_tags: Array.isArray(raw.medium_tags)
      ? raw.medium_tags.filter(
          (m): m is OdinMediumTag => typeof m === 'string' && VALID_MEDIUM_TAGS.has(m as OdinMediumTag)
        )
      : [],
    aspect_ratios: Array.isArray(raw.aspect_ratios)
      ? raw.aspect_ratios.filter((r): r is string => typeof r === 'string')
      : [],
    rule_payload: isRecord(raw.rule_payload) ? (raw.rule_payload as OdinRunePayloadV1) : {},
    source_citations: sourceCitations,
    evidence_take_id: typeof raw.evidence_take_id === 'string' ? raw.evidence_take_id : null,
    golden_eval_passed: Boolean(raw.golden_eval_passed),
    golden_eval_report: isRecord(raw.golden_eval_report)
      ? (raw.golden_eval_report as unknown as OdinGoldenEvalReport)
      : {
          passed: false,
          passedCount: 0,
          totalCount: 10,
          sampleBeforePrompt: '',
          sampleAfterPrompt: '',
          failureReasons: [],
        },
    quarantine_reason: typeof raw.quarantine_reason === 'string' ? raw.quarantine_reason : null,
    applied_count: clampNumber(raw.applied_count, 0, 1_000_000, 0),
    crowned_count: clampNumber(raw.crowned_count, 0, 1_000_000, 0),
    version: clampNumber(raw.version, 1, 100_000, 1),
    sha256_hash: trimText(raw.sha256_hash, 128),
    promoted_from_series_id:
      typeof raw.promoted_from_series_id === 'string' ? raw.promoted_from_series_id : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : now,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : now,
  };
}

function inferMediumTag(genres: ReadonlyArray<string>, rawHint?: unknown): Exclude<OdinMediumTag, 'all'> {
  if (
    typeof rawHint === 'string' &&
    rawHint !== 'all' &&
    VALID_MEDIUM_TAGS.has(rawHint as OdinMediumTag)
  ) {
    return rawHint as Exclude<OdinMediumTag, 'all'>;
  }
  const joined = genres.join(' ').toLowerCase();
  if (/anime|sakuga|2d/.test(joined)) return '2d_anime';
  if (/2\.5d|illustrat|painterly/.test(joined)) return '2_5d_illustrated';
  if (/3d|cgi|unreal|pixar/.test(joined)) return '3d_cgi';
  if (/documentary|archival/.test(joined)) return 'archival_documentary';
  return 'live_action_cinema';
}

function sanitizeAttachment(raw: unknown): OdinCounselMediaAttachment | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind;
  if (kind !== 'keyframe' && kind !== 'take_video' && kind !== 'youtube_url') return null;
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!url) return null;
  return {
    kind,
    label: scrubText(trimText(raw.label, 80), 80) || 'Attachment',
    url,
    shotId: typeof raw.shotId === 'string' && UUID_RE.test(raw.shotId.trim()) ? raw.shotId.trim() : null,
    takeId: typeof raw.takeId === 'string' && UUID_RE.test(raw.takeId.trim()) ? raw.takeId.trim() : null,
  };
}

function sanitizeWorkspaceDigest(raw: unknown): OdinCounselWorkspaceDigest | null {
  if (!isRecord(raw)) return null;
  const seriesGenres = Array.isArray(raw.seriesGenres)
    ? raw.seriesGenres.filter((g): g is string => typeof g === 'string').slice(0, 12)
    : [];
  const mediumTag = inferMediumTag(seriesGenres, raw.mediumTag);
  const shotCards = Array.isArray(raw.shotCards)
    ? raw.shotCards
        .slice(0, 60)
        .map((s) => normalizeShotCardRow(s))
        .filter((s): s is ForgeShotCard => s !== null)
    : [];
  const worldAssets = Array.isArray(raw.worldAssets)
    ? raw.worldAssets
        .slice(0, 40)
        .map((a) => normalizeWorldAssetRow(a))
        .filter((a): a is ForgeWorldAsset => a !== null)
    : [];
  const activeEpisodePlan = raw.activeEpisodePlan
    ? normalizeEpisodePlanRow(raw.activeEpisodePlan)
    : null;
  return {
    seriesTitle: scrubText(trimText(raw.seriesTitle, 140), 140) || 'Series',
    seriesGenres,
    mediumTag,
    defaultAspectRatio: trimText(raw.defaultAspectRatio, 16) || '16:9',
    activeEpisodePlan,
    shotCards,
    worldAssets,
    takes: [],
  };
}

function formatWorkspaceSnapshotForPrompt(input: {
  seriesTitle: string;
  seriesGenres: ReadonlyArray<string>;
  mediumTag: string;
  activeEpisodePlan: ForgeEpisodePlan | null;
  shotCards: ReadonlyArray<ForgeShotCard>;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  focusedShotId: string | null;
  focusedTakeId: string | null;
  localHistory: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;
}): string {
  const focusedShot = input.focusedShotId
    ? input.shotCards.find((s) => s.id === input.focusedShotId) ?? null
    : null;
  const lines: string[] = [
    `Series: ${scrubText(input.seriesTitle, 100)} (${input.mediumTag}; genres: ${input.seriesGenres.slice(0, 6).join(', ') || 'unspecified'})`,
  ];
  if (input.activeEpisodePlan) {
    lines.push(
      `Episode Plan: id=${input.activeEpisodePlan.id}, S${input.activeEpisodePlan.season_number}E${input.activeEpisodePlan.episode_number} "${scrubText(input.activeEpisodePlan.title, 80)}"`
    );
  }
  if (focusedShot) {
    lines.push(
      `Focused Shot: id=${focusedShot.id}, Sh.${focusedShot.shot_number}, type=${focusedShot.shot_type}, motion=${focusedShot.camera_motion}, dur=${focusedShot.duration_seconds}s, model=${focusedShot.target_model}, delivery=${focusedShot.dialogue_delivery_mode ?? 'lip_sync'}, blueprint=${focusedShot.motion_blueprint_slug ?? 'none'}, prompt="${scrubText(focusedShot.visual_prompt, 240)}"`
    );
  }
  if (input.focusedTakeId) {
    lines.push(`Focused Take ID: ${input.focusedTakeId}`);
  }
  if (input.shotCards.length > 0) {
    lines.push(
      `Shot List (${input.shotCards.length} total, showing up to 10):\n${input.shotCards
        .slice(0, 10)
        .map(
          (s) =>
            `- [${s.id}] Sh.${s.shot_number} ${s.shot_type} ${s.duration_seconds}s (${s.target_model}, ${s.camera_motion}, ${s.dialogue_delivery_mode ?? 'lip_sync'}): ${scrubText(s.visual_prompt, 90)}`
        )
        .join('\n')}`
    );
  }
  if (input.worldAssets.length > 0) {
    lines.push(
      `World Assets (${input.worldAssets.length} total, up to 10):\n${input.worldAssets
        .slice(0, 10)
        .map((a) => `- [${a.id}] ${a.asset_type}: ${scrubText(a.name, 60)}`)
        .join('\n')}`
    );
  }
  if (input.localHistory.length > 0) {
    lines.push(
      `Recent Conversation Context:\n${input.localHistory
        .slice(-6)
        .map((h) => `${h.role === 'assistant' ? 'Odin' : 'Maker'}: ${scrubText(h.content, 240)}`)
        .join('\n')}`
    );
  }
  return quarantineAndSanitizeUntrustedText(lines.join('\n'), { stripUrls: false }).sanitizedText.slice(0, 4200);
}

function extractCitationsFromCandidate(candidate: Record<string, unknown>): OdinCitation[] {
  const citations: OdinCitation[] = [];
  const seen = new Set<string>();
  const push = (rawUri: unknown, rawTitle: unknown) => {
    if (citations.length >= 10 || typeof rawUri !== 'string') return;
    const uri = rawUri.trim();
    if (!uri || !isSafeOdinCitationHttpsUrl(uri)) return;
    const dedupKey = uri.replace(/\/+$/, '').toLowerCase();
    if (seen.has(dedupKey)) return;
    seen.add(dedupKey);
    const title = scrubText(typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle : uri, 120) || 'Grounded Source';
    citations.push({ title, uri });
  };

  const gMeta = isRecord(candidate.groundingMetadata) ? candidate.groundingMetadata : null;
  if (gMeta) {
    const chunks = Array.isArray(gMeta.groundingChunks) ? gMeta.groundingChunks : [];
    for (const chunk of chunks) {
      if (!isRecord(chunk)) continue;
      if (isRecord(chunk.web)) {
        push(chunk.web.uri, chunk.web.title);
      } else if (isRecord(chunk.retrievedContext)) {
        push(chunk.retrievedContext.uri, chunk.retrievedContext.title);
      }
    }
    const supports = Array.isArray(gMeta.groundingSupports) ? gMeta.groundingSupports : [];
    for (const support of supports) {
      if (!isRecord(support)) continue;
      if (typeof support.uri === 'string') push(support.uri, support.title);
      else if (typeof support.sourceUri === 'string') push(support.sourceUri, support.title);
    }
  }

  const uMeta = isRecord(candidate.urlContextMetadata) ? candidate.urlContextMetadata : null;
  if (uMeta) {
    const urlItems = Array.isArray(uMeta.urlMetadata)
      ? uMeta.urlMetadata
      : Array.isArray(uMeta.url_metadata)
        ? uMeta.url_metadata
        : [];
    for (const item of urlItems) {
      if (!isRecord(item)) continue;
      const uri = item.retrievedUrl ?? item.retrieved_url ?? item.url ?? item.uri;
      push(uri, item.title ?? uri);
    }
  }

  return citations;
}

function extractPartsTelemetry(parts: ReadonlyArray<unknown>): {
  text: string;
  thoughtSummary: string | null;
  pythonCodeSnippet: string | null;
  pythonResultSummary: string | null;
} {
  const normalTexts: string[] = [];
  const thoughtTexts: string[] = [];
  const codeSnippets: string[] = [];
  const execResults: string[] = [];

  for (const part of parts) {
    if (!isRecord(part)) continue;
    if (part.thought === true && typeof part.text === 'string' && part.text.trim()) {
      thoughtTexts.push(part.text.trim());
      continue;
    }
    if (typeof part.text === 'string' && part.text.trim()) {
      normalTexts.push(part.text.trim());
    }
    if (isRecord(part.executableCode) && typeof part.executableCode.code === 'string') {
      codeSnippets.push(part.executableCode.code.trim());
    }
    if (isRecord(part.codeExecutionResult) && typeof part.codeExecutionResult.output === 'string') {
      execResults.push(part.codeExecutionResult.output.trim());
    }
  }

  const rawThought = thoughtTexts.join(' ').trim();
  const thoughtSummary = rawThought
    ? scrubText(rawThought, ODIN_COUNSEL_MAX_REASONING_SUMMARY_CHARS)
    : null;
  const rawCode = codeSnippets.join('\n').trim();
  const pythonCodeSnippet = rawCode ? rawCode.slice(0, 1200) : null;
  const rawResult = execResults.join('\n').trim();
  const pythonResultSummary = rawResult ? scrubText(rawResult, 600) : null;

  return {
    text: normalTexts.join('\n').trim(),
    thoughtSummary,
    pythonCodeSnippet,
    pythonResultSummary,
  };
}

async function acquireAttachmentMediaParts(params: {
  attachment: OdinCounselMediaAttachment;
  authDb: SupabaseClient;
  seriesId: string;
  counselApiKey: string;
  byokKey: string | null;
  managedApiKey: string | null;
}): Promise<{ ok: true; parts: GeminiMediaPart[] } | { ok: false; error: string }> {
  const { attachment, authDb, seriesId, counselApiKey, byokKey, managedApiKey } = params;

  if (attachment.kind === 'youtube_url') {
    const validYt = validateOdinBenchmarkYoutubeUrl(attachment.url);
    if (!validYt) {
      return {
        ok: false,
        error: 'Invalid YouTube URL. Only standard https://youtube.com/watch?v=... or https://youtu.be/... links are permitted.',
      };
    }
    return { ok: true, parts: [{ file_data: { file_uri: validYt } }] };
  }

  if (attachment.kind === 'keyframe') {
    if (!isSafeCounselMediaHttpsUrl(attachment.url)) {
      return {
        ok: false,
        error: 'Keyframe URL failed public HTTPS / SSRF safety verification.',
      };
    }
    try {
      const res = await fetch(attachment.url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        return { ok: false, error: `Unable to fetch keyframe image (HTTP ${res.status}).` };
      }
      const rawContentType = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
      if (
        rawContentType &&
        !SAFE_IMAGE_MIME_RE.test(rawContentType) &&
        rawContentType !== 'application/octet-stream'
      ) {
        return { ok: false, error: 'Keyframe URL did not return a PNG, JPEG, WebP, or GIF image.' };
      }
      const buf = await readResponseBytesWithLimit(res, MAX_KEYFRAME_BYTES);
      if (!buf || buf.byteLength === 0) {
        return { ok: false, error: 'Keyframe image is empty or exceeds the 4 MB limit.' };
      }
      const sniffedMime = detectImageMimeFromMagicBytes(buf);
      if (!sniffedMime) {
        return { ok: false, error: 'Keyframe image failed binary format verification.' };
      }
      return {
        ok: true,
        parts: [
          {
            inline_data: {
              mime_type: sniffedMime,
              data: buf.toString('base64'),
            },
          },
        ],
      };
    } catch (err) {
      console.warn(
        '[api/forge/odin/chat] keyframe fetch failed:',
        redactSecrets(err instanceof Error ? err.message : 'fetch error')
      );
      return { ok: false, error: 'Unable to download the attached keyframe image.' };
    }
  }

  // take_video: verify takeId ownership if supplied
  let takeBillingMode = '';
  let resolvedUrl = attachment.url;
  if (attachment.takeId && UUID_RE.test(attachment.takeId)) {
    const { data: takeRow, error: takeErr } = await authDb
      .from('forge_shot_takes')
      .select('id, preview_video_url, billing_mode, embed_provider, embed_external_id')
      .eq('id', attachment.takeId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (takeErr || !isRecord(takeRow)) {
      return { ok: false, error: 'Attached take was not found in this series.' };
    }
    takeBillingMode = trimText(takeRow.billing_mode, 32);
    if (typeof takeRow.preview_video_url === 'string' && takeRow.preview_video_url.trim()) {
      resolvedUrl = takeRow.preview_video_url.trim();
    } else if (
      takeRow.embed_provider === 'youtube' &&
      typeof takeRow.embed_external_id === 'string' &&
      /^[A-Za-z0-9_-]{11}$/.test(takeRow.embed_external_id.trim())
    ) {
      const ytUrl = validateOdinBenchmarkYoutubeUrl(
        `https://www.youtube.com/watch?v=${takeRow.embed_external_id.trim()}`
      );
      if (ytUrl) return { ok: true, parts: [{ file_data: { file_uri: ytUrl } }] };
    }
  }

  if (isGeminiFilesUrl(resolvedUrl)) {
    try {
      const target = validateGeminiMediaProxyTarget({ mediaUri: resolvedUrl });
      const fetchKey =
        takeBillingMode === 'spark_credits' && managedApiKey
          ? managedApiKey
          : takeBillingMode !== 'spark_credits' && byokKey
            ? byokKey
            : counselApiKey;
      if (fetchKey === counselApiKey) {
        const cleanUri = toCanonicalGeminiFileUri(target.url);
        if (cleanUri) {
          return { ok: true, parts: [{ file_data: { mime_type: 'video/mp4', file_uri: cleanUri } }] };
        }
      }
      const res = await fetch(target.url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { 'x-goog-api-key': fetchKey },
      });
      if (!res.ok) {
        return { ok: false, error: `Unable to load Gemini take video clip (HTTP ${res.status}).` };
      }
      const buf = await readResponseBytesWithLimit(res, ODIN_MAX_INLINE_VIDEO_BYTES);
      if (!buf || buf.byteLength === 0) {
        return { ok: false, error: 'Take video clip is empty or exceeds the 16 MB inline limit.' };
      }
      const rawMime = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
      return {
        ok: true,
        parts: [
          {
            inline_data: {
              mime_type: SAFE_VIDEO_MIME_RE.test(rawMime) ? rawMime : 'video/mp4',
              data: buf.toString('base64'),
            },
          },
        ],
      };
    } catch (err) {
      console.warn(
        '[api/forge/odin/chat] Gemini take fetch failed:',
        redactSecrets(err instanceof Error ? err.message : 'fetch error', [counselApiKey])
      );
      return { ok: false, error: 'Unable to safely load the Gemini take clip.' };
    }
  }

  if (!isSafeCounselMediaHttpsUrl(resolvedUrl)) {
    return {
      ok: false,
      error: 'Take video URL failed public HTTPS / SSRF safety verification.',
    };
  }
  try {
    const res = await fetch(resolvedUrl, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      return { ok: false, error: `Unable to fetch take video clip (HTTP ${res.status}).` };
    }
    const rawMime = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
    if (rawMime && !rawMime.startsWith('video/') && rawMime !== 'application/octet-stream') {
      return { ok: false, error: 'Take video URL did not return a video media stream.' };
    }
    const buf = await readResponseBytesWithLimit(res, ODIN_MAX_INLINE_VIDEO_BYTES);
    if (!buf || buf.byteLength === 0) {
      return { ok: false, error: 'Take video clip is empty or exceeds the 16 MB inline limit.' };
    }
    return {
      ok: true,
      parts: [
        {
          inline_data: {
            mime_type: SAFE_VIDEO_MIME_RE.test(rawMime) ? rawMime : 'video/mp4',
            data: buf.toString('base64'),
          },
        },
      ],
    };
  } catch (err) {
    console.warn(
      '[api/forge/odin/chat] public HTTPS take fetch failed:',
      redactSecrets(err instanceof Error ? err.message : 'fetch error')
    );
    return { ok: false, error: 'Unable to download the attached take video clip.' };
  }
}

async function fetchFreeDailyTurnsUsed(params: {
  db: SupabaseClient;
  userId: string;
}): Promise<{ used: number; schemaMissing: boolean }> {
  const cutoffIso = new Date(Date.now() - RATE_LIMIT_DAY_WINDOW_MS).toISOString();
  const { count, error } = await params.db
    .from('odin_chat_messages')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', params.userId)
    .eq('role', 'assistant')
    .eq('billing_mode', 'free_daily')
    .eq('compute_gear_used', 'fast_flash')
    .gte('created_at', cutoffIso);

  if (error) {
    if (isMissingSchemaError(error)) {
      return { used: getFallbackFreeDailyUsedCount(params.userId), schemaMissing: true };
    }
    console.warn('[api/forge/odin/chat] free_daily count warning:', error.message);
    return { used: 0, schemaMissing: false };
  }
  return { used: Math.max(0, count ?? 0), schemaMissing: false };
}

async function persistCounselTurn(params: {
  admin: SupabaseClient | null;
  userId: string;
  seriesId: string;
  episodePlanId: string | null;
  existingThread: OdinChatThreadRecord | null;
  voiceRegister: OdinVoiceRegister;
  memoryConsentMode: OdinMemoryConsentMode;
  computeOverride: OdinComputeOverrideMode;
  userContent: string;
  assistantContent: string;
  focusedShotId: string | null;
  focusedTakeId: string | null;
  computeTelemetry: OdinComputeTelemetry;
  workspaceActions: OdinCounselWorkspaceAction[];
  memoryProposals: OdinMemoryProposal[];
  recalledContext: OdinRecalledContextSummary;
  billingMode: OdinCounselBillingMode;
  sparkCreditsCharged: number;
  modelUsed: string;
  embeddingKey: string | null;
}): Promise<{
  thread: OdinChatThreadRecord | null;
  userMessage: OdinChatMessageRecord | null;
  assistantMessage: OdinChatMessageRecord | null;
  stagedMemoryProposals: OdinMemoryProposal[];
  schema0019Applied: boolean;
  persistedToServer: boolean;
}> {
  const { admin } = params;
  if (!admin) {
    return {
      thread: null,
      userMessage: null,
      assistantMessage: null,
      stagedMemoryProposals: params.memoryProposals,
      schema0019Applied: true,
      persistedToServer: false,
    };
  }

  const now = new Date().toISOString();
  let thread = params.existingThread;

  if (!thread) {
    const titleSeed = scrubText(params.userContent, 56) || 'Director Counsel';
    const { data: insertedThread, error: threadErr } = await admin
      .from('odin_chat_threads')
      .insert({
        user_id: params.userId,
        series_id: params.seriesId,
        episode_plan_id: params.episodePlanId,
        title: titleSeed,
        voice_register: params.voiceRegister,
        memory_consent_mode: params.memoryConsentMode,
        default_compute_mode: params.computeOverride,
        message_count: 0,
        last_message_at: now,
        updated_at: now,
      })
      .select('*')
      .single();

    if (threadErr) {
      if (isMissingSchemaError(threadErr)) {
        return {
          thread: null,
          userMessage: null,
          assistantMessage: null,
          stagedMemoryProposals: params.memoryProposals,
          schema0019Applied: false,
          persistedToServer: false,
        };
      }
      console.warn('[api/forge/odin/chat] thread insert warning:', threadErr.message);
      return {
        thread: null,
        userMessage: null,
        assistantMessage: null,
        stagedMemoryProposals: params.memoryProposals,
        schema0019Applied: true,
        persistedToServer: false,
      };
    }
    thread = normalizeThreadRow(insertedThread);
  }

  if (!thread) {
    return {
      thread: null,
      userMessage: null,
      assistantMessage: null,
      stagedMemoryProposals: params.memoryProposals,
      schema0019Applied: true,
      persistedToServer: false,
    };
  }

  const userInsertRes = await admin
    .from('odin_chat_messages')
    .insert({
      thread_id: thread.id,
      user_id: params.userId,
      role: 'user',
      content: params.userContent.slice(0, 4000),
      focused_shot_id: params.focusedShotId,
      focused_take_id: params.focusedTakeId,
      compute_gear_used: params.computeTelemetry.gear,
      compute_telemetry_json: { gear: params.computeTelemetry.gear, subToolsUsed: [], modelUsed: 'maker' },
      action_proposals_json: [],
      memory_proposals_json: [],
      recalled_context_json: params.recalledContext,
      billing_mode: params.billingMode,
      spark_credits_charged: 0,
      model_used: null,
    })
    .select('*')
    .single();

  if (userInsertRes.error) {
    if (isMissingSchemaError(userInsertRes.error)) {
      return {
        thread: null,
        userMessage: null,
        assistantMessage: null,
        stagedMemoryProposals: params.memoryProposals,
        schema0019Applied: false,
        persistedToServer: false,
      };
    }
    console.warn('[api/forge/odin/chat] user message insert warning:', userInsertRes.error.message);
  }

  const assistantInsertRes = await admin
    .from('odin_chat_messages')
    .insert({
      thread_id: thread.id,
      user_id: params.userId,
      role: 'assistant',
      content: params.assistantContent,
      focused_shot_id: params.focusedShotId,
      focused_take_id: params.focusedTakeId,
      compute_gear_used: params.computeTelemetry.gear,
      compute_telemetry_json: params.computeTelemetry,
      action_proposals_json: params.workspaceActions,
      memory_proposals_json: params.memoryProposals,
      recalled_context_json: params.recalledContext,
      billing_mode: params.billingMode,
      spark_credits_charged: params.sparkCreditsCharged,
      model_used: params.modelUsed,
    })
    .select('*')
    .single();

  if (assistantInsertRes.error) {
    if (isMissingSchemaError(assistantInsertRes.error)) {
      return {
        thread: null,
        userMessage: null,
        assistantMessage: null,
        stagedMemoryProposals: params.memoryProposals,
        schema0019Applied: false,
        persistedToServer: false,
      };
    }
    console.warn('[api/forge/odin/chat] assistant message insert warning:', assistantInsertRes.error.message);
  }

  const userMessage = normalizeMessageRow(userInsertRes.data);
  const assistantMessage = normalizeMessageRow(assistantInsertRes.data);

  const stagedMemoryProposals: OdinMemoryProposal[] = [];
  if (params.memoryConsentMode !== 'off' && params.memoryProposals.length > 0) {
    for (const proposal of params.memoryProposals) {
      const targetSeriesId = proposal.scope === 'series_only' ? params.seriesId : null;
      const targetStatus: OdinEngramStatus =
        params.memoryConsentMode === 'auto_with_undo' ? 'active' : 'pending_consent';
      const cleanSummary = scrubText(proposal.summary, 280);
      const sha256Hash =
        proposal.sha256Hash ||
        computeMemoryEngramSha256({
          engramKind: proposal.engramKind,
          seriesId: targetSeriesId,
          summary: cleanSummary,
        });

      const embeddingVec =
        targetStatus === 'active' && params.embeddingKey
          ? await generateOdinEmbedding768(cleanSummary, params.embeddingKey)
          : null;
      const embeddingLiteral = formatPgVector(embeddingVec);

      const upsertPayload: Record<string, unknown> = {
        user_id: params.userId,
        series_id: targetSeriesId,
        engram_kind: proposal.engramKind,
        summary: cleanSummary,
        trigger_tags: proposal.triggerTags.slice(0, 6),
        source_message_id: assistantMessage?.id ?? null,
        confidence_score: proposal.confidenceScore,
        status: targetStatus,
        sha256_hash: sha256Hash,
        updated_at: now,
      };
      if (embeddingLiteral) {
        upsertPayload.embedding = embeddingLiteral;
      }

      const { data: savedEngram, error: engramErr } = await admin
        .from('odin_memory_engrams')
        .upsert(upsertPayload, { onConflict: 'user_id,sha256_hash' })
        .select('id, status')
        .maybeSingle();

      if (engramErr) {
        if (!isMissingSchemaError(engramErr)) {
          console.warn('[api/forge/odin/chat] memory proposal stage warning:', engramErr.message);
        }
        stagedMemoryProposals.push({ ...proposal, status: targetStatus });
      } else if (isRecord(savedEngram) && typeof savedEngram.id === 'string') {
        stagedMemoryProposals.push({
          ...proposal,
          status: targetStatus,
          engramId: savedEngram.id,
        });
      } else {
        stagedMemoryProposals.push({ ...proposal, status: targetStatus });
      }
    }
  }

  const nextMessageCount = thread.message_count + 2;
  let nextRollingSummary = thread.rolling_summary;
  if (nextMessageCount >= ODIN_COUNSEL_ROLLING_SUMMARY_TURN_THRESHOLD) {
    const turnDigest = `Maker: ${scrubText(params.userContent, 110)} -> Odin: ${scrubText(params.assistantContent, 130)}`;
    const combined = [thread.rolling_summary?.trim() ?? '', turnDigest]
      .filter(Boolean)
      .join(' | ');
    nextRollingSummary =
      combined.length > 900 ? combined.slice(combined.length - 900) : combined;
  }

  const { data: updatedThreadRow, error: threadUpdateErr } = await admin
    .from('odin_chat_threads')
    .update({
      episode_plan_id: params.episodePlanId ?? thread.episode_plan_id,
      voice_register: params.voiceRegister,
      memory_consent_mode: params.memoryConsentMode,
      default_compute_mode: params.computeOverride,
      message_count: nextMessageCount,
      rolling_summary: nextRollingSummary,
      last_message_at: now,
      updated_at: now,
    })
    .eq('id', thread.id)
    .eq('user_id', params.userId)
    .select('*')
    .single();

  if (threadUpdateErr && !isMissingSchemaError(threadUpdateErr)) {
    console.warn('[api/forge/odin/chat] thread update warning:', threadUpdateErr.message);
  }

  return {
    thread: normalizeThreadRow(updatedThreadRow) ?? thread,
    userMessage,
    assistantMessage,
    stagedMemoryProposals,
    schema0019Applied: true,
    persistedToServer: Boolean(userMessage || assistantMessage),
  };
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkGeneralRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    return NextResponse.json<OdinCounselGetResponse>(
      {
        ok: false,
        thread: null,
        messages: [],
        activeMemories: [],
        pendingMemories: [],
        freeManagedTurnsRemaining: 0,
        schema0019Applied: true,
        error: 'Rate limit exceeded. Please wait briefly before refreshing counsel history.',
      },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
    );
  }

  const seriesId = (
    request.nextUrl.searchParams.get('seriesId') ??
    request.nextUrl.searchParams.get('series_id') ??
    ''
  ).trim();
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const requestedThreadId = (request.nextUrl.searchParams.get('threadId') ?? '').trim();
  const readDb = createAdminClient() ?? auth.supabase;
  const userId = authPrecheck.user.id;

  const threadQuery =
    requestedThreadId && UUID_RE.test(requestedThreadId)
      ? readDb
          .from('odin_chat_threads')
          .select('*')
          .eq('id', requestedThreadId)
          .eq('user_id', userId)
          .eq('series_id', seriesId)
          .maybeSingle()
      : readDb
          .from('odin_chat_threads')
          .select('*')
          .eq('user_id', userId)
          .eq('series_id', seriesId)
          .order('last_message_at', { ascending: false })
          .limit(1)
          .maybeSingle();

  const [threadRes, memoriesRes, freeCountRes] = await Promise.all([
    threadQuery,
    readDb
      .from('odin_memory_engrams')
      .select(
        'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
      )
      .eq('user_id', userId)
      .in('status', ['active', 'pending_consent'])
      .or(`series_id.is.null,series_id.eq.${seriesId}`)
      .order('updated_at', { ascending: false })
      .limit(80),
    fetchFreeDailyTurnsUsed({ db: readDb, userId }),
  ]);

  const schemaMissing =
    Boolean(threadRes.error && isMissingSchemaError(threadRes.error)) ||
    Boolean(memoriesRes.error && isMissingSchemaError(memoriesRes.error)) ||
    freeCountRes.schemaMissing;

  if (schemaMissing) {
    const usedFallback = getFallbackFreeDailyUsedCount(userId);
    return NextResponse.json<OdinCounselGetResponse>({
      ok: true,
      thread: null,
      messages: [],
      activeMemories: [],
      pendingMemories: [],
      freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - usedFallback),
      schema0019Applied: false,
    });
  }

  if (threadRes.error || memoriesRes.error) {
    console.warn(
      '[api/forge/odin/chat] GET hydration warning:',
      threadRes.error?.message ?? memoriesRes.error?.message
    );
    return NextResponse.json<OdinCounselGetResponse>(
      {
        ok: false,
        thread: null,
        messages: [],
        activeMemories: [],
        pendingMemories: [],
        freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used),
        schema0019Applied: true,
        error: 'Unable to load Odin Counsel history right now.',
      },
      { status: 500 }
    );
  }

  const thread = normalizeThreadRow(threadRes.data);
  let messages: OdinChatMessageRecord[] = [];
  if (thread) {
    const { data: msgRows, error: msgErr } = await readDb
      .from('odin_chat_messages')
      .select('*')
      .eq('thread_id', thread.id)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(40);

    if (msgErr && isMissingSchemaError(msgErr)) {
      return NextResponse.json<OdinCounselGetResponse>({
        ok: true,
        thread: null,
        messages: [],
        activeMemories: [],
        pendingMemories: [],
        freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used),
        schema0019Applied: false,
      });
    }
    if (!msgErr && Array.isArray(msgRows)) {
      messages = msgRows
        .map((r) => normalizeMessageRow(r))
        .filter((m): m is OdinChatMessageRecord => m !== null)
        .reverse();
    }
  }

  const allMemories = (memoriesRes.data ?? [])
    .map((r) => normalizeEngramRow(r))
    .filter((e): e is OdinMemoryEngramRecord => e !== null && e.user_id === userId);

  return NextResponse.json<OdinCounselGetResponse>({
    ok: true,
    thread,
    messages,
    activeMemories: allMemories.filter((m) => m.status === 'active'),
    pendingMemories: allMemories.filter((m) => m.status === 'pending_consent'),
    freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used),
    schema0019Applied: true,
  });
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const generalRate = checkGeneralRateLimit(authPrecheck.user.id);
  if (!generalRate.allowed) {
    return NextResponse.json<OdinCounselTurnResponse>(
      {
        ok: false,
        replyMarkdown: '',
        computeTelemetry: {
          gear: 'instant_reflex',
          subToolsUsed: [],
          modelUsed: 'rate-limit',
        },
        recalledContext: { shotDnaTitles: [], runeTitles: [], memorySummaries: [], crownRigRates: [] },
        workspaceActions: [],
        memoryProposals: [],
        billingMode: 'offline_reflex',
        sparkCreditsCharged: 0,
        freeManagedTurnsRemaining: 0,
        schema0019Applied: true,
        persistedToServer: false,
        error: 'Rate limit reached (20 requests/minute). Please wait briefly and try again.',
      },
      { status: 429, headers: { 'Retry-After': String(generalRate.retryAfterSec) } }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!rawMessage || rawMessage.length > 4000) {
    return NextResponse.json<OdinCounselTurnResponse>(
      {
        ok: false,
        replyMarkdown: '',
        computeTelemetry: { gear: 'instant_reflex', subToolsUsed: [], modelUsed: 'validation' },
        recalledContext: { shotDnaTitles: [], runeTitles: [], memorySummaries: [], crownRigRates: [] },
        workspaceActions: [],
        memoryProposals: [],
        billingMode: 'offline_reflex',
        sparkCreditsCharged: 0,
        freeManagedTurnsRemaining: 0,
        schema0019Applied: true,
        persistedToServer: false,
        error: 'Message must be between 1 and 4,000 characters.',
      },
      { status: 400 }
    );
  }

  const voiceRaw = trimText(body.voiceRegister, 40) as OdinVoiceRegister;
  const voiceRegister: OdinVoiceRegister = VALID_VOICE_REGISTERS.has(voiceRaw)
    ? voiceRaw
    : 'norse_showrunner';
  const overrideRaw = trimText(body.computeOverride, 40) as OdinComputeOverrideMode;
  const computeOverride: OdinComputeOverrideMode = VALID_COMPUTE_OVERRIDES.has(overrideRaw)
    ? overrideRaw
    : 'auto';
  const consentRaw = trimText(body.memoryConsentMode, 40) as OdinMemoryConsentMode;
  const memoryConsentMode: OdinMemoryConsentMode = VALID_CONSENT_MODES.has(consentRaw)
    ? consentRaw
    : 'ask_every_time';

  const requestedThreadId =
    typeof body.threadId === 'string' && UUID_RE.test(body.threadId.trim())
      ? body.threadId.trim()
      : null;
  const requestedEpisodePlanId =
    typeof body.episodePlanId === 'string' && UUID_RE.test(body.episodePlanId.trim())
      ? body.episodePlanId.trim()
      : null;
  const requestedShotId =
    typeof body.focusedShotId === 'string' && UUID_RE.test(body.focusedShotId.trim())
      ? body.focusedShotId.trim()
      : null;
  const requestedTakeId =
    typeof body.focusedTakeId === 'string' && UUID_RE.test(body.focusedTakeId.trim())
      ? body.focusedTakeId.trim()
      : null;

  const attachment = sanitizeAttachment(body.attachment);
  const workspaceDigest = sanitizeWorkspaceDigest(body.workspaceDigest);
  const localHistory = Array.isArray(body.localHistory)
    ? body.localHistory
        .filter(
          (h): h is { role: 'user' | 'assistant'; content: string } =>
            isRecord(h) && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string'
        )
        .slice(-10)
    : [];

  const cleanMessage = quarantineAndSanitizeUntrustedText(rawMessage, { stripUrls: false }).sanitizedText || rawMessage;
  const userId = authPrecheck.user.id;
  const admin = createAdminClient();
  const readDb = admin ?? auth.db;

  const seriesGenres =
    workspaceDigest?.seriesGenres && workspaceDigest.seriesGenres.length > 0
      ? workspaceDigest.seriesGenres
      : auth.series.genre_tags ?? [];
  const mediumTag = workspaceDigest?.mediumTag ?? inferMediumTag(seriesGenres);
  const targetEngine =
    workspaceDigest?.shotCards.find((s) => s.id === requestedShotId)?.target_model?.toLowerCase() ||
    workspaceDigest?.shotCards[0]?.target_model?.toLowerCase() ||
    'all';

  // Parallel context recall before gear selection & billing
  const [
    shotDnaRpcRes,
    seriesRunesRes,
    makerRunesRes,
    globalRunesRes,
    memoryRpcRes,
    allUserMemoryHashesRes,
    prefPairsRes,
    freeCountRes,
    threadRes,
    verifiedShotRes,
    verifiedTakeRes,
    verifiedPlanRes,
    dbShotsRes,
    dbAssetsRes,
  ] = await Promise.all([
    readDb.rpc('match_odin_shot_dna', {
      query_embedding: null,
      query_text: cleanMessage,
      filter_medium: mediumTag,
      match_limit: 3,
    }),
    readDb
      .from('odin_knowledge_directory')
      .select('*')
      .eq('scope', 'series')
      .eq('status', 'active')
      .eq('golden_eval_passed', true)
      .eq('series_id', seriesId)
      .order('updated_at', { ascending: false })
      .limit(25),
    readDb
      .from('odin_knowledge_directory')
      .select('*')
      .eq('scope', 'maker')
      .eq('status', 'active')
      .eq('golden_eval_passed', true)
      .eq('owner_user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(25),
    readDb
      .from('odin_knowledge_directory')
      .select('*')
      .eq('scope', 'global')
      .eq('status', 'active')
      .eq('golden_eval_passed', true)
      .order('updated_at', { ascending: false })
      .limit(25),
    readDb.rpc('match_odin_memory_engrams', {
      p_user_id: userId,
      p_series_id: seriesId,
      query_embedding: null,
      query_text: cleanMessage,
      match_limit: 4,
    }),
    readDb
      .from('odin_memory_engrams')
      .select(
        'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
      )
      .eq('user_id', userId)
      .in('status', ['active', 'pending_consent'])
      .or(`series_id.is.null,series_id.eq.${seriesId}`)
      .order('updated_at', { ascending: false })
      .limit(40),
    readDb
      .from('odin_take_preference_pairs')
      .select('motion_blueprint_slug, rejected_take_count')
      .eq('user_id', userId)
      .not('motion_blueprint_slug', 'is', null)
      .order('created_at', { ascending: false })
      .limit(100),
    fetchFreeDailyTurnsUsed({ db: readDb, userId }),
    requestedThreadId
      ? readDb
          .from('odin_chat_threads')
          .select('*')
          .eq('id', requestedThreadId)
          .eq('user_id', userId)
          .eq('series_id', seriesId)
          .maybeSingle()
      : readDb
          .from('odin_chat_threads')
          .select('*')
          .eq('user_id', userId)
          .eq('series_id', seriesId)
          .order('last_message_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
    requestedShotId
      ? auth.db
          .from('forge_shot_cards')
          .select('id')
          .eq('id', requestedShotId)
          .eq('series_id', seriesId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    requestedTakeId
      ? auth.db
          .from('forge_shot_takes')
          .select('id')
          .eq('id', requestedTakeId)
          .eq('series_id', seriesId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    requestedEpisodePlanId
      ? auth.db
          .from('forge_episode_plans')
          .select('id')
          .eq('id', requestedEpisodePlanId)
          .eq('series_id', seriesId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    workspaceDigest
      ? Promise.resolve({ data: [], error: null })
      : auth.db
          .from('forge_shot_cards')
          .select('*')
          .eq('series_id', seriesId)
          .order('shot_number', { ascending: true })
          .limit(40),
    workspaceDigest
      ? Promise.resolve({ data: [], error: null })
      : auth.db
          .from('forge_world_assets')
          .select('*')
          .eq('series_id', seriesId)
          .order('sort_order', { ascending: true })
          .limit(40),
  ]);

  const schema0019Applied = !(
    (memoryRpcRes.error && isMissingSchemaError(memoryRpcRes.error)) ||
    (allUserMemoryHashesRes.error && isMissingSchemaError(allUserMemoryHashesRes.error)) ||
    (threadRes.error && isMissingSchemaError(threadRes.error)) ||
    freeCountRes.schemaMissing
  );

  // Reject explicit foreign/missing threadId when schema 0019 is active
  let existingThread = normalizeThreadRow(threadRes.data);
  if (schema0019Applied && requestedThreadId && !existingThread) {
    return NextResponse.json<OdinCounselTurnResponse>(
      {
        ok: false,
        replyMarkdown: '',
        computeTelemetry: { gear: 'instant_reflex', subToolsUsed: [], modelUsed: 'auth' },
        recalledContext: { shotDnaTitles: [], runeTitles: [], memorySummaries: [], crownRigRates: [] },
        workspaceActions: [],
        memoryProposals: [],
        billingMode: 'offline_reflex',
        sparkCreditsCharged: 0,
        freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used),
        schema0019Applied: true,
        persistedToServer: false,
        error: 'Counsel thread not found or you do not have access to it.',
      },
      { status: 404 }
    );
  }
  if (!schema0019Applied) {
    existingThread = null;
  }

  const verifiedShotId = isRecord(verifiedShotRes.data) && typeof verifiedShotRes.data.id === 'string'
    ? verifiedShotRes.data.id
    : null;
  const verifiedTakeId = isRecord(verifiedTakeRes.data) && typeof verifiedTakeRes.data.id === 'string'
    ? verifiedTakeRes.data.id
    : null;
  const verifiedPlanId = isRecord(verifiedPlanRes.data) && typeof verifiedPlanRes.data.id === 'string'
    ? verifiedPlanRes.data.id
    : null;

  // Normalize Shot DNA recall (RPC -> local ranker fallback)
  let matchedShotDna: OdinShotDnaEntry[] = [];
  if (!shotDnaRpcRes.error && Array.isArray(shotDnaRpcRes.data) && shotDnaRpcRes.data.length > 0) {
    matchedShotDna = shotDnaRpcRes.data
      .map((row) => normalizeShotDnaRow(row))
      .filter((d): d is OdinShotDnaEntry => d !== null)
      .slice(0, 3);
  } else if (!shotDnaRpcRes.error || !isMissingSchemaError(shotDnaRpcRes.error)) {
    const { data: dnaRows, error: dnaErr } = await readDb
      .from('odin_shot_dna_memory')
      .select('*')
      .eq('status', 'active')
      .order('win_count', { ascending: false })
      .limit(100);
    if (!dnaErr && Array.isArray(dnaRows)) {
      const candidates = dnaRows
        .map((row) => normalizeShotDnaRow(row))
        .filter((d): d is OdinShotDnaEntry => d !== null);
      matchedShotDna = rankShotDnaLocally({
        queryText: cleanMessage,
        mediumTag,
        candidates,
        limit: 3,
      });
    }
  }

  // Normalize active learned Runes
  const seenRuneIds = new Set<string>();
  const allActiveRunes: OdinKnowledgeRune[] = [];
  for (const row of [
    ...(seriesRunesRes.error ? [] : seriesRunesRes.data ?? []),
    ...(makerRunesRes.error ? [] : makerRunesRes.data ?? []),
    ...(globalRunesRes.error ? [] : globalRunesRes.data ?? []),
  ]) {
    const r = normalizeRuneDbRow(row);
    if (r && !seenRuneIds.has(r.id)) {
      seenRuneIds.add(r.id);
      allActiveRunes.push(r);
    }
  }
  const matchedRuneHits = findMatchingLearnedRunes({
    query: cleanMessage,
    targetEngine,
    mediumTag,
    activeRunes: allActiveRunes,
  });
  const appliedRunes: OdinAppliedRuneBadge[] = matchedRuneHits.slice(0, 3).map((m) => ({
    id: m.rune.id,
    title: m.rune.title,
    scope: m.rune.scope,
    runeType: m.rune.rune_type,
    targetEngine: m.rune.target_engine,
  }));

  // Normalize Muninn Memory Engrams strictly scoped to caller.id
  const existingMemoryRows = allUserMemoryHashesRes.error
    ? []
    : (allUserMemoryHashesRes.data ?? [])
        .map((r) => normalizeEngramRow(r))
        .filter((e): e is OdinMemoryEngramRecord => e !== null && e.user_id === userId);
  const existingHashes = new Set<string>(existingMemoryRows.map((e) => e.sha256_hash).filter(Boolean));

  let recalledMemories: OdinMemoryEngramRecord[] = [];
  if (schema0019Applied) {
    if (!memoryRpcRes.error && Array.isArray(memoryRpcRes.data) && memoryRpcRes.data.length > 0) {
      recalledMemories = filterRecalledMemoryEngrams({
        engrams: memoryRpcRes.data
          .map((r) => normalizeEngramRow(r))
          .filter((e): e is OdinMemoryEngramRecord => e !== null),
        userId,
        activeSeriesId: seriesId,
        limit: 4,
      });
    } else {
      recalledMemories = filterRecalledMemoryEngrams({
        engrams: existingMemoryRows,
        userId,
        activeSeriesId: seriesId,
        limit: 4,
      });
    }
  } else if (Array.isArray(body.localMemories)) {
    const safeLocal: OdinMemoryEngramRecord[] = [];
    for (const rawMem of body.localMemories.slice(0, 12)) {
      const normalized = normalizeEngramRow(rawMem);
      if (!normalized || normalized.status !== 'active') continue;
      if (normalized.series_id !== null && normalized.series_id !== seriesId) continue;
      const scrubbed = scrubText(normalized.summary, 280);
      if (!scrubbed) continue;
      safeLocal.push({ ...normalized, user_id: userId, summary: scrubbed });
    }
    recalledMemories = safeLocal.slice(0, 4);
  }

  // Aggregate Crown Rig Win-Rates
  const rigCounts = new Map<string, { wins: number; sampleCount: number }>();
  if (!prefPairsRes.error && Array.isArray(prefPairsRes.data)) {
    for (const pair of prefPairsRes.data) {
      if (!isRecord(pair) || typeof pair.motion_blueprint_slug !== 'string') continue;
      const slug = pair.motion_blueprint_slug.trim();
      if (!slug) continue;
      const rejected = clampNumber(pair.rejected_take_count, 0, 100, 0);
      const prev = rigCounts.get(slug) ?? { wins: 0, sampleCount: 0 };
      prev.wins += 1;
      prev.sampleCount += 1 + rejected;
      rigCounts.set(slug, prev);
    }
  }
  const crownRigRates = Array.from(rigCounts.entries())
    .map(([motionBlueprintSlug, stats]) => ({
      motionBlueprintSlug,
      wins: stats.wins,
      sampleCount: stats.sampleCount,
    }))
    .sort((a, b) => b.wins - a.wins || b.sampleCount - a.sampleCount)
    .slice(0, 3);

  const recalledContext: OdinRecalledContextSummary = {
    shotDnaTitles: matchedShotDna.map((d) => d.title),
    runeTitles: appliedRunes.map((r) => r.title),
    memorySummaries: recalledMemories.map((m) => scrubText(m.summary, 180)),
    crownRigRates,
  };

  const freeManagedTurnsRemaining = Math.max(
    0,
    ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used
  );

  // Assemble workspace shots/assets from digest or DB fallback
  const shotCards: ForgeShotCard[] =
    workspaceDigest?.shotCards ??
    (!dbShotsRes.error && Array.isArray(dbShotsRes.data)
      ? dbShotsRes.data
          .map((s) => normalizeShotCardRow(s, auth.series.primary_aspect_ratio))
          .filter((s): s is ForgeShotCard => s !== null)
      : []);
  const worldAssets: ForgeWorldAsset[] =
    workspaceDigest?.worldAssets ??
    (!dbAssetsRes.error && Array.isArray(dbAssetsRes.data)
      ? dbAssetsRes.data
          .map((a) => normalizeWorldAssetRow(a))
          .filter((a): a is ForgeWorldAsset => a !== null)
      : []);
  const activeEpisodePlan: ForgeEpisodePlan | null = workspaceDigest?.activeEpisodePlan ?? null;
  const seriesTitle = workspaceDigest?.seriesTitle || auth.series.title || 'Series';

  // Route compute gear
  const routing = selectOdinCounselComputeGear({
    message: cleanMessage,
    computeOverride,
    hasMediaAttachment: Boolean(attachment),
    matchedLearnedRunesCount: matchedRuneHits.length,
  });

  // Enforce stricter rate limit on Gear 2 & Gear 3
  if (routing.gear === 'deep_think' || routing.gear === 'agentic_tools_multimodal') {
    const deepRate = checkDeepRateLimit(userId);
    if (!deepRate.allowed) {
      return NextResponse.json<OdinCounselTurnResponse>(
        {
          ok: false,
          replyMarkdown: '',
          computeTelemetry: {
            gear: routing.gear,
            subToolsUsed: routing.subTools,
            modelUsed: 'rate-limit',
          },
          recalledContext,
          workspaceActions: [],
          memoryProposals: [],
          billingMode: 'offline_reflex',
          sparkCreditsCharged: 0,
          freeManagedTurnsRemaining,
          schema0019Applied,
          persistedToServer: false,
          error: deepRate.reason ?? 'Deep compute rate limit exceeded.',
        },
        { status: 429, headers: { 'Retry-After': String(deepRate.retryAfterSec) } }
      );
    }
  }

  // Helper to run & persist deterministic offline reflex
  const runAndReturnOffline = async (
    warning?: string
  ): Promise<NextResponse<OdinCounselTurnResponse>> => {
    const offline = runDeterministicOfflineOdinCounsel({
      message: cleanMessage,
      voiceRegister,
      seriesId,
      seriesTitle,
      seriesGenres,
      activeEpisodePlan,
      shotCards,
      worldAssets,
      focusedShotId: verifiedShotId ?? requestedShotId,
      activeMemories: recalledMemories,
      activeRunes: allActiveRunes,
      freeManagedTurnsRemaining,
      makerLevel: auth.creator?.maker_level ?? 1,
      consentMode: memoryConsentMode,
    });
    const mergedTelemetry: OdinComputeTelemetry = {
      ...offline.computeTelemetry,
      ...(routing.shortCircuitReason ? { shortCircuitReason: routing.shortCircuitReason } : {}),
    };
    const mergedRecalled: OdinRecalledContextSummary = {
      shotDnaTitles: recalledContext.shotDnaTitles,
      runeTitles: recalledContext.runeTitles,
      memorySummaries: recalledContext.memorySummaries,
      crownRigRates: recalledContext.crownRigRates,
    };

    const persisted = await persistCounselTurn({
      admin,
      userId,
      seriesId,
      episodePlanId: verifiedPlanId,
      existingThread,
      voiceRegister,
      memoryConsentMode,
      computeOverride,
      userContent: rawMessage,
      assistantContent: offline.replyMarkdown,
      focusedShotId: verifiedShotId,
      focusedTakeId: verifiedTakeId,
      computeTelemetry: mergedTelemetry,
      workspaceActions: offline.workspaceActions,
      memoryProposals: [],
      recalledContext: mergedRecalled,
      billingMode: 'offline_reflex',
      sparkCreditsCharged: 0,
      modelUsed: offline.computeTelemetry.modelUsed,
      embeddingKey: null,
    });

    return NextResponse.json<OdinCounselTurnResponse>({
      ok: true,
      thread: persisted.thread,
      userMessage: persisted.userMessage,
      assistantMessage: persisted.assistantMessage,
      replyMarkdown: offline.replyMarkdown,
      computeTelemetry: mergedTelemetry,
      recalledContext: mergedRecalled,
      workspaceActions: offline.workspaceActions,
      memoryProposals: [],
      appliedRunes,
      billingMode: 'offline_reflex',
      sparkCreditsCharged: 0,
      freeManagedTurnsRemaining,
      schema0019Applied: schema0019Applied && persisted.schema0019Applied,
      persistedToServer: persisted.persistedToServer,
      ...(warning ? { warning } : {}),
    });
  };

  // Gear 0: instant_reflex ($0 / 0 Spark, zero LLM)
  if (routing.gear === 'instant_reflex') {
    return runAndReturnOffline();
  }

  // Dual-rail credential resolution for Gears 1–3
  const headerKey = request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const headerProvider = normalizeGeminiByokProviderAlias(
    request.headers.get('x-ff-byok-provider')?.trim() ?? ''
  );

  let byokKey: string | null = null;
  if (headerKey && (!headerProvider || headerProvider === 'gemini_veo')) {
    if (!isValidGeminiApiKeyFormat(headerKey)) {
      return NextResponse.json<OdinCounselTurnResponse>(
        {
          ok: false,
          replyMarkdown: '',
          computeTelemetry: { gear: routing.gear, subToolsUsed: routing.subTools, modelUsed: 'auth' },
          recalledContext,
          workspaceActions: [],
          memoryProposals: [],
          billingMode: 'offline_reflex',
          sparkCreditsCharged: 0,
          freeManagedTurnsRemaining,
          schema0019Applied,
          persistedToServer: false,
          error: 'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
        },
        { status: 400 }
      );
    }
    byokKey = headerKey;
  } else {
    byokKey = await resolveStoredByokGeminiKey(auth.supabase, userId);
  }

  const managed = resolveManagedEngineKey('odin_counsel');
  const hasByokKey = Boolean(byokKey);
  const apiKey = byokKey ?? (managed.configured ? managed.apiKey : null);

  if (!apiKey) {
    return runAndReturnOffline(
      'No personal Gemini key or managed Odin Counsel key is configured. Returning deterministic offline counsel (0 ⚡) — connect a Gemini key in Bifrost to unlock Gears 1–3.'
    );
  }

  const costDecision = calculateOdinCounselSparkCost({
    gear: routing.gear,
    freeManagedTurnsRemaining,
    hasByokKey,
  });

  // Acquire attachment media parts BEFORE reserving Spark credits
  let mediaParts: GeminiMediaPart[] = [];
  if (attachment && routing.subTools.includes('multimodal_sight')) {
    const mediaRes = await acquireAttachmentMediaParts({
      attachment,
      authDb: auth.db,
      seriesId,
      counselApiKey: apiKey,
      byokKey,
      managedApiKey: managed.configured ? managed.apiKey : null,
    });
    if (!mediaRes.ok) {
      return NextResponse.json<OdinCounselTurnResponse>(
        {
          ok: false,
          replyMarkdown: '',
          computeTelemetry: {
            gear: routing.gear,
            subToolsUsed: routing.subTools,
            modelUsed: 'media-validation',
          },
          recalledContext,
          workspaceActions: [],
          memoryProposals: [],
          billingMode: 'offline_reflex',
          sparkCreditsCharged: 0,
          freeManagedTurnsRemaining,
          schema0019Applied,
          persistedToServer: false,
          error: mediaRes.error,
        },
        { status: 400 }
      );
    }
    mediaParts = mediaRes.parts;
  }

  // Reserve Spark hold only for paid managed turns
  let activeHoldId: string | null = null;
  const billingMode: OdinCounselBillingMode = costDecision.billingMode;
  const sparkCreditsCharged = costDecision.credits;

  const refundHoldIfNeeded = async (reason: string): Promise<void> => {
    if (activeHoldId && admin) {
      const holdToRelease = activeHoldId;
      activeHoldId = null;
      await releaseSparkHoldRpc(holdToRelease, reason, admin);
    }
  };

  if (billingMode === 'spark_credits' && sparkCreditsCharged > 0) {
    if (!admin) {
      return runAndReturnOffline(
        'Managed Spark Credits service is temporarily unavailable. Returning deterministic offline counsel (0 ⚡) — add a personal Gemini key in Bifrost for Gears 1–3.'
      );
    }

    const headModel =
      routing.gear === 'deep_think'
        ? ODIN_COUNSEL_DEEP_MODEL_CHAIN[0]
        : ODIN_COUNSEL_FAST_MODEL_CHAIN[0];
    const reserve = await reserveSparkCreditsRpc(
      {
        userId,
        seriesId,
        shotCardId: verifiedShotId,
        idempotencyKey: `odin_counsel:${randomUUID()}`,
        engineSlug: 'odin_counsel',
        modelVariant: headModel,
        resolution: routing.gear,
        durationSeconds: 1,
        credits: sparkCreditsCharged,
        wholesaleUsd: routing.gear === 'fast_flash' ? 0.002 : 0.015,
        maxConcurrent: 4,
      },
      admin
    );

    if (!reserve.ok) {
      if (reserve.errorCode === 'max_concurrent_holds') {
        return NextResponse.json<OdinCounselTurnResponse>(
          {
            ok: false,
            replyMarkdown: '',
            computeTelemetry: {
              gear: routing.gear,
              subToolsUsed: routing.subTools,
              modelUsed: headModel,
            },
            recalledContext,
            workspaceActions: [],
            memoryProposals: [],
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            persistedToServer: false,
            error: 'Too many Spark operations are currently in flight. Please wait a moment.',
          },
          { status: 429, headers: { 'Retry-After': '5' } }
        );
      }
      const fallbackWarning =
        reserve.errorCode === 'insufficient_credits'
          ? `Insufficient Spark Credits (${sparkCreditsCharged} ⚡ required for this compute gear). Showing deterministic offline counsel (0 ⚡) — top up Spark or connect a personal Gemini key in Bifrost.`
          : reserve.schemaMissing
            ? 'Managed Spark Credits are pending database migration. Showing deterministic offline counsel (0 ⚡) — connect a personal Gemini key in Bifrost.'
            : 'Unable to reserve Spark Credits right now. Showing deterministic offline counsel (0 ⚡).';
      return runAndReturnOffline(fallbackWarning);
    }

    activeHoldId = reserve.holdId;
  }

  try {
    const makerPreferencesXml =
      recalledMemories.length > 0
        ? recalledMemories
            .map(
              (m) =>
                `- [${m.engram_kind} | ${m.series_id ? 'series_only' : 'user_global'}] ${scrubText(m.summary, 280)}`
            )
            .join('\n')
        : null;

    const workspaceSnapshotXml = formatWorkspaceSnapshotForPrompt({
      seriesTitle,
      seriesGenres,
      mediumTag,
      activeEpisodePlan,
      shotCards,
      worldAssets,
      focusedShotId: verifiedShotId ?? requestedShotId,
      focusedTakeId: verifiedTakeId ?? requestedTakeId,
      localHistory,
    });

    let rawModelOutput = '';
    let modelUsed = '';
    let reasoningSummary: string | null = null;
    let pythonCodeSnippet: string | null = null;
    let pythonResultSummary: string | null = null;
    let call1Citations: OdinCitation[] = [];
    const subToolsUsed: OdinAgenticSubTool[] = [...routing.subTools];

    // Helper: invoke Gemini REST strictly via x-goog-api-key header (never URL query keys)
    const invokeGemini = async (params: {
      models: ReadonlyArray<string>;
      contents: Array<{ role: 'user'; parts: GeminiContentPart[] }>;
      systemInstruction?: string;
      tools?: GeminiToolSpec[];
      generationConfig: Record<string, unknown>;
      timeoutMs: number;
      allowDropThinkingOn400?: boolean;
      allowFallbackToolOn400?: GeminiToolSpec[];
    }): Promise<{
      ok: true;
      model: string;
      parts: unknown[];
      candidate: Record<string, unknown>;
    } | { ok: false; status: number; authFailed: boolean }> => {
      let lastStatus = 502;
      for (const model of params.models) {
        const endpoint = `${GEMINI_API_BASE}/models/${model}:generateContent`;
        let currentGenConfig = { ...params.generationConfig };
        let currentTools = params.tools ? [...params.tools] : undefined;
        let droppedThinking = false;
        let fellBackTools = false;

        while (true) {
          const payload: Record<string, unknown> = {
            contents: params.contents,
            generationConfig: currentGenConfig,
          };
          if (params.systemInstruction) {
            payload.systemInstruction = { parts: [{ text: params.systemInstruction }] };
          }
          if (currentTools !== undefined) {
            payload.tools = currentTools;
          }

          let res: Response;
          try {
            res = await fetch(endpoint, {
              method: 'POST',
              redirect: 'error',
              signal: AbortSignal.timeout(params.timeoutMs),
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey,
              },
              body: JSON.stringify(payload),
            });
          } catch (err) {
            console.warn(
              '[api/forge/odin/chat] Gemini network error:',
              model,
              redactSecrets(err instanceof Error ? err.message : 'network error', [apiKey])
            );
            lastStatus = 502;
            break;
          }

          if (!res.ok) {
            lastStatus = res.status;
            const errBody = await res.text().catch((readErr: unknown) => {
              console.warn('[api/forge/odin/chat] error body read warning:', readErr);
              return '';
            });
            console.warn(
              '[api/forge/odin/chat] Gemini model rejected:',
              model,
              res.status,
              redactSecrets(errBody, [apiKey]).slice(0, 220)
            );
            if (res.status === 401 || res.status === 403) {
              return { ok: false, status: res.status, authFailed: true };
            }
            if (res.status === 400 && params.allowDropThinkingOn400 && !droppedThinking && 'thinkingConfig' in currentGenConfig) {
              droppedThinking = true;
              const nextConfig = { ...currentGenConfig };
              delete nextConfig.thinkingConfig;
              currentGenConfig = nextConfig;
              continue;
            }
            if (res.status === 400 && params.allowFallbackToolOn400 && !fellBackTools) {
              fellBackTools = true;
              currentTools = [...params.allowFallbackToolOn400];
              continue;
            }
            if (RETRYABLE_STATUSES.has(res.status)) {
              break;
            }
            return { ok: false, status: res.status, authFailed: false };
          }

          const json = (await res.json()) as unknown;
          const candidates = isRecord(json) && Array.isArray(json.candidates) ? json.candidates : [];
          const firstCand = isRecord(candidates[0]) ? candidates[0] : null;
          const content = firstCand && isRecord(firstCand.content) ? firstCand.content : null;
          const parts = content && Array.isArray(content.parts) ? content.parts : [];
          if (firstCand && parts.length > 0) {
            return { ok: true, model, parts, candidate: firstCand };
          }
          break;
        }
      }
      return { ok: false, status: lastStatus, authFailed: false };
    };

    if (routing.gear === 'agentic_tools_multimodal') {
      // Gear 3: TWO-CALL QUARANTINED EXECUTION
      // Call 1: Plain text ONLY (NO responseMimeType: 'application/json', ZERO DB-write authority)
      const hasWebTool =
        routing.subTools.includes('google_search') || routing.subTools.includes('url_context');
      const hasCodeTool = routing.subTools.includes('code_execution');
      const call1Tools: GeminiToolSpec[] = [];
      let fallbackTools: GeminiToolSpec[] | undefined;

      if (hasWebTool) {
        call1Tools.push({ google_search: {} }, { url_context: {} });
        fallbackTools = [{ google_search: {} }];
      }
      if (hasCodeTool) {
        call1Tools.push({ code_execution: {} });
        if (!hasWebTool) {
          fallbackTools = undefined;
        } else {
          fallbackTools =
            computeOverride === 'python_math'
              ? [{ code_execution: {} }]
              : [{ google_search: {} }];
        }
      }

      const call1TextParts = [
        'Gather factual, verifiable technical evidence for a film director assistant.',
        `Director question: ${cleanMessage}`,
        routing.urlsDetected.length > 0
          ? `URLs referenced by director: ${routing.urlsDetected.join(', ')}`
          : '',
        `<workspace_snapshot_data>\n${workspaceSnapshotXml}\n</workspace_snapshot_data>`,
        'Output concise plain-text notes only. Include exact numeric calculations if running code_execution, exact grounded observations if inspecting media, and verified technical details from docs/web.',
      ]
        .filter(Boolean)
        .join('\n\n');

      // Media parts FIRST, text prompt LAST
      const call1ContentsParts: GeminiContentPart[] = [
        ...mediaParts,
        { text: call1TextParts },
      ];

      const call1Res = await invokeGemini({
        models: ODIN_COUNSEL_FAST_MODEL_CHAIN,
        contents: [{ role: 'user', parts: call1ContentsParts }],
        ...(call1Tools.length > 0 ? { tools: call1Tools } : {}),
        generationConfig: { temperature: 0.2 },
        timeoutMs: 45_000,
        allowFallbackToolOn400: fallbackTools,
      });

      if (!call1Res.ok) {
        await refundHoldIfNeeded(call1Res.authFailed ? 'odin_counsel_call1_auth_failed' : 'odin_counsel_call1_failed');
        return NextResponse.json<OdinCounselTurnResponse>(
          {
            ok: false,
            replyMarkdown: '',
            computeTelemetry: {
              gear: routing.gear,
              subToolsUsed,
              modelUsed: ODIN_COUNSEL_FAST_MODEL_CHAIN[0],
            },
            recalledContext,
            workspaceActions: [],
            memoryProposals: [],
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            persistedToServer: false,
            error: call1Res.authFailed
              ? 'Gemini rejected the configured API credentials.'
              : 'Unable to complete grounded tool execution right now. Any held Spark Credits were refunded.',
          },
          { status: call1Res.authFailed ? 401 : call1Res.status === 429 ? 429 : 502 }
        );
      }

      const call1Extracted = extractPartsTelemetry(call1Res.parts);
      call1Citations = extractCitationsFromCandidate(call1Res.candidate);
      pythonCodeSnippet = call1Extracted.pythonCodeSnippet;
      pythonResultSummary = call1Extracted.pythonResultSummary;

      const rawEvidence = [
        call1Extracted.text,
        pythonCodeSnippet ? `PYTHON CODE:\n${pythonCodeSnippet}` : '',
        pythonResultSummary ? `PYTHON RESULT:\n${pythonResultSummary}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      // Gate 1 quarantine BEFORE Call 2
      const quarantinedEvidence = quarantineAndSanitizeUntrustedText(rawEvidence, {
        stripUrls: false,
      }).sanitizedText.slice(0, 7500);

      const call2System = buildOdinCounselSystemPrompt({
        voiceRegister,
        makerLevel: auth.creator?.maker_level ?? 1,
        isCurator: auth.isCurator,
        recalledContext,
        rollingSummary: existingThread?.rolling_summary ?? null,
        quarantinedToolEvidence: quarantinedEvidence,
        makerPreferencesXml,
      });

      const call2Res = await invokeGemini({
        models: ODIN_COUNSEL_FAST_MODEL_CHAIN,
        systemInstruction: call2System,
        tools: [],
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `<workspace_snapshot_data>\n${workspaceSnapshotXml}\n</workspace_snapshot_data>\n\nDIRECTOR MESSAGE:\n${cleanMessage}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.3,
        },
        timeoutMs: 40_000,
      });

      if (!call2Res.ok) {
        await refundHoldIfNeeded(call2Res.authFailed ? 'odin_counsel_call2_auth_failed' : 'odin_counsel_call2_failed');
        return NextResponse.json<OdinCounselTurnResponse>(
          {
            ok: false,
            replyMarkdown: '',
            computeTelemetry: {
              gear: routing.gear,
              subToolsUsed,
              modelUsed: call1Res.model,
            },
            recalledContext,
            workspaceActions: [],
            memoryProposals: [],
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            persistedToServer: false,
            error: call2Res.authFailed
              ? 'Gemini rejected the configured API credentials.'
              : 'Unable to synthesize tool evidence into a director reply. Any held Spark Credits were refunded.',
          },
          { status: call2Res.authFailed ? 401 : call2Res.status === 429 ? 429 : 502 }
        );
      }

      const call2Extracted = extractPartsTelemetry(call2Res.parts);
      rawModelOutput = call2Extracted.text;
      modelUsed = `${call1Res.model} -> ${call2Res.model}`;
    } else if (routing.gear === 'deep_think') {
      const systemPrompt = buildOdinCounselSystemPrompt({
        voiceRegister,
        makerLevel: auth.creator?.maker_level ?? 1,
        isCurator: auth.isCurator,
        recalledContext,
        rollingSummary: existingThread?.rolling_summary ?? null,
        makerPreferencesXml,
      });

      const deepRes = await invokeGemini({
        models: ODIN_COUNSEL_DEEP_MODEL_CHAIN,
        systemInstruction: systemPrompt,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `<workspace_snapshot_data>\n${workspaceSnapshotXml}\n</workspace_snapshot_data>\n\nDIRECTOR MESSAGE:\n${cleanMessage}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.3,
          thinkingConfig: { thinkingLevel: 'HIGH' },
        },
        timeoutMs: 55_000,
        allowDropThinkingOn400: true,
      });

      if (!deepRes.ok) {
        await refundHoldIfNeeded(deepRes.authFailed ? 'odin_counsel_deep_auth_failed' : 'odin_counsel_deep_failed');
        return NextResponse.json<OdinCounselTurnResponse>(
          {
            ok: false,
            replyMarkdown: '',
            computeTelemetry: {
              gear: routing.gear,
              subToolsUsed,
              modelUsed: ODIN_COUNSEL_DEEP_MODEL_CHAIN[0],
            },
            recalledContext,
            workspaceActions: [],
            memoryProposals: [],
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            persistedToServer: false,
            error: deepRes.authFailed
              ? 'Gemini rejected the configured API credentials.'
              : 'Deep Think counsel could not finish right now. Any held Spark Credits were refunded.',
          },
          { status: deepRes.authFailed ? 401 : deepRes.status === 429 ? 429 : 502 }
        );
      }

      const extracted = extractPartsTelemetry(deepRes.parts);
      rawModelOutput = extracted.text;
      reasoningSummary = extracted.thoughtSummary;
      modelUsed = deepRes.model;
    } else {
      // Gear 1: fast_flash
      const systemPrompt = buildOdinCounselSystemPrompt({
        voiceRegister,
        makerLevel: auth.creator?.maker_level ?? 1,
        isCurator: auth.isCurator,
        recalledContext,
        rollingSummary: existingThread?.rolling_summary ?? null,
        makerPreferencesXml,
      });

      const fastRes = await invokeGemini({
        models: ODIN_COUNSEL_FAST_MODEL_CHAIN,
        systemInstruction: systemPrompt,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `<workspace_snapshot_data>\n${workspaceSnapshotXml}\n</workspace_snapshot_data>\n\nDIRECTOR MESSAGE:\n${cleanMessage}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.35,
        },
        timeoutMs: 35_000,
      });

      if (!fastRes.ok) {
        await refundHoldIfNeeded(fastRes.authFailed ? 'odin_counsel_fast_auth_failed' : 'odin_counsel_fast_failed');
        return NextResponse.json<OdinCounselTurnResponse>(
          {
            ok: false,
            replyMarkdown: '',
            computeTelemetry: {
              gear: routing.gear,
              subToolsUsed,
              modelUsed: ODIN_COUNSEL_FAST_MODEL_CHAIN[0],
            },
            recalledContext,
            workspaceActions: [],
            memoryProposals: [],
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            persistedToServer: false,
            error: fastRes.authFailed
              ? 'Gemini rejected the configured API credentials.'
              : 'Odin Counsel could not reach Gemini right now. Any held Spark Credits were refunded.',
          },
          { status: fastRes.authFailed ? 401 : fastRes.status === 429 ? 429 : 502 }
        );
      }

      const extracted = extractPartsTelemetry(fastRes.parts);
      rawModelOutput = extracted.text;
      modelUsed = fastRes.model;
    }

    if (!rawModelOutput.trim()) {
      await refundHoldIfNeeded('odin_counsel_empty_output');
      return NextResponse.json<OdinCounselTurnResponse>(
        {
          ok: false,
          replyMarkdown: '',
          computeTelemetry: {
            gear: routing.gear,
            subToolsUsed,
            modelUsed: modelUsed || ODIN_COUNSEL_FAST_MODEL_CHAIN[0],
          },
          recalledContext,
          workspaceActions: [],
          memoryProposals: [],
          billingMode: 'offline_reflex',
          sparkCreditsCharged: 0,
          freeManagedTurnsRemaining,
          schema0019Applied,
          persistedToServer: false,
          error: 'Odin Counsel received an empty response. Any held Spark Credits were refunded.',
        },
        { status: 502 }
      );
    }

    const validated = validateAndSanitizeOdinCounselResponse(rawModelOutput, {
      consentMode: memoryConsentMode,
      activeSeriesId: seriesId,
      existingMemoryHashes: existingHashes,
      serverCitations: call1Citations,
      defaultMediumTag: mediumTag,
    });

    // Settle Spark hold strictly post-parse & validation
    if (activeHoldId && admin) {
      const holdToSettle = activeHoldId;
      activeHoldId = null;
      const settleRes = await settleSparkHoldRpc(holdToSettle, null, admin);
      if (!settleRes.ok) {
        console.warn('[api/forge/odin/chat] settle warning:', settleRes.errorCode ?? 'unknown');
      }
    }

    const computeTelemetry: OdinComputeTelemetry = {
      gear: routing.gear,
      subToolsUsed,
      modelUsed,
      ...(reasoningSummary ? { reasoningSummary } : {}),
      ...(pythonCodeSnippet ? { pythonCodeSnippet } : {}),
      ...(pythonResultSummary ? { pythonResultSummary } : {}),
      ...(call1Citations.length > 0 ? { citations: call1Citations } : {}),
      ...(routing.shortCircuitReason ? { shortCircuitReason: routing.shortCircuitReason } : {}),
    };

    const persisted = await persistCounselTurn({
      admin,
      userId,
      seriesId,
      episodePlanId: verifiedPlanId,
      existingThread,
      voiceRegister,
      memoryConsentMode,
      computeOverride,
      userContent: rawMessage,
      assistantContent: validated.replyMarkdown,
      focusedShotId: verifiedShotId,
      focusedTakeId: verifiedTakeId,
      computeTelemetry,
      workspaceActions: validated.workspaceActions,
      memoryProposals: validated.memoryProposals,
      recalledContext,
      billingMode,
      sparkCreditsCharged,
      modelUsed,
      embeddingKey: apiKey,
    });

    let nextFreeRemaining = freeManagedTurnsRemaining;
    if (billingMode === 'free_daily') {
      if (!schema0019Applied || !persisted.schema0019Applied) {
        recordFallbackFreeDailyTurn(userId);
      }
      nextFreeRemaining = Math.max(0, freeManagedTurnsRemaining - 1);
    }

    const finalSchema0019 = schema0019Applied && persisted.schema0019Applied;
    const warning = !finalSchema0019
      ? 'Counsel reply succeeded, though chat history & Muninn memory persistence are pending migration 0019.'
      : undefined;

    return NextResponse.json<OdinCounselTurnResponse>({
      ok: true,
      thread: persisted.thread,
      userMessage: persisted.userMessage,
      assistantMessage: persisted.assistantMessage,
      replyMarkdown: validated.replyMarkdown,
      computeTelemetry,
      recalledContext,
      workspaceActions: validated.workspaceActions,
      memoryProposals: persisted.stagedMemoryProposals,
      ...(validated.runeProposal ? { runeProposal: validated.runeProposal } : {}),
      appliedRunes,
      billingMode,
      sparkCreditsCharged,
      freeManagedTurnsRemaining: nextFreeRemaining,
      schema0019Applied: finalSchema0019,
      persistedToServer: persisted.persistedToServer,
      ...(warning ? { warning } : {}),
    });
  } catch (err) {
    console.warn(
      '[api/forge/odin/chat] unexpected error:',
      redactSecrets(err instanceof Error ? err.message : 'unknown error', [apiKey])
    );
    await refundHoldIfNeeded('odin_counsel_unexpected_error');
    return NextResponse.json<OdinCounselTurnResponse>(
      {
        ok: false,
        replyMarkdown: '',
        computeTelemetry: {
          gear: routing.gear,
          subToolsUsed: routing.subTools,
          modelUsed: 'error',
        },
        recalledContext,
        workspaceActions: [],
        memoryProposals: [],
        billingMode: 'offline_reflex',
        sparkCreditsCharged: 0,
        freeManagedTurnsRemaining,
        schema0019Applied,
        persistedToServer: false,
        error: 'Odin Counsel encountered an unexpected error. Any held Spark Credits were refunded.',
      },
      { status: 502 }
    );
  }
}
