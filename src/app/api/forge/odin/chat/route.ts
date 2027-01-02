import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import {
  canDispatchLocalGpu,
  isAlthingEligible,
  normalizeCreatorClassState,
} from '@/lib/constants/classes';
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
  buildFirewallIsolatedPromptContext,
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
import { isValidGuideCueId, type GuideCueId } from '@/lib/guide/field-guide-schema';
import {
  searchLocalAppOperationsKb,
  type OdinOperationalTopicDoc,
  type OdinRouteOperationDoc,
} from '@/lib/odin/app-operations-registry';
import {
  buildKvStablePromptEnvelope,
  runTextLlmWithFreeFailover,
} from '@/lib/odin/odin-llm-router';
import { computeGuildProgression } from '@/lib/progression/guild-progression';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { Creator } from '@/lib/types/database.types';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeTempoPacing,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  OdinAgenticSubTool,
  OdinAudienceScope,
  OdinAvailableProjectOption,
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
  OdinLensMode,
  OdinMemoryConsentMode,
  OdinMemoryEngramRecord,
  OdinMemoryProposal,
  OdinPlatformKbChunkRecord,
  OdinProjectDocKind,
  OdinProjectKnowledgeDocRecord,
  OdinRecalledContextSummary,
  OdinRuntimeClientSensor,
  OdinThreadScope,
  OdinUserSessionSummary,
  OdinVoiceRegister,
  OdinWayfinderAction,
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
const VALID_AUDIENCE_SCOPES = new Set<OdinAudienceScope>([
  'public',
  'maker',
  'staff_ops',
]);
const VALID_PROJECT_DOC_KINDS = new Set<OdinProjectDocKind>([
  'lore_bible',
  'style_mandate',
  'episode_outline',
  'client_oathring_rules',
  'production_notes',
]);
const VALID_THREAD_SCOPES = new Set<OdinThreadScope>([
  'platform_global',
  'project_focused',
]);

const PRIVATE_ODIN_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

function withPrivateHeaders<T extends Response>(response: T): T {
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

function jsonWithPrivateHeaders<T>(
  payload: T,
  init?: { status?: number; headers?: Record<string, string> }
): NextResponse<T> {
  return NextResponse.json<T>(payload, {
    status: init?.status,
    headers: {
      ...PRIVATE_ODIN_HEADERS,
      ...(init?.headers ?? {}),
    },
  });
}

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
  const scopeRaw = trimText(raw.thread_scope, 32) as OdinThreadScope;
  const seriesId = typeof raw.series_id === 'string' ? raw.series_id : null;
  const threadScope: OdinThreadScope | undefined = VALID_THREAD_SCOPES.has(scopeRaw)
    ? scopeRaw
    : seriesId === null
      ? 'platform_global'
      : undefined;
  const lastRouteRaw =
    typeof raw.last_route_pathname === 'string' &&
    raw.last_route_pathname.startsWith('/') &&
    !raw.last_route_pathname.startsWith('//')
      ? raw.last_route_pathname.slice(0, 160)
      : raw.last_route_pathname === null
        ? null
        : undefined;
  return {
    id: raw.id,
    user_id: raw.user_id,
    series_id: seriesId,
    episode_plan_id: typeof raw.episode_plan_id === 'string' ? raw.episode_plan_id : null,
    ...(threadScope ? { thread_scope: threadScope } : {}),
    ...(lastRouteRaw !== undefined ? { last_route_pathname: lastRouteRaw } : {}),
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

function sanitizeClientSensor(raw: unknown): OdinRuntimeClientSensor | null {
  if (!isRecord(raw)) return null;
  const rawPath = typeof raw.currentPathname === 'string' ? raw.currentPathname.trim() : '/';
  const currentPathname =
    rawPath.startsWith('/') && !rawPath.startsWith('//')
      ? rawPath.slice(0, 160).split(/[?#]/)[0] || '/'
      : '/';
  const viewport: 'mobile' | 'desktop' = raw.viewport === 'mobile' ? 'mobile' : 'desktop';
  const activeForgeMode =
    typeof raw.activeForgeMode === 'string' && raw.activeForgeMode.trim()
      ? scrubText(raw.activeForgeMode.trim(), 32)
      : null;
  const activeForgeRoom =
    typeof raw.activeForgeRoom === 'string' && raw.activeForgeRoom.trim()
      ? scrubText(raw.activeForgeRoom.trim(), 32)
      : null;
  return {
    currentPathname,
    viewport,
    ...(activeForgeMode ? { activeForgeMode } : {}),
    ...(activeForgeRoom ? { activeForgeRoom } : {}),
  };
}

function normalizeProjectDocRow(
  raw: unknown,
  expectedUserId: string,
  expectedSeriesId: string
): OdinProjectKnowledgeDocRecord | null {
  if (!isRecord(raw)) return null;
  if (raw.user_id !== expectedUserId || raw.series_id !== expectedSeriesId) return null;
  const id = trimText(raw.id, 64);
  if (!id) return null;
  const kindRaw = trimText(raw.doc_kind, 40) as OdinProjectDocKind;
  const now = new Date().toISOString();
  const safeTitle = scrubText(trimText(raw.title, 120), 120);
  const safeContent = quarantineAndSanitizeUntrustedText(
    typeof raw.content_markdown === 'string' ? raw.content_markdown.slice(0, 32_000) : '',
    { stripUrls: false }
  ).sanitizedText.slice(0, 32_000);
  if (!safeTitle || !safeContent) return null;
  return {
    id,
    series_id: expectedSeriesId,
    user_id: expectedUserId,
    doc_kind: VALID_PROJECT_DOC_KINDS.has(kindRaw) ? kindRaw : 'lore_bible',
    title: safeTitle,
    content_markdown: safeContent,
    is_pinned: Boolean(raw.is_pinned),
    sha256_hash: trimText(raw.sha256_hash, 128),
    created_at: typeof raw.created_at === 'string' ? raw.created_at : now,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : now,
  };
}

function normalizePlatformKbRow(raw: unknown): OdinPlatformKbChunkRecord | null {
  if (!isRecord(raw)) return null;
  const scopeRaw = trimText(raw.audience_scope ?? raw.audienceScope, 24) as OdinAudienceScope;
  if (!VALID_AUDIENCE_SCOPES.has(scopeRaw)) return null;
  const docSlug = trimText(raw.doc_slug ?? raw.docSlug, 96);
  const docTitle = trimText(raw.doc_title ?? raw.docTitle, 140);
  const sectionTitle = trimText(raw.section_title ?? raw.sectionTitle, 140);
  const contentMarkdown =
    typeof raw.content_markdown === 'string'
      ? raw.content_markdown.slice(0, 6000)
      : typeof raw.contentMarkdown === 'string'
        ? raw.contentMarkdown.slice(0, 6000)
        : '';
  if (!docSlug || !docTitle || !contentMarkdown) return null;
  const routePatterns = Array.isArray(raw.route_patterns ?? raw.routePatterns)
    ? ((raw.route_patterns ?? raw.routePatterns) as unknown[])
        .filter((rp): rp is string => typeof rp === 'string' && rp.startsWith('/') && !rp.startsWith('//'))
        .slice(0, 12)
    : [];
  const rawCues = Array.isArray(raw.cue_anchors ?? raw.cueAnchors)
    ? ((raw.cue_anchors ?? raw.cueAnchors) as unknown[])
    : [];
  const cueAnchors: GuideCueId[] = [];
  for (const cue of rawCues) {
    if (typeof cue === 'string' && isValidGuideCueId(cue.trim())) {
      cueAnchors.push(cue.trim() as GuideCueId);
    }
  }
  return {
    ...(typeof raw.id === 'string' ? { id: raw.id } : {}),
    docSlug,
    chunkIndex: clampNumber(raw.chunk_index ?? raw.chunkIndex, 0, 10_000, 0),
    docTitle,
    sectionTitle: sectionTitle || docTitle,
    audienceScope: scopeRaw,
    routePatterns,
    cueAnchors,
    contentMarkdown,
    appVersionTag: trimText(raw.app_version_tag ?? raw.appVersionTag, 32) || 'v22',
    sha256Hash: trimText(raw.sha256_hash ?? raw.sha256Hash, 128),
    ...(typeof raw.updated_at === 'string' ? { updatedAt: raw.updated_at } : {}),
  };
}

function buildLocalFallbackPlatformKbChunks(input: {
  matchedRoutes: ReadonlyArray<OdinRouteOperationDoc>;
  matchedTopics: ReadonlyArray<OdinOperationalTopicDoc>;
  viewport: 'mobile' | 'desktop';
  hasOpsAccess: boolean;
}): OdinPlatformKbChunkRecord[] {
  const chunks: OdinPlatformKbChunkRecord[] = [];
  for (const topic of input.matchedTopics.slice(0, 3)) {
    if (topic.audienceScope === 'staff_ops' && !input.hasOpsAccess) continue;
    const steps = input.viewport === 'mobile' ? topic.mobileSteps : topic.desktopSteps;
    chunks.push({
      docSlug: `topic/${topic.topicId}`,
      chunkIndex: 0,
      docTitle: topic.title,
      sectionTitle: input.viewport === 'mobile' ? 'Mobile Guide' : 'Desktop Guide',
      audienceScope: topic.audienceScope,
      routePatterns: topic.routePatterns,
      cueAnchors: topic.cueAnchors,
      contentMarkdown: [topic.summary, ...steps.map((s) => `- ${s}`), ...topic.troubleshootingTips].join('\n'),
      appVersionTag: 'v22-local',
      sha256Hash: '',
    });
  }
  for (const route of input.matchedRoutes.slice(0, 2)) {
    if (route.audienceScope === 'staff_ops' && !input.hasOpsAccess) continue;
    const steps = input.viewport === 'mobile' ? route.mobileSteps : route.desktopSteps;
    chunks.push({
      docSlug: `route${route.routePattern}`,
      chunkIndex: 0,
      docTitle: route.title,
      sectionTitle: route.routePattern,
      audienceScope: route.audienceScope,
      routePatterns: [route.routePattern],
      cueAnchors: [],
      contentMarkdown: [route.summary, ...steps.map((s) => `- ${s}`), ...route.troubleshootingTips].join('\n'),
      appVersionTag: 'v22-local',
      sha256Hash: '',
    });
  }
  return chunks;
}

function formatRuntimeSensorForPrompt(input: {
  clientSensor: OdinRuntimeClientSensor | null;
  userSessionSummary: OdinUserSessionSummary;
  lensMode: OdinLensMode;
}): string {
  const lines: string[] = [
    `Route: ${input.clientSensor?.currentPathname ?? '/'}`,
    `Viewport: ${input.clientSensor?.viewport ?? 'desktop'}`,
    `Lens: ${input.lensMode}`,
    `Auth: signed_in`,
    `Profile Class: ${input.userSessionSummary.profileClass ?? 'collector'}`,
    `Maker Level: Lv. ${input.userSessionSummary.makerLevel ?? 1}`,
    `Althing Eligible: ${input.userSessionSummary.isAlthingEligible ? 'yes' : 'no'}`,
    `Local GPU Eligible: ${input.userSessionSummary.canDispatchLocalGpu ? 'yes' : 'no'}`,
    `Staff Ops Access: ${input.userSessionSummary.hasOpsAccess ? 'yes' : 'no'}`,
  ];
  if (typeof input.userSessionSummary.sparkAvailable === 'number') {
    lines.push(`Spark Credits Available: ${input.userSessionSummary.sparkAvailable}`);
  }
  if (input.userSessionSummary.connectedByokProviders && input.userSessionSummary.connectedByokProviders.length > 0) {
    lines.push(`Connected BYOK Providers: ${input.userSessionSummary.connectedByokProviders.slice(0, 8).join(', ')}`);
  }
  if (input.userSessionSummary.missingSecondaryGates && input.userSessionSummary.missingSecondaryGates.length > 0) {
    lines.push(`Missing Secondary Rank Gates: ${input.userSessionSummary.missingSecondaryGates.slice(0, 4).join('; ')}`);
  }
  if (input.lensMode === 'project_focused') {
    if (input.clientSensor?.activeForgeMode) {
      lines.push(`Active Forge Mode: ${input.clientSensor.activeForgeMode}`);
    }
    if (input.clientSensor?.activeForgeRoom) {
      lines.push(`Active Forge Room: ${input.clientSensor.activeForgeRoom}`);
    }
  }
  return `<runtime_session_sensor>\n${quarantineAndSanitizeUntrustedText(lines.join('\n'), { stripUrls: true }).sanitizedText}\n</runtime_session_sensor>`;
}

async function hydrateUserSessionAndProjects(params: {
  readDb: SupabaseClient;
  authSupabase: SupabaseClient;
  userId: string;
  userEmail: string | null;
}): Promise<{
  availableProjects: OdinAvailableProjectOption[];
  userSessionSummary: OdinUserSessionSummary;
  hasOpsAccess: boolean;
  isCurator: boolean;
  makerLevel: number;
}> {
  const [staffSession, creatorRes, walletRes, byokRes, bountySubsRes] = await Promise.all([
    getStaffSession(),
    params.authSupabase
      .from('creators')
      .select('*')
      .eq('auth_user_id', params.userId)
      .maybeSingle(),
    params.authSupabase
      .from('spark_credit_wallets')
      .select('available_credits')
      .eq('user_id', params.userId)
      .maybeSingle(),
    params.authSupabase
      .from('maker_provider_connections')
      .select('provider')
      .eq('user_id', params.userId)
      .eq('is_active', true)
      .limit(20),
    params.readDb
      .from('canon_bounty_submissions')
      .select('id, status')
      .eq('submitter_user_id', params.userId)
      .limit(100),
  ]);

  const hasOpsAccess = Boolean(staffSession.hasOpsAccess);
  const isCurator = Boolean(
    isUserAdmin(params.userEmail ?? null) || staffSession.isSuperCurator
  );
  const creator =
    !creatorRes.error && isRecord(creatorRes.data)
      ? (creatorRes.data as unknown as Creator)
      : null;
  const classState = normalizeCreatorClassState(creator);

  let sparkAvailable: number | undefined;
  if (!walletRes.error && isRecord(walletRes.data)) {
    sparkAvailable = clampNumber(walletRes.data.available_credits, 0, 10_000_000, 0);
  }

  const providerSet = new Set<string>();
  if (!byokRes.error && Array.isArray(byokRes.data)) {
    for (const row of byokRes.data) {
      if (isRecord(row) && typeof row.provider === 'string' && row.provider.trim()) {
        providerSet.add(row.provider.trim().slice(0, 40));
      }
    }
  }

  let availableProjects: OdinAvailableProjectOption[] = [];
  let missingSecondaryGates: string[] | undefined;

  if (creator && typeof creator.id === 'string') {
    let seriesRows: Array<Record<string, unknown>> = [];
    const primarySeriesRes = await params.readDb
      .from('series')
      .select(
        'id, title, slug, genre_tags, primary_aspect_ratio, usco_human_authorship_verified, endorsement_consistency, endorsement_lore, endorsement_sound'
      )
      .eq('creator_id', creator.id)
      .order('updated_at', { ascending: false })
      .limit(50);

    if (primarySeriesRes.error && isMissingColumnError(primarySeriesRes.error)) {
      const fallbackSeriesRes = await params.readDb
        .from('series')
        .select('id, title, slug, genre_tags, primary_aspect_ratio')
        .eq('creator_id', creator.id)
        .order('updated_at', { ascending: false })
        .limit(50);
      if (!fallbackSeriesRes.error && Array.isArray(fallbackSeriesRes.data)) {
        seriesRows = (fallbackSeriesRes.data as unknown[]).filter(isRecord);
      }
    } else if (!primarySeriesRes.error && Array.isArray(primarySeriesRes.data)) {
      seriesRows = (primarySeriesRes.data as unknown[]).filter(isRecord);
    }

    const seriesIds: string[] = [];
    let uscoVerifiedCount = 0;
    let totalEndorsements = 0;
    for (const row of seriesRows) {
      if (typeof row.id !== 'string' || typeof row.title !== 'string' || typeof row.slug !== 'string') {
        continue;
      }
      seriesIds.push(row.id);
      if (row.usco_human_authorship_verified) uscoVerifiedCount += 1;
      totalEndorsements +=
        clampNumber(row.endorsement_consistency, 0, 1_000_000, 0) +
        clampNumber(row.endorsement_lore, 0, 1_000_000, 0) +
        clampNumber(row.endorsement_sound, 0, 1_000_000, 0);
      availableProjects.push({
        id: row.id,
        title: trimText(row.title, 120) || 'Untitled Series',
        slug: trimText(row.slug, 120),
        ...(Array.isArray(row.genre_tags)
          ? { genreTags: row.genre_tags.filter((g): g is string => typeof g === 'string').slice(0, 8) }
          : {}),
        ...(typeof row.primary_aspect_ratio === 'string'
          ? { primaryAspectRatio: row.primary_aspect_ratio }
          : {}),
      });
    }

    let episodeCount = 0;
    let showBibleCount = 0;
    if (seriesIds.length > 0) {
      const [episodesRes, biblesRes] = await Promise.all([
        params.readDb
          .from('episodes')
          .select('id', { count: 'exact', head: true })
          .in('series_id', seriesIds),
        params.readDb
          .from('show_bibles')
          .select('series_id')
          .in('series_id', seriesIds),
      ]);
      if (!episodesRes.error && typeof episodesRes.count === 'number') {
        episodeCount = episodesRes.count;
      }
      if (!biblesRes.error && Array.isArray(biblesRes.data)) {
        const distinct = new Set<string>();
        for (const b of biblesRes.data) {
          if (isRecord(b) && typeof b.series_id === 'string') distinct.add(b.series_id);
        }
        showBibleCount = distinct.size;
      }
    }

    let bountySubmissionsCount = 0;
    let acceptedCanonCount = 0;
    if (!bountySubsRes.error && Array.isArray(bountySubsRes.data)) {
      bountySubmissionsCount = bountySubsRes.data.length;
      acceptedCanonCount = bountySubsRes.data.filter(
        (sub) => isRecord(sub) && sub.status === 'accepted_canon'
      ).length;
    }

    const progression = computeGuildProgression({
      creator,
      seriesCount: seriesIds.length,
      episodeCount,
      showBibleCount,
      uscoVerifiedCount,
      totalEndorsements,
      bountySubmissionsCount,
      acceptedCanonCount,
      isCurator,
    });
    missingSecondaryGates = progression.missingSecondaryGates;
  } else {
    availableProjects = [];
  }

  const makerLevel = isCurator ? Math.max(classState.maker_level, 5) : classState.maker_level;
  const userSessionSummary: OdinUserSessionSummary = {
    isAuthenticated: true,
    profileClass: classState.profile_class,
    makerLevel,
    ...(missingSecondaryGates ? { missingSecondaryGates } : {}),
    isAlthingEligible: isAlthingEligible({
      profileClass: classState.profile_class,
      makerLevel,
      creatorTier: creator?.tier ?? null,
      studioBridgeEligible: classState.studio_bridge_eligible,
      isCurator,
    }),
    canDispatchLocalGpu: canDispatchLocalGpu({ makerLevel, isCurator }),
    ...(sparkAvailable !== undefined ? { sparkAvailable } : {}),
    connectedByokProviders: Array.from(providerSet),
    hasOpsAccess,
  };

  return {
    availableProjects,
    userSessionSummary,
    hasOpsAccess,
    isCurator,
    makerLevel,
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
    ...(Array.isArray(recalledRaw.platformKbTitles)
      ? {
          platformKbTitles: recalledRaw.platformKbTitles.filter(
            (x): x is string => typeof x === 'string'
          ),
        }
      : {}),
    ...(Array.isArray(recalledRaw.projectDocTitles)
      ? {
          projectDocTitles: recalledRaw.projectDocTitles.filter(
            (x): x is string => typeof x === 'string'
          ),
        }
      : {}),
  };

  const wayfinderActions: OdinWayfinderAction[] | undefined = Array.isArray(raw.wayfinder_actions_json)
    ? (raw.wayfinder_actions_json as unknown[])
        .filter(
          (w): w is Record<string, unknown> =>
            isRecord(w) &&
            typeof w.label === 'string' &&
            typeof w.targetHref === 'string' &&
            w.targetHref.startsWith('/') &&
            !w.targetHref.startsWith('//')
        )
        .map((w, idx) => ({
          actionId: typeof w.actionId === 'string' ? w.actionId.slice(0, 48) : `wf-${idx + 1}`,
          label: trimText(w.label, 64),
          targetHref: String(w.targetHref).slice(0, 180),
          ...(typeof w.cueAnchor === 'string' && isValidGuideCueId(w.cueAnchor)
            ? { cueAnchor: w.cueAnchor as GuideCueId }
            : {}),
          ...(w.openFieldGuide === true ? { openFieldGuide: true } : {}),
          ...(typeof w.badge === 'string' ? { badge: trimText(w.badge, 24) } : {}),
        }))
        .slice(0, 3)
    : undefined;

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
    ...(wayfinderActions && wayfinderActions.length > 0
      ? { wayfinder_actions_json: wayfinderActions }
      : {}),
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
  seriesId: string | null;
  lensMode: OdinLensMode;
  lastRoutePathname: string | null;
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
  schema0020ColumnsApplied: boolean;
  persistedToServer: boolean;
}> {
  const { admin } = params;
  const isAppGuide = params.lensMode === 'app_guide' || params.seriesId === null;
  const threadScope: OdinThreadScope = isAppGuide ? 'platform_global' : 'project_focused';
  const safeWorkspaceActions = isAppGuide ? [] : params.workspaceActions;
  const safeMemoryProposals = isAppGuide
    ? params.memoryProposals.filter((p) => p.scope === 'user_global')
    : params.memoryProposals;

  if (!admin) {
    return {
      thread: null,
      userMessage: null,
      assistantMessage: null,
      stagedMemoryProposals: safeMemoryProposals,
      schema0019Applied: true,
      schema0020ColumnsApplied: true,
      persistedToServer: false,
    };
  }

  const now = new Date().toISOString();
  let thread = params.existingThread;
  let schema0020ColumnsApplied = true;

  if (!thread) {
    const titleSeed =
      scrubText(params.userContent, 56) ||
      (isAppGuide ? 'Odin Wayfinder' : 'Director Counsel');
    const baseInsertPayload: Record<string, unknown> = {
      user_id: params.userId,
      series_id: isAppGuide ? null : params.seriesId,
      episode_plan_id: isAppGuide ? null : params.episodePlanId,
      title: titleSeed,
      voice_register: params.voiceRegister,
      memory_consent_mode: params.memoryConsentMode,
      default_compute_mode: params.computeOverride,
      message_count: 0,
      last_message_at: now,
      updated_at: now,
    };

    let insertRes = await admin
      .from('odin_chat_threads')
      .insert({
        ...baseInsertPayload,
        thread_scope: threadScope,
        last_route_pathname: params.lastRoutePathname,
      })
      .select('*')
      .single();

    if (insertRes.error && isMissingColumnError(insertRes.error)) {
      schema0020ColumnsApplied = false;
      insertRes = await admin
        .from('odin_chat_threads')
        .insert(baseInsertPayload)
        .select('*')
        .single();
    }

    if (insertRes.error) {
      if (isMissingSchemaError(insertRes.error)) {
        return {
          thread: null,
          userMessage: null,
          assistantMessage: null,
          stagedMemoryProposals: safeMemoryProposals,
          schema0019Applied: false,
          schema0020ColumnsApplied: false,
          persistedToServer: false,
        };
      }
      console.warn('[api/forge/odin/chat] thread insert warning:', insertRes.error.message);
      return {
        thread: null,
        userMessage: null,
        assistantMessage: null,
        stagedMemoryProposals: safeMemoryProposals,
        schema0019Applied: true,
        schema0020ColumnsApplied,
        persistedToServer: false,
      };
    }
    thread = normalizeThreadRow(insertRes.data);
  }

  if (!thread) {
    return {
      thread: null,
      userMessage: null,
      assistantMessage: null,
      stagedMemoryProposals: safeMemoryProposals,
      schema0019Applied: true,
      schema0020ColumnsApplied,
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
      focused_shot_id: isAppGuide ? null : params.focusedShotId,
      focused_take_id: isAppGuide ? null : params.focusedTakeId,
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
        stagedMemoryProposals: safeMemoryProposals,
        schema0019Applied: false,
        schema0020ColumnsApplied: false,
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
      focused_shot_id: isAppGuide ? null : params.focusedShotId,
      focused_take_id: isAppGuide ? null : params.focusedTakeId,
      compute_gear_used: params.computeTelemetry.gear,
      compute_telemetry_json: params.computeTelemetry,
      action_proposals_json: safeWorkspaceActions,
      memory_proposals_json: safeMemoryProposals,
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
        stagedMemoryProposals: safeMemoryProposals,
        schema0019Applied: false,
        schema0020ColumnsApplied: false,
        persistedToServer: false,
      };
    }
    console.warn('[api/forge/odin/chat] assistant message insert warning:', assistantInsertRes.error.message);
  }

  const userMessage = normalizeMessageRow(userInsertRes.data);
  const assistantMessage = normalizeMessageRow(assistantInsertRes.data);

  const stagedMemoryProposals: OdinMemoryProposal[] = [];
  if (params.memoryConsentMode !== 'off' && safeMemoryProposals.length > 0) {
    for (const proposal of safeMemoryProposals) {
      const targetSeriesId =
        !isAppGuide && proposal.scope === 'series_only' ? params.seriesId : null;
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

  const baseUpdatePayload: Record<string, unknown> = {
    episode_plan_id: isAppGuide ? null : params.episodePlanId ?? thread.episode_plan_id,
    voice_register: params.voiceRegister,
    memory_consent_mode: params.memoryConsentMode,
    default_compute_mode: params.computeOverride,
    message_count: nextMessageCount,
    rolling_summary: nextRollingSummary,
    last_message_at: now,
    updated_at: now,
  };

  let updateRes = await admin
    .from('odin_chat_threads')
    .update({
      ...baseUpdatePayload,
      thread_scope: threadScope,
      last_route_pathname: params.lastRoutePathname,
    })
    .eq('id', thread.id)
    .eq('user_id', params.userId)
    .select('*')
    .single();

  if (updateRes.error && isMissingColumnError(updateRes.error)) {
    schema0020ColumnsApplied = false;
    updateRes = await admin
      .from('odin_chat_threads')
      .update(baseUpdatePayload)
      .eq('id', thread.id)
      .eq('user_id', params.userId)
      .select('*')
      .single();
  }

  if (updateRes.error && !isMissingSchemaError(updateRes.error)) {
    console.warn('[api/forge/odin/chat] thread update warning:', updateRes.error.message);
  }

  return {
    thread: normalizeThreadRow(updateRes.data) ?? thread,
    userMessage,
    assistantMessage,
    stagedMemoryProposals,
    schema0019Applied: true,
    schema0020ColumnsApplied,
    persistedToServer: Boolean(userMessage || assistantMessage),
  };
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return withPrivateHeaders(authPrecheck.response);

  const rate = checkGeneralRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    return jsonWithPrivateHeaders<OdinCounselGetResponse>(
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

  const rawSeriesId = (
    request.nextUrl.searchParams.get('seriesId') ??
    request.nextUrl.searchParams.get('series_id') ??
    ''
  ).trim();
  const requestedLens = (request.nextUrl.searchParams.get('lensMode') ?? '').trim();
  const isAppGuideRequest =
    requestedLens === 'app_guide' || !rawSeriesId || rawSeriesId === 'app_guide';

  let effectiveLensMode: OdinLensMode = 'app_guide';
  let effectiveSeriesId: string | null = null;
  let scopedDb = authPrecheck.supabase;

  if (!isAppGuideRequest) {
    const auth = await authorizeForgeSeriesAccess(rawSeriesId);
    if (!auth.ok) return withPrivateHeaders(auth.response);
    effectiveLensMode = 'project_focused';
    effectiveSeriesId = rawSeriesId;
    scopedDb = auth.db;
  }

  const requestedThreadId = (request.nextUrl.searchParams.get('threadId') ?? '').trim();
  const readDb = createAdminClient() ?? scopedDb;
  const userId = authPrecheck.user.id;

  const hydratePromise = hydrateUserSessionAndProjects({
    readDb,
    authSupabase: authPrecheck.supabase,
    userId,
    userEmail: authPrecheck.user.email ?? null,
  });

  const buildThreadQuery = (useThreadScope: boolean) => {
    const q = readDb.from('odin_chat_threads').select('*').eq('user_id', userId);
    if (requestedThreadId && UUID_RE.test(requestedThreadId)) {
      const byId = q.eq('id', requestedThreadId);
      return effectiveSeriesId === null
        ? byId.is('series_id', null).maybeSingle()
        : byId.eq('series_id', effectiveSeriesId).maybeSingle();
    }
    const scoped =
      effectiveSeriesId === null
        ? useThreadScope
          ? q.is('series_id', null).eq('thread_scope', 'platform_global')
          : q.is('series_id', null)
        : q.eq('series_id', effectiveSeriesId);
    return scoped.order('last_message_at', { ascending: false }).limit(1).maybeSingle();
  };

  const memoriesQuery =
    effectiveSeriesId === null
      ? readDb
          .from('odin_memory_engrams')
          .select(
            'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
          )
          .eq('user_id', userId)
          .in('status', ['active', 'pending_consent'])
          .is('series_id', null)
          .in('engram_kind', ['taste_preference', 'workflow_habit'])
          .order('updated_at', { ascending: false })
          .limit(80)
      : readDb
          .from('odin_memory_engrams')
          .select(
            'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
          )
          .eq('user_id', userId)
          .in('status', ['active', 'pending_consent'])
          .or(`series_id.is.null,series_id.eq.${effectiveSeriesId}`)
          .order('updated_at', { ascending: false })
          .limit(80);

  const projectDocsPromise =
    effectiveLensMode === 'project_focused' && effectiveSeriesId
      ? readDb
          .from('odin_project_knowledge_docs')
          .select(
            'id, series_id, user_id, doc_kind, title, content_markdown, is_pinned, sha256_hash, created_at, updated_at'
          )
          .eq('user_id', userId)
          .eq('series_id', effectiveSeriesId)
          .order('is_pinned', { ascending: false })
          .order('updated_at', { ascending: false })
          .limit(15)
      : Promise.resolve({ data: null, error: null });

  const kbProbePromise =
    effectiveLensMode === 'app_guide'
      ? readDb.from('odin_platform_kb_chunks').select('id').limit(1)
      : Promise.resolve({ data: null, error: null });

  const [initialThreadRes, memoriesRes, freeCountRes, hydration, projectDocsRes, kbProbeRes] =
    await Promise.all([
      buildThreadQuery(effectiveSeriesId === null),
      memoriesQuery,
      fetchFreeDailyTurnsUsed({ db: readDb, userId }),
      hydratePromise,
      projectDocsPromise,
      kbProbePromise,
    ]);

  let threadRes = initialThreadRes;
  let schema0020Applied = true;
  if (threadRes.error && isMissingColumnError(threadRes.error)) {
    schema0020Applied = false;
    threadRes = await buildThreadQuery(false);
  }
  if (projectDocsRes.error && isMissingSchemaError(projectDocsRes.error)) {
    schema0020Applied = false;
  }
  if (kbProbeRes.error && isMissingSchemaError(kbProbeRes.error)) {
    schema0020Applied = false;
  }
  void kbProbeRes;

  const schemaMissing =
    Boolean(threadRes.error && isMissingSchemaError(threadRes.error)) ||
    Boolean(memoriesRes.error && isMissingSchemaError(memoriesRes.error)) ||
    freeCountRes.schemaMissing;

  if (schemaMissing) {
    const usedFallback = getFallbackFreeDailyUsedCount(userId);
    return jsonWithPrivateHeaders<OdinCounselGetResponse>({
      ok: true,
      thread: null,
      messages: [],
      activeMemories: [],
      pendingMemories: [],
      freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - usedFallback),
      schema0019Applied: false,
      schema0020Applied: false,
      lensMode: effectiveLensMode,
      availableProjects: hydration.availableProjects,
      ...(effectiveLensMode === 'project_focused' ? { projectDocs: [], projectDocsCount: 0 } : {}),
      userSessionSummary: hydration.userSessionSummary,
    });
  }

  if (threadRes.error || memoriesRes.error) {
    console.warn(
      '[api/forge/odin/chat] GET hydration warning:',
      threadRes.error?.message ?? memoriesRes.error?.message
    );
    return jsonWithPrivateHeaders<OdinCounselGetResponse>(
      {
        ok: false,
        thread: null,
        messages: [],
        activeMemories: [],
        pendingMemories: [],
        freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used),
        schema0019Applied: true,
        schema0020Applied,
        lensMode: effectiveLensMode,
        availableProjects: hydration.availableProjects,
        userSessionSummary: hydration.userSessionSummary,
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
      return jsonWithPrivateHeaders<OdinCounselGetResponse>({
        ok: true,
        thread: null,
        messages: [],
        activeMemories: [],
        pendingMemories: [],
        freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used),
        schema0019Applied: false,
        schema0020Applied: false,
        lensMode: effectiveLensMode,
        availableProjects: hydration.availableProjects,
        userSessionSummary: hydration.userSessionSummary,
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
    .filter((e): e is OdinMemoryEngramRecord => {
      if (!e || e.user_id !== userId) return false;
      if (effectiveLensMode === 'app_guide') {
        return (
          e.series_id === null &&
          (e.engram_kind === 'taste_preference' || e.engram_kind === 'workflow_habit')
        );
      }
      return true;
    });

  const projectDocs: OdinProjectKnowledgeDocRecord[] =
    effectiveLensMode === 'project_focused' &&
    effectiveSeriesId &&
    !projectDocsRes.error &&
    Array.isArray(projectDocsRes.data)
      ? projectDocsRes.data
          .map((row) => normalizeProjectDocRow(row, userId, effectiveSeriesId))
          .filter((doc): doc is OdinProjectKnowledgeDocRecord => doc !== null)
      : [];

  return jsonWithPrivateHeaders<OdinCounselGetResponse>({
    ok: true,
    thread,
    messages,
    activeMemories: allMemories.filter((m) => m.status === 'active'),
    pendingMemories: allMemories.filter((m) => m.status === 'pending_consent'),
    freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used),
    schema0019Applied: true,
    schema0020Applied,
    lensMode: effectiveLensMode,
    availableProjects: hydration.availableProjects,
    ...(effectiveLensMode === 'project_focused'
      ? { projectDocs, projectDocsCount: projectDocs.length }
      : {}),
    userSessionSummary: hydration.userSessionSummary,
  });
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return withPrivateHeaders(authPrecheck.response);

  const generalRate = checkGeneralRateLimit(authPrecheck.user.id);
  if (!generalRate.allowed) {
    return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
  if (!parsedBody.ok) return withPrivateHeaders(parsedBody.response);

  const body = parsedBody.data;
  const requestedLensRaw =
    body.lensMode === 'app_guide'
      ? 'app_guide'
      : body.lensMode === 'project_focused'
        ? 'project_focused'
        : null;
  const rawSeriesId = extractSeriesId(body);
  const isAppGuideRequest =
    requestedLensRaw === 'app_guide' || !rawSeriesId || rawSeriesId === 'app_guide';

  let effectiveLensMode: OdinLensMode = 'app_guide';
  let effectiveSeriesId: string | null = null;
  let scopedDb = authPrecheck.supabase;
  let seriesRecord: { title?: string | null; genre_tags?: string[] | null; primary_aspect_ratio?: string | null } | null = null;
  let authIsCurator = false;
  let authMakerLevel: number | null = null;

  if (!isAppGuideRequest) {
    const auth = await authorizeForgeSeriesAccess(rawSeriesId);
    if (!auth.ok) return withPrivateHeaders(auth.response);
    effectiveLensMode = 'project_focused';
    effectiveSeriesId = rawSeriesId;
    scopedDb = auth.db;
    seriesRecord = auth.series;
    authIsCurator = auth.isCurator;
    authMakerLevel = auth.creator?.maker_level ?? null;
  }

  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!rawMessage || rawMessage.length > 4000) {
    return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
      {
        ok: false,
        replyMarkdown: '',
        computeTelemetry: { gear: 'instant_reflex', subToolsUsed: [], modelUsed: 'validation' },
        recalledContext: { shotDnaTitles: [], runeTitles: [], memorySummaries: [], crownRigRates: [] },
        workspaceActions: [],
        memoryProposals: [],
        lensMode: effectiveLensMode,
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
    effectiveLensMode === 'project_focused' &&
    typeof body.episodePlanId === 'string' &&
    UUID_RE.test(body.episodePlanId.trim())
      ? body.episodePlanId.trim()
      : null;
  const requestedShotId =
    effectiveLensMode === 'project_focused' &&
    typeof body.focusedShotId === 'string' &&
    UUID_RE.test(body.focusedShotId.trim())
      ? body.focusedShotId.trim()
      : null;
  const requestedTakeId =
    effectiveLensMode === 'project_focused' &&
    typeof body.focusedTakeId === 'string' &&
    UUID_RE.test(body.focusedTakeId.trim())
      ? body.focusedTakeId.trim()
      : null;

  const clientSensor = sanitizeClientSensor(body.clientSensor);
  const attachment =
    effectiveLensMode === 'project_focused' ? sanitizeAttachment(body.attachment) : null;
  const workspaceDigest =
    effectiveLensMode === 'project_focused' ? sanitizeWorkspaceDigest(body.workspaceDigest) : null;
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
  const readDb = admin ?? scopedDb;

  const hydration = await hydrateUserSessionAndProjects({
    readDb,
    authSupabase: authPrecheck.supabase,
    userId,
    userEmail: authPrecheck.user.email ?? null,
  });
  const hasOpsAccess = hydration.hasOpsAccess;
  const isCurator = authIsCurator || hydration.isCurator;
  const effectiveMakerLevel = authMakerLevel ?? hydration.makerLevel;
  const allowedKbScopes: OdinAudienceScope[] = hasOpsAccess
    ? ['public', 'maker', 'staff_ops']
    : ['public', 'maker'];

  const localKb = searchLocalAppOperationsKb({
    query: cleanMessage,
    currentPathname: clientSensor?.currentPathname,
    viewport: clientSensor?.viewport,
    includeStaffOps: hasOpsAccess,
    userSessionSummary: hydration.userSessionSummary,
  });

  const seriesGenres =
    effectiveLensMode === 'project_focused'
      ? workspaceDigest?.seriesGenres && workspaceDigest.seriesGenres.length > 0
        ? workspaceDigest.seriesGenres
        : seriesRecord?.genre_tags ?? []
      : [];
  const mediumTag = workspaceDigest?.mediumTag ?? inferMediumTag(seriesGenres);
  const targetEngine =
    effectiveLensMode === 'project_focused'
      ? workspaceDigest?.shotCards.find((s) => s.id === requestedShotId)?.target_model?.toLowerCase() ||
        workspaceDigest?.shotCards[0]?.target_model?.toLowerCase() ||
        'all'
      : 'all';

  const isProjectFocused = effectiveLensMode === 'project_focused' && effectiveSeriesId !== null;
  const activeSeriesIdForQuery = effectiveSeriesId ?? '';

  const buildPostThreadQuery = (useThreadScope: boolean) => {
    const q = readDb.from('odin_chat_threads').select('*').eq('user_id', userId);
    if (requestedThreadId) {
      const byId = q.eq('id', requestedThreadId);
      return isProjectFocused
        ? byId.eq('series_id', activeSeriesIdForQuery).maybeSingle()
        : byId.is('series_id', null).maybeSingle();
    }
    const scoped = isProjectFocused
      ? q.eq('series_id', activeSeriesIdForQuery)
      : useThreadScope
        ? q.is('series_id', null).eq('thread_scope', 'platform_global')
        : q.is('series_id', null);
    return scoped.order('last_message_at', { ascending: false }).limit(1).maybeSingle();
  };

  const memoryHashesQuery = isProjectFocused
    ? readDb
        .from('odin_memory_engrams')
        .select(
          'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
        )
        .eq('user_id', userId)
        .in('status', ['active', 'pending_consent'])
        .or(`series_id.is.null,series_id.eq.${activeSeriesIdForQuery}`)
        .order('updated_at', { ascending: false })
        .limit(40)
    : readDb
        .from('odin_memory_engrams')
        .select(
          'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
        )
        .eq('user_id', userId)
        .in('status', ['active', 'pending_consent'])
        .is('series_id', null)
        .in('engram_kind', ['taste_preference', 'workflow_habit'])
        .order('updated_at', { ascending: false })
        .limit(40);

  // Parallel context recall strictly respecting App Guide vs Project Focused Context Firewall
  const [
    platformKbRpcRes,
    projectDocsRpcRes,
    shotDnaRpcRes,
    seriesRunesRes,
    makerRunesRes,
    globalRunesRes,
    memoryRpcRes,
    allUserMemoryHashesRes,
    prefPairsRes,
    freeCountRes,
    initialPostThreadRes,
    verifiedShotRes,
    verifiedTakeRes,
    verifiedPlanRes,
    dbPlanRes,
    dbShotsRes,
    dbAssetsRes,
  ] = await Promise.all([
    readDb.rpc('match_odin_platform_kb', {
      query_embedding: null,
      query_text: cleanMessage,
      allowed_scopes: allowedKbScopes,
      match_limit: 4,
    }),
    isProjectFocused
      ? readDb.rpc('match_odin_project_knowledge', {
          p_user_id: userId,
          p_series_id: activeSeriesIdForQuery,
          query_embedding: null,
          query_text: cleanMessage,
          match_limit: 4,
        })
      : Promise.resolve({ data: null, error: null }),
    isProjectFocused
      ? readDb.rpc('match_odin_shot_dna', {
          query_embedding: null,
          query_text: cleanMessage,
          filter_medium: mediumTag,
          match_limit: 3,
        })
      : Promise.resolve({ data: null, error: null }),
    isProjectFocused
      ? readDb
          .from('odin_knowledge_directory')
          .select('*')
          .eq('scope', 'series')
          .eq('status', 'active')
          .eq('golden_eval_passed', true)
          .eq('series_id', activeSeriesIdForQuery)
          .order('updated_at', { ascending: false })
          .limit(25)
      : Promise.resolve({ data: [], error: null }),
    isProjectFocused
      ? readDb
          .from('odin_knowledge_directory')
          .select('*')
          .eq('scope', 'maker')
          .eq('status', 'active')
          .eq('golden_eval_passed', true)
          .eq('owner_user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(25)
      : Promise.resolve({ data: [], error: null }),
    isProjectFocused
      ? readDb
          .from('odin_knowledge_directory')
          .select('*')
          .eq('scope', 'global')
          .eq('status', 'active')
          .eq('golden_eval_passed', true)
          .order('updated_at', { ascending: false })
          .limit(25)
      : Promise.resolve({ data: [], error: null }),
    readDb.rpc('match_odin_memory_engrams', {
      p_user_id: userId,
      p_series_id: effectiveSeriesId,
      query_embedding: null,
      query_text: cleanMessage,
      match_limit: 4,
    }),
    memoryHashesQuery,
    isProjectFocused
      ? readDb
          .from('odin_take_preference_pairs')
          .select('motion_blueprint_slug, rejected_take_count')
          .eq('user_id', userId)
          .not('motion_blueprint_slug', 'is', null)
          .order('created_at', { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [], error: null }),
    fetchFreeDailyTurnsUsed({ db: readDb, userId }),
    buildPostThreadQuery(!isProjectFocused),
    isProjectFocused && requestedShotId
      ? scopedDb
          .from('forge_shot_cards')
          .select('id')
          .eq('id', requestedShotId)
          .eq('series_id', activeSeriesIdForQuery)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isProjectFocused && requestedTakeId
      ? scopedDb
          .from('forge_shot_takes')
          .select('id')
          .eq('id', requestedTakeId)
          .eq('series_id', activeSeriesIdForQuery)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isProjectFocused && requestedEpisodePlanId
      ? scopedDb
          .from('forge_episode_plans')
          .select('id')
          .eq('id', requestedEpisodePlanId)
          .eq('series_id', activeSeriesIdForQuery)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isProjectFocused && !workspaceDigest
      ? scopedDb
          .from('forge_episode_plans')
          .select('*')
          .eq('series_id', activeSeriesIdForQuery)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isProjectFocused && !workspaceDigest
      ? scopedDb
          .from('forge_shot_cards')
          .select('*')
          .eq('series_id', activeSeriesIdForQuery)
          .order('shot_number', { ascending: true })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
    isProjectFocused && !workspaceDigest
      ? scopedDb
          .from('forge_world_assets')
          .select('*')
          .eq('series_id', activeSeriesIdForQuery)
          .order('sort_order', { ascending: true })
          .limit(20)
      : Promise.resolve({ data: [], error: null }),
  ]);

  let threadRes = initialPostThreadRes;
  let schema0020Applied = !(
    (platformKbRpcRes.error && isMissingSchemaError(platformKbRpcRes.error)) ||
    (projectDocsRpcRes.error && isMissingSchemaError(projectDocsRpcRes.error))
  );

  if (threadRes.error && isMissingColumnError(threadRes.error)) {
    schema0020Applied = false;
    threadRes = await buildPostThreadQuery(false);
  }

  const schema0019Applied = !(
    (memoryRpcRes.error && isMissingSchemaError(memoryRpcRes.error)) ||
    (allUserMemoryHashesRes.error && isMissingSchemaError(allUserMemoryHashesRes.error)) ||
    (threadRes.error && isMissingSchemaError(threadRes.error)) ||
    freeCountRes.schemaMissing
  );

  // Reject explicit foreign/missing threadId when schema 0019 is active
  let existingThread = normalizeThreadRow(threadRes.data);
  if (schema0019Applied && requestedThreadId && !existingThread) {
    return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
      {
        ok: false,
        replyMarkdown: '',
        computeTelemetry: { gear: 'instant_reflex', subToolsUsed: [], modelUsed: 'auth' },
        recalledContext: { shotDnaTitles: [], runeTitles: [], memorySummaries: [], crownRigRates: [] },
        workspaceActions: [],
        memoryProposals: [],
        lensMode: effectiveLensMode,
        billingMode: 'offline_reflex',
        sparkCreditsCharged: 0,
        freeManagedTurnsRemaining: Math.max(0, ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used),
        schema0019Applied: true,
        schema0020Applied,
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

  // Normalize Platform KB chunks (DB hybrid RPC -> local registry fallback)
  let platformKbChunks: OdinPlatformKbChunkRecord[] = [];
  if (!platformKbRpcRes.error && Array.isArray(platformKbRpcRes.data)) {
    platformKbChunks = platformKbRpcRes.data
      .map((row) => normalizePlatformKbRow(row))
      .filter((c): c is OdinPlatformKbChunkRecord => c !== null && (c.audienceScope !== 'staff_ops' || hasOpsAccess));
  }
  if (platformKbChunks.length === 0) {
    platformKbChunks = buildLocalFallbackPlatformKbChunks({
      matchedRoutes: localKb.matchedRoutes,
      matchedTopics: localKb.matchedTopics,
      viewport: clientSensor?.viewport ?? 'desktop',
      hasOpsAccess,
    });
  }

  // Strictly scope Project Knowledge Vault docs to (userId, activeSeriesId) ONLY in project_focused
  let projectKnowledgeDocs: OdinProjectKnowledgeDocRecord[] = [];
  if (isProjectFocused && effectiveSeriesId) {
    if (!projectDocsRpcRes.error && Array.isArray(projectDocsRpcRes.data)) {
      projectKnowledgeDocs = projectDocsRpcRes.data
        .map((row) => normalizeProjectDocRow(row, userId, effectiveSeriesId))
        .filter((d): d is OdinProjectKnowledgeDocRecord => d !== null);
    } else if (
      projectDocsRpcRes.error &&
      isMissingSchemaError(projectDocsRpcRes.error) &&
      Array.isArray(body.localProjectDocs)
    ) {
      projectKnowledgeDocs = body.localProjectDocs
        .slice(0, 15)
        .filter((d): d is Record<string, unknown> => isRecord(d) && d.series_id === effectiveSeriesId)
        .map((d) =>
          normalizeProjectDocRow(
            { ...d, user_id: userId, series_id: effectiveSeriesId },
            userId,
            effectiveSeriesId
          )
        )
        .filter((d): d is OdinProjectKnowledgeDocRecord => d !== null);
    }
  }

  // Normalize Shot DNA recall (RPC -> local ranker fallback; project_focused only)
  let matchedShotDna: OdinShotDnaEntry[] = [];
  if (isProjectFocused) {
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
  }

  // Normalize active learned Runes (project_focused only)
  const seenRuneIds = new Set<string>();
  const allActiveRunes: OdinKnowledgeRune[] = [];
  if (isProjectFocused) {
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
  }
  const matchedRuneHits = isProjectFocused
    ? findMatchingLearnedRunes({
        query: cleanMessage,
        targetEngine,
        mediumTag,
        activeRunes: allActiveRunes,
      })
    : [];
  const appliedRunes: OdinAppliedRuneBadge[] = matchedRuneHits.slice(0, 3).map((m) => ({
    id: m.rune.id,
    title: m.rune.title,
    scope: m.rune.scope,
    runeType: m.rune.rune_type,
    targetEngine: m.rune.target_engine,
  }));

  // Normalize Muninn Memory Engrams strictly scoped to caller.id (+ firewall in app_guide)
  const existingMemoryRows = allUserMemoryHashesRes.error
    ? []
    : (allUserMemoryHashesRes.data ?? [])
        .map((r) => normalizeEngramRow(r))
        .filter((e): e is OdinMemoryEngramRecord => {
          if (!e || e.user_id !== userId) return false;
          if (!isProjectFocused) {
            return (
              e.series_id === null &&
              (e.engram_kind === 'taste_preference' || e.engram_kind === 'workflow_habit')
            );
          }
          return true;
        });
  const existingHashes = new Set<string>(existingMemoryRows.map((e) => e.sha256_hash).filter(Boolean));

  let recalledMemories: OdinMemoryEngramRecord[] = [];
  if (schema0019Applied) {
    if (!memoryRpcRes.error && Array.isArray(memoryRpcRes.data) && memoryRpcRes.data.length > 0) {
      const normalized = memoryRpcRes.data
        .map((r) => normalizeEngramRow(r))
        .filter((e): e is OdinMemoryEngramRecord => {
          if (!e) return false;
          if (!isProjectFocused) {
            return (
              e.series_id === null &&
              (e.engram_kind === 'taste_preference' || e.engram_kind === 'workflow_habit')
            );
          }
          return true;
        });
      recalledMemories = filterRecalledMemoryEngrams({
        engrams: normalized,
        userId,
        activeSeriesId: effectiveSeriesId,
        limit: 4,
      });
    } else {
      recalledMemories = filterRecalledMemoryEngrams({
        engrams: existingMemoryRows,
        userId,
        activeSeriesId: effectiveSeriesId,
        limit: 4,
      });
    }
  } else if (Array.isArray(body.localMemories)) {
    const safeLocal: OdinMemoryEngramRecord[] = [];
    for (const rawMem of body.localMemories.slice(0, 12)) {
      const normalized = normalizeEngramRow(rawMem);
      if (!normalized || normalized.status !== 'active') continue;
      if (!isProjectFocused) {
        if (
          normalized.series_id !== null ||
          (normalized.engram_kind !== 'taste_preference' &&
            normalized.engram_kind !== 'workflow_habit')
        ) {
          continue;
        }
      } else if (normalized.series_id !== null && normalized.series_id !== effectiveSeriesId) {
        continue;
      }
      const scrubbed = scrubText(normalized.summary, 280);
      if (!scrubbed) continue;
      safeLocal.push({ ...normalized, user_id: userId, summary: scrubbed });
    }
    recalledMemories = safeLocal.slice(0, 4);
  }

  // Aggregate Crown Rig Win-Rates (project_focused only)
  const rigCounts = new Map<string, { wins: number; sampleCount: number }>();
  if (isProjectFocused && !prefPairsRes.error && Array.isArray(prefPairsRes.data)) {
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

  const freeManagedTurnsRemaining = Math.max(
    0,
    ODIN_COUNSEL_FREE_DAILY_TURNS - freeCountRes.used
  );

  // Assemble workspace shots/assets from digest or server snapshot (project_focused only)
  const shotCards: ForgeShotCard[] = isProjectFocused
    ? workspaceDigest?.shotCards ??
      (!dbShotsRes.error && Array.isArray(dbShotsRes.data)
        ? dbShotsRes.data
            .map((s) => normalizeShotCardRow(s, seriesRecord?.primary_aspect_ratio ?? null))
            .filter((s): s is ForgeShotCard => s !== null)
        : [])
    : [];
  const worldAssets: ForgeWorldAsset[] = isProjectFocused
    ? workspaceDigest?.worldAssets ??
      (!dbAssetsRes.error && Array.isArray(dbAssetsRes.data)
        ? dbAssetsRes.data
            .map((a) => normalizeWorldAssetRow(a))
            .filter((a): a is ForgeWorldAsset => a !== null)
        : [])
    : [];
  const activeEpisodePlan: ForgeEpisodePlan | null = isProjectFocused
    ? workspaceDigest?.activeEpisodePlan ??
      (!dbPlanRes.error && dbPlanRes.data
        ? normalizeEpisodePlanRow(dbPlanRes.data, seriesRecord?.primary_aspect_ratio ?? null)
        : null)
    : null;
  const seriesTitle = isProjectFocused
    ? workspaceDigest?.seriesTitle || seriesRecord?.title || 'Series'
    : 'FableForge App Guide';

  const workspaceSnapshotText = isProjectFocused
    ? formatWorkspaceSnapshotForPrompt({
        seriesTitle,
        seriesGenres,
        mediumTag,
        activeEpisodePlan,
        shotCards,
        worldAssets,
        focusedShotId: verifiedShotId ?? requestedShotId,
        focusedTakeId: verifiedTakeId ?? requestedTakeId,
        localHistory,
      })
    : null;

  const firewallResult = buildFirewallIsolatedPromptContext({
    userId,
    lensMode: effectiveLensMode,
    activeSeriesId: effectiveSeriesId,
    hasOpsAccess,
    platformKbChunks,
    projectKnowledgeDocs,
    workspaceSnapshotText,
    engrams: recalledMemories,
    engramLimit: 4,
  });

  const runtimeSensorXml = formatRuntimeSensorForPrompt({
    clientSensor,
    userSessionSummary: hydration.userSessionSummary,
    lensMode: effectiveLensMode,
  });
  const combinedFirewallContextXml = [firewallResult.firewallContextXml, runtimeSensorXml]
    .filter(Boolean)
    .join('\n\n');

  const recalledPlatformTitles = Array.from(
    new Set([...firewallResult.allowedPlatformKbTitles, ...localKb.recalledTitles])
  ).slice(0, 5);

  const recalledContext: OdinRecalledContextSummary = {
    shotDnaTitles: isProjectFocused ? matchedShotDna.map((d) => d.title) : [],
    runeTitles: isProjectFocused ? appliedRunes.map((r) => r.title) : [],
    memorySummaries: firewallResult.allowedMemorySummaries,
    crownRigRates: isProjectFocused ? crownRigRates : [],
    ...(recalledPlatformTitles.length > 0 ? { platformKbTitles: recalledPlatformTitles } : {}),
    ...(isProjectFocused && firewallResult.allowedProjectDocTitles.length > 0
      ? { projectDocTitles: firewallResult.allowedProjectDocTitles }
      : {}),
  };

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
      return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
          lensMode: effectiveLensMode,
          billingMode: 'offline_reflex',
          sparkCreditsCharged: 0,
          freeManagedTurnsRemaining,
          schema0019Applied,
          schema0020Applied,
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
      seriesId: effectiveSeriesId,
      seriesTitle,
      seriesGenres,
      lensMode: effectiveLensMode,
      clientSensor,
      hasOpsAccess,
      userSessionSummary: hydration.userSessionSummary,
      activeEpisodePlan,
      shotCards,
      worldAssets,
      focusedShotId: isProjectFocused ? verifiedShotId ?? requestedShotId : null,
      activeMemories: recalledMemories,
      activeRunes: allActiveRunes,
      freeManagedTurnsRemaining,
      makerLevel: effectiveMakerLevel,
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
      ...(offline.recalledContext.platformKbTitles?.length || recalledContext.platformKbTitles?.length
        ? {
            platformKbTitles: Array.from(
              new Set([
                ...(offline.recalledContext.platformKbTitles ?? []),
                ...(recalledContext.platformKbTitles ?? []),
              ])
            ).slice(0, 5),
          }
        : {}),
      ...(isProjectFocused && recalledContext.projectDocTitles?.length
        ? { projectDocTitles: recalledContext.projectDocTitles }
        : {}),
    };
    const safeOfflineActions = isProjectFocused ? offline.workspaceActions : [];
    const offlineWayfinderActions =
      offline.wayfinderActions && offline.wayfinderActions.length > 0
        ? offline.wayfinderActions
        : localKb.wayfinderActions;

    const persisted = await persistCounselTurn({
      admin,
      userId,
      seriesId: effectiveSeriesId,
      lensMode: effectiveLensMode,
      lastRoutePathname: clientSensor?.currentPathname ?? null,
      episodePlanId: isProjectFocused ? verifiedPlanId : null,
      existingThread,
      voiceRegister,
      memoryConsentMode,
      computeOverride,
      userContent: rawMessage,
      assistantContent: offline.replyMarkdown,
      focusedShotId: isProjectFocused ? verifiedShotId : null,
      focusedTakeId: isProjectFocused ? verifiedTakeId : null,
      computeTelemetry: mergedTelemetry,
      workspaceActions: safeOfflineActions,
      memoryProposals: [],
      recalledContext: mergedRecalled,
      billingMode: 'offline_reflex',
      sparkCreditsCharged: 0,
      modelUsed: offline.computeTelemetry.modelUsed,
      embeddingKey: null,
    });

    return jsonWithPrivateHeaders<OdinCounselTurnResponse>({
      ok: true,
      thread: persisted.thread,
      userMessage: persisted.userMessage,
      assistantMessage: persisted.assistantMessage,
      replyMarkdown: offline.replyMarkdown,
      computeTelemetry: mergedTelemetry,
      recalledContext: mergedRecalled,
      workspaceActions: safeOfflineActions,
      wayfinderActions: offlineWayfinderActions,
      memoryProposals: [],
      appliedRunes,
      lensMode: effectiveLensMode,
      billingMode: 'offline_reflex',
      sparkCreditsCharged: 0,
      freeManagedTurnsRemaining,
      schema0019Applied: schema0019Applied && persisted.schema0019Applied,
      schema0020Applied: schema0020Applied && persisted.schema0020ColumnsApplied,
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
      return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
        {
          ok: false,
          replyMarkdown: '',
          computeTelemetry: { gear: routing.gear, subToolsUsed: routing.subTools, modelUsed: 'auth' },
          recalledContext,
          workspaceActions: [],
          memoryProposals: [],
          lensMode: effectiveLensMode,
          billingMode: 'offline_reflex',
          sparkCreditsCharged: 0,
          freeManagedTurnsRemaining,
          schema0019Applied,
          schema0020Applied,
          persistedToServer: false,
          error: 'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
        },
        { status: 400 }
      );
    }
    byokKey = headerKey;
  } else {
    byokKey = await resolveStoredByokGeminiKey(authPrecheck.supabase, userId);
  }

  const managed = resolveManagedEngineKey('odin_counsel');
  const hasByokKey = Boolean(byokKey);
  const apiKey = byokKey ?? (managed.configured ? managed.apiKey : null);

  // Check free-tier text LLM eligibility (ONLY non-search, non-binary-media Gears 1-2 text turns)
  const isEligibleForFreeTextFailover =
    (routing.gear === 'fast_flash' || routing.gear === 'deep_think') &&
    !attachment &&
    !routing.subTools.includes('google_search') &&
    !routing.subTools.includes('url_context') &&
    !routing.subTools.includes('code_execution') &&
    !routing.subTools.includes('multimodal_sight');

  let userGroqKey: string | null =
    headerProvider === 'groq' && headerKey.length >= 16 ? headerKey : null;
  let userOpenRouterKey: string | null =
    headerProvider === 'openrouter' && headerKey.length >= 10 ? headerKey : null;

  if (isEligibleForFreeTextFailover && isCloudEncryptionConfigured() && (!userGroqKey || !userOpenRouterKey)) {
    const { data: freeRows, error: freeErr } = await authPrecheck.supabase
      .from('maker_provider_connections')
      .select('provider, encrypted_key_ciphertext')
      .eq('user_id', userId)
      .in('provider', ['groq', 'openrouter'])
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true);
    if (!freeErr && Array.isArray(freeRows)) {
      for (const row of freeRows) {
        if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') continue;
        try {
          if (row.provider === 'groq' && !userGroqKey) {
            userGroqKey = decryptByokKey(row.encrypted_key_ciphertext);
          } else if (row.provider === 'openrouter' && !userOpenRouterKey) {
            userOpenRouterKey = decryptByokKey(row.encrypted_key_ciphertext);
          }
        } catch (err) {
          console.warn(
            '[api/forge/odin/chat] free LLM key decrypt warning:',
            redactSecrets(err instanceof Error ? err.message : 'decrypt error')
          );
        }
      }
    }
  }

  const hasAnyFreeTextKey = Boolean(
    isEligibleForFreeTextFailover &&
      (userGroqKey ||
        userOpenRouterKey ||
        (process.env.GROQ_API_KEY ?? '').trim().length >= 16 ||
        (process.env.OPENROUTER_API_KEY ?? '').trim().length >= 10)
  );

  if (!apiKey && !hasAnyFreeTextKey) {
    return runAndReturnOffline(
      'No personal Gemini key or managed Odin Counsel key is configured. Returning deterministic offline counsel (0 ⚡) — connect a Gemini or Groq key in Bifrost to unlock Gears 1–3.'
    );
  }

  const costDecision = calculateOdinCounselSparkCost({
    gear: routing.gear,
    freeManagedTurnsRemaining,
    hasByokKey,
  });

  // Acquire attachment media parts BEFORE reserving Spark credits (project_focused only)
  let mediaParts: GeminiMediaPart[] = [];
  if (apiKey && isProjectFocused && effectiveSeriesId && attachment && routing.subTools.includes('multimodal_sight')) {
    const mediaRes = await acquireAttachmentMediaParts({
      attachment,
      authDb: scopedDb,
      seriesId: effectiveSeriesId,
      counselApiKey: apiKey,
      byokKey,
      managedApiKey: managed.configured ? managed.apiKey : null,
    });
    if (!mediaRes.ok) {
      return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
          lensMode: effectiveLensMode,
          billingMode: 'offline_reflex',
          sparkCreditsCharged: 0,
          freeManagedTurnsRemaining,
          schema0019Applied,
          schema0020Applied,
          persistedToServer: false,
          error: mediaRes.error,
        },
        { status: 400 }
      );
    }
    mediaParts = mediaRes.parts;
  }

  // Phase 26 free text LLM failover BEFORE reserving Spark credits on eligible non-search, non-media Gear 1-2 turns
  if (isEligibleForFreeTextFailover && hasAnyFreeTextKey && mediaParts.length === 0) {
    const makerPreferencesXmlFree =
      firewallResult.allowedMemorySummaries.length > 0
        ? firewallResult.allowedMemorySummaries.map((summary) => `- ${summary}`).join('\n')
        : null;
    const userHistoryTextFree =
      localHistory.length > 0
        ? `RECENT CONVERSATION CONTEXT:\n${localHistory
            .slice(-6)
            .map((h) => `${h.role === 'assistant' ? 'Odin' : 'Maker'}: ${scrubText(h.content, 240)}`)
            .join('\n')}\n\n`
        : '';
    const staticSysPrefix = buildOdinCounselSystemPrompt({
      voiceRegister,
      makerLevel: effectiveMakerLevel,
      isCurator,
      lensMode: effectiveLensMode,
      firewallContextXml: '',
      recalledContext: {
        shotDnaTitles: [],
        runeTitles: [],
        memorySummaries: [],
        crownRigRates: [],
      },
      rollingSummary: null,
      makerPreferencesXml: null,
    });
    const dynamicTail = [
      combinedFirewallContextXml,
      existingThread?.rolling_summary ? `ROLLING SUMMARY:\n${existingThread.rolling_summary}` : '',
      makerPreferencesXmlFree ? `MAKER PREFERENCES:\n${makerPreferencesXmlFree}` : '',
      recalledContext.runeTitles.length > 0 ? `ACTIVE RUNES: ${recalledContext.runeTitles.join(', ')}` : '',
      recalledContext.shotDnaTitles.length > 0 ? `SHOT DNA: ${recalledContext.shotDnaTitles.join(', ')}` : '',
      userHistoryTextFree.trim(),
    ]
      .filter(Boolean)
      .join('\n\n');

    const freeEnvelope = buildKvStablePromptEnvelope({
      staticSystemPrefix: staticSysPrefix,
      dynamicTailContext: dynamicTail,
      userPrompt: `DIRECTOR MESSAGE:\n${cleanMessage}`,
    });

    const freeRes = await runTextLlmWithFreeFailover({
      envelope: freeEnvelope,
      userGroqKey,
      userOpenRouterKey,
      jsonMode: true,
      timeoutMs: 25_000,
    });

    if (freeRes.ok && freeRes.text.trim()) {
      const validatedFree = validateAndSanitizeOdinCounselResponse(freeRes.text, {
        consentMode: memoryConsentMode,
        activeSeriesId: effectiveSeriesId,
        lensMode: effectiveLensMode,
        serverWayfinderActions: localKb.wayfinderActions,
        existingMemoryHashes: existingHashes,
        serverCitations: [],
        defaultMediumTag: mediumTag,
      });
      const freeBillingMode: OdinCounselBillingMode =
        freeRes.engineSource === 'user_byok_groq' || freeRes.engineSource === 'byok_llm'
          ? 'byok'
          : 'free_daily';
      const freeModelLabel = `${freeRes.providerUsed ?? 'free'}:${freeRes.modelUsed ?? 'text'}`;
      const freeTelemetry: OdinComputeTelemetry = {
        gear: routing.gear,
        subToolsUsed: routing.subTools,
        modelUsed: freeModelLabel,
        ...(routing.shortCircuitReason ? { shortCircuitReason: routing.shortCircuitReason } : {}),
      };
      const persistedFree = await persistCounselTurn({
        admin,
        userId,
        seriesId: effectiveSeriesId,
        lensMode: effectiveLensMode,
        lastRoutePathname: clientSensor?.currentPathname ?? null,
        episodePlanId: isProjectFocused ? verifiedPlanId : null,
        existingThread,
        voiceRegister,
        memoryConsentMode,
        computeOverride,
        userContent: rawMessage,
        assistantContent: validatedFree.replyMarkdown,
        focusedShotId: isProjectFocused ? verifiedShotId : null,
        focusedTakeId: isProjectFocused ? verifiedTakeId : null,
        computeTelemetry: freeTelemetry,
        workspaceActions: isProjectFocused ? validatedFree.workspaceActions : [],
        memoryProposals: validatedFree.memoryProposals,
        recalledContext,
        billingMode: freeBillingMode,
        sparkCreditsCharged: 0,
        modelUsed: freeModelLabel,
        embeddingKey: apiKey,
      });
      return jsonWithPrivateHeaders<OdinCounselTurnResponse>({
        ok: true,
        thread: persistedFree.thread,
        userMessage: persistedFree.userMessage,
        assistantMessage: persistedFree.assistantMessage,
        replyMarkdown: validatedFree.replyMarkdown,
        computeTelemetry: freeTelemetry,
        recalledContext,
        workspaceActions: isProjectFocused ? validatedFree.workspaceActions : [],
        wayfinderActions: validatedFree.wayfinderActions,
        memoryProposals: persistedFree.stagedMemoryProposals,
        ...(isProjectFocused && validatedFree.runeProposal ? { runeProposal: validatedFree.runeProposal } : {}),
        appliedRunes,
        lensMode: effectiveLensMode,
        billingMode: freeBillingMode,
        sparkCreditsCharged: 0,
        freeManagedTurnsRemaining,
        schema0019Applied: schema0019Applied && persistedFree.schema0019Applied,
        schema0020Applied: schema0020Applied && persistedFree.schema0020ColumnsApplied,
        persistedToServer: persistedFree.persistedToServer,
      });
    }
  }

  if (!apiKey) {
    return runAndReturnOffline(
      'Free text counsel engines were temporarily unavailable and no Gemini key is configured. Returning deterministic offline counsel (0 ⚡).'
    );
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
        seriesId: effectiveSeriesId,
        shotCardId: isProjectFocused ? verifiedShotId : null,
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
        return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
            lensMode: effectiveLensMode,
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            schema0020Applied,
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
      firewallResult.allowedMemorySummaries.length > 0
        ? firewallResult.allowedMemorySummaries.map((summary) => `- ${summary}`).join('\n')
        : null;

    const userHistoryText =
      localHistory.length > 0
        ? `RECENT CONVERSATION CONTEXT:\n${localHistory
            .slice(-6)
            .map((h) => `${h.role === 'assistant' ? 'Odin' : 'Maker'}: ${scrubText(h.content, 240)}`)
            .join('\n')}\n\n`
        : '';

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

    const userMessagePromptText = `${userHistoryText}DIRECTOR MESSAGE:\n${cleanMessage}`;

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
        combinedFirewallContextXml,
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
        return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
            lensMode: effectiveLensMode,
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            schema0020Applied,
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
        makerLevel: effectiveMakerLevel,
        isCurator,
        lensMode: effectiveLensMode,
        firewallContextXml: combinedFirewallContextXml,
        recalledContext,
        rollingSummary: existingThread?.rolling_summary ?? null,
        quarantinedToolEvidence: quarantinedEvidence,
        makerPreferencesXml,
      });

      const call2Res = await invokeGemini({
        models: ODIN_COUNSEL_FAST_MODEL_CHAIN,
        systemInstruction: call2System,
        tools: [],
        contents: [{ role: 'user', parts: [{ text: userMessagePromptText }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.3,
        },
        timeoutMs: 40_000,
      });

      if (!call2Res.ok) {
        await refundHoldIfNeeded(call2Res.authFailed ? 'odin_counsel_call2_auth_failed' : 'odin_counsel_call2_failed');
        return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
            lensMode: effectiveLensMode,
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            schema0020Applied,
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
        makerLevel: effectiveMakerLevel,
        isCurator,
        lensMode: effectiveLensMode,
        firewallContextXml: combinedFirewallContextXml,
        recalledContext,
        rollingSummary: existingThread?.rolling_summary ?? null,
        makerPreferencesXml,
      });

      const deepRes = await invokeGemini({
        models: ODIN_COUNSEL_DEEP_MODEL_CHAIN,
        systemInstruction: systemPrompt,
        contents: [{ role: 'user', parts: [{ text: userMessagePromptText }] }],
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
        return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
            lensMode: effectiveLensMode,
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            schema0020Applied,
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
        makerLevel: effectiveMakerLevel,
        isCurator,
        lensMode: effectiveLensMode,
        firewallContextXml: combinedFirewallContextXml,
        recalledContext,
        rollingSummary: existingThread?.rolling_summary ?? null,
        makerPreferencesXml,
      });

      const fastRes = await invokeGemini({
        models: ODIN_COUNSEL_FAST_MODEL_CHAIN,
        systemInstruction: systemPrompt,
        contents: [{ role: 'user', parts: [{ text: userMessagePromptText }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.35,
        },
        timeoutMs: 35_000,
      });

      if (!fastRes.ok) {
        await refundHoldIfNeeded(fastRes.authFailed ? 'odin_counsel_fast_auth_failed' : 'odin_counsel_fast_failed');
        return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
            lensMode: effectiveLensMode,
            billingMode: 'offline_reflex',
            sparkCreditsCharged: 0,
            freeManagedTurnsRemaining,
            schema0019Applied,
            schema0020Applied,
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
      return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
          lensMode: effectiveLensMode,
          billingMode: 'offline_reflex',
          sparkCreditsCharged: 0,
          freeManagedTurnsRemaining,
          schema0019Applied,
          schema0020Applied,
          persistedToServer: false,
          error: 'Odin Counsel received an empty response. Any held Spark Credits were refunded.',
        },
        { status: 502 }
      );
    }

    const validated = validateAndSanitizeOdinCounselResponse(rawModelOutput, {
      consentMode: memoryConsentMode,
      activeSeriesId: effectiveSeriesId,
      lensMode: effectiveLensMode,
      serverWayfinderActions: localKb.wayfinderActions,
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
      seriesId: effectiveSeriesId,
      lensMode: effectiveLensMode,
      lastRoutePathname: clientSensor?.currentPathname ?? null,
      episodePlanId: isProjectFocused ? verifiedPlanId : null,
      existingThread,
      voiceRegister,
      memoryConsentMode,
      computeOverride,
      userContent: rawMessage,
      assistantContent: validated.replyMarkdown,
      focusedShotId: isProjectFocused ? verifiedShotId : null,
      focusedTakeId: isProjectFocused ? verifiedTakeId : null,
      computeTelemetry,
      workspaceActions: isProjectFocused ? validated.workspaceActions : [],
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
    const finalSchema0020 = schema0020Applied && persisted.schema0020ColumnsApplied;
    const warning = !finalSchema0019
      ? 'Counsel reply succeeded, though chat history & Muninn memory persistence are pending migration 0019.'
      : !finalSchema0020
        ? 'Counsel reply succeeded; apply migration 0020 to enable persistent Platform KB, Project Vault docs, and thread scope tags.'
        : undefined;

    return jsonWithPrivateHeaders<OdinCounselTurnResponse>({
      ok: true,
      thread: persisted.thread,
      userMessage: persisted.userMessage,
      assistantMessage: persisted.assistantMessage,
      replyMarkdown: validated.replyMarkdown,
      computeTelemetry,
      recalledContext,
      workspaceActions: isProjectFocused ? validated.workspaceActions : [],
      wayfinderActions: validated.wayfinderActions,
      memoryProposals: persisted.stagedMemoryProposals,
      ...(isProjectFocused && validated.runeProposal ? { runeProposal: validated.runeProposal } : {}),
      appliedRunes,
      lensMode: effectiveLensMode,
      billingMode,
      sparkCreditsCharged,
      freeManagedTurnsRemaining: nextFreeRemaining,
      schema0019Applied: finalSchema0019,
      schema0020Applied: finalSchema0020,
      persistedToServer: persisted.persistedToServer,
      ...(warning ? { warning } : {}),
    });
  } catch (err) {
    console.warn(
      '[api/forge/odin/chat] unexpected error:',
      redactSecrets(err instanceof Error ? err.message : 'unknown error', [apiKey])
    );
    await refundHoldIfNeeded('odin_counsel_unexpected_error');
    return jsonWithPrivateHeaders<OdinCounselTurnResponse>(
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
        lensMode: effectiveLensMode,
        billingMode: 'offline_reflex',
        sparkCreditsCharged: 0,
        freeManagedTurnsRemaining,
        schema0019Applied,
        schema0020Applied,
        persistedToServer: false,
        error: 'Odin Counsel encountered an unexpected error. Any held Spark Credits were refunded.',
      },
      { status: 502 }
    );
  }
}
