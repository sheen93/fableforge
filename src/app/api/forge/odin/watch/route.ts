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
  parseGeminiOmniInteractionResponse,
  validateGeminiMediaProxyTarget,
} from '@/lib/forge/gemini-omni-protocol';
import {
  computeOdinRuneSha256,
  evaluateCandidateOdinRune,
  isSafeOdinCitationHttpsUrl,
  ODIN_GEMINI_MODEL_CHAIN,
  ODIN_MAX_INLINE_VIDEO_BYTES,
  ODIN_WATCH_SPARK_COST,
  quarantineAndSanitizeUntrustedText,
  slugifyOdinRune,
  validateOdinBenchmarkYoutubeUrl,
  type OdinAuditEventType,
  type OdinAutopsyVerdict,
  type OdinCitation,
  type OdinGoldenEvalReport,
  type OdinKnowledgeRune,
  type OdinMediumTag,
  type OdinRunePayloadV1,
  type OdinRuneProposalInput,
  type OdinRuneScope,
  type OdinRuneStatus,
  type OdinRuneType,
  type OdinSuggestedShotPatch,
  type OdinTakeAutopsyResult,
  type OdinTakeAutopsyTimestampFinding,
  type OdinWatchApiResponse,
} from '@/lib/forge/odin-directory-guardrails';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
  VALID_ASPECT_RATIOS,
  VALID_CAMERA_MOTIONS,
  VALID_DIALOGUE_DELIVERY_MODES,
} from '@/lib/forge/ownership';
import {
  releaseSparkHoldRpc,
  reserveSparkCreditsRpc,
  resolveManagedEngineKey,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { sha256Hex } from '@/lib/provenance/fingerprint';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeDialogueDeliveryMode,
} from '@/lib/types/phase5-episodic-forge.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX = 12;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_MAP_KEYS = 500;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const RETRYABLE_STATUSES = new Set<number>([404, 429, 503]);
const SAFE_VIDEO_MIME_RE = /^video\/[a-z0-9.+-]+$/i;
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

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

const VALID_VERDICTS = new Set<OdinAutopsyVerdict>([
  'pass',
  'needs_tweak',
  'reshoot_recommended',
]);

type GeminiVideoPart =
  | { inline_data: { mime_type: string; data: string } }
  | { file_data: { mime_type?: string; file_uri: string } };

type GeminiContentPart = GeminiVideoPart | { text: string };

const userWatchTimestamps = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (userWatchTimestamps.size > MAX_RATE_MAP_KEYS) {
    for (const [key, entries] of userWatchTimestamps.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        userWatchTimestamps.delete(key);
      } else {
        userWatchTimestamps.set(key, fresh);
      }
    }
  }

  const existing = (userWatchTimestamps.get(userId) ?? []).filter((ts) => ts > windowStart);
  if (existing.length >= RATE_LIMIT_MAX) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    userWatchTimestamps.set(userId, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  userWatchTimestamps.set(userId, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function scrubText(raw: string, maxLen: number): string {
  const cleaned = quarantineAndSanitizeUntrustedText(raw, { stripUrls: true }).sanitizedText;
  return cleaned.slice(0, maxLen);
}

function parseJsonObjectSafe(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const cleaned = fenceMatch ? fenceMatch[1].trim() : trimmed;
  if (!cleaned) return null;

  try {
    const parsed = JSON.parse(cleaned) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch (primaryErr) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as unknown;
        return isRecord(sliced) ? sliced : null;
      } catch (fallbackErr) {
        console.warn(
          '[api/forge/odin/watch] unable to parse fallback JSON block:',
          redactSecrets(fallbackErr instanceof Error ? fallbackErr.message : 'parse error')
        );
        return null;
      }
    }
    console.warn(
      '[api/forge/odin/watch] model response was not valid JSON:',
      redactSecrets(primaryErr instanceof Error ? primaryErr.message : 'parse error')
    );
    return null;
  }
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
      console.warn('[api/forge/odin/watch] stored Gemini key lookup warning:', error.message);
    }
    return null;
  }

  const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
  if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') {
    return null;
  }

  try {
    const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
    return isValidGeminiApiKeyFormat(decrypted) ? decrypted : null;
  } catch (err) {
    console.warn(
      '[api/forge/odin/watch] failed to decrypt stored Gemini key:',
      redactSecrets(err instanceof Error ? err.message : 'decrypt error')
    );
    return null;
  }
}

async function readResponseBytesWithLimit(
  res: Response,
  maxBytes: number
): Promise<Buffer | null> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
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
          console.warn('[api/forge/odin/watch] stream cancel warning:', cancelErr);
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
    console.warn('[api/forge/odin/watch] unable to canonicalize Gemini file URI:', err);
    return null;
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

async function fetchGeminiFileAsInlinePart(
  downloadUrl: string,
  fetchApiKey: string
): Promise<{ ok: true; part: GeminiVideoPart } | { ok: false; error: string }> {
  try {
    const res = await fetch(downloadUrl, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: {
        'x-goog-api-key': fetchApiKey,
      },
    });
    if (!res.ok) {
      return {
        ok: false,
        error: `Unable to load the Gemini take video clip (HTTP ${res.status}).`,
      };
    }
    const buf = await readResponseBytesWithLimit(res, ODIN_MAX_INLINE_VIDEO_BYTES);
    if (!buf || buf.byteLength === 0) {
      return {
        ok: false,
        error: 'Take video clip is empty or exceeds the 16 MB inline inspection limit.',
      };
    }
    const rawMime = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
    const safeMime = SAFE_VIDEO_MIME_RE.test(rawMime) ? rawMime : 'video/mp4';
    return {
      ok: true,
      part: {
        inline_data: {
          mime_type: safeMime,
          data: buf.toString('base64'),
        },
      },
    };
  } catch (err) {
    console.warn(
      '[api/forge/odin/watch] Gemini file download failed:',
      redactSecrets(err instanceof Error ? err.message : 'network error', [fetchApiKey])
    );
    return { ok: false, error: 'Unable to fetch the take video clip from Gemini.' };
  }
}

function sanitizeStringArray(raw: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = scrubText(item, maxLen);
    if (cleaned) out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeCandidateRuneProposal(
  raw: unknown,
  takeId: string
): OdinRuneProposalInput | null {
  if (!isRecord(raw)) return null;

  const title = scrubText(trimText(raw.title, 120), 90);
  if (title.length < 3) return null;

  const rawType = trimText(raw.runeType ?? raw.rune_type, 40) as OdinRuneType;
  const runeType: OdinRuneType = VALID_RUNE_TYPES.has(rawType)
    ? rawType
    : 'take_autopsy_lesson';

  const rawMediums = Array.isArray(raw.mediumTags ?? raw.medium_tags)
    ? (raw.mediumTags ?? raw.medium_tags)
    : [];
  const mediumTags: OdinMediumTag[] = [];
  if (Array.isArray(rawMediums)) {
    for (const m of rawMediums) {
      if (typeof m === 'string' && VALID_MEDIUM_TAGS.has(m as OdinMediumTag)) {
        const tag = m as OdinMediumTag;
        if (!mediumTags.includes(tag)) mediumTags.push(tag);
      }
    }
  }
  if (mediumTags.length === 0) {
    mediumTags.push('live_action_cinema');
  }

  const rawRatios = Array.isArray(raw.aspectRatios ?? raw.aspect_ratios)
    ? (raw.aspectRatios ?? raw.aspect_ratios)
    : [];
  const aspectRatios: AspectRatio[] = [];
  if (Array.isArray(rawRatios)) {
    for (const r of rawRatios) {
      if (typeof r === 'string' && VALID_ASPECT_RATIOS.has(r as AspectRatio)) {
        const ar = r as AspectRatio;
        if (!aspectRatios.includes(ar)) aspectRatios.push(ar);
      }
    }
  }

  const rawPayload = isRecord(raw.rulePayload ?? raw.rule_payload)
    ? (raw.rulePayload ?? raw.rule_payload)
    : {};
  const payloadRec = isRecord(rawPayload) ? rawPayload : {};

  const rulePayload: OdinRunePayloadV1 = {};
  const prependDirective =
    typeof payloadRec.prependDirective === 'string'
      ? scrubText(payloadRec.prependDirective, 140)
      : '';
  const appendMotionRule =
    typeof payloadRec.appendMotionRule === 'string'
      ? scrubText(payloadRec.appendMotionRule, 160)
      : '';
  const audioDeliveryDirective =
    typeof payloadRec.audioDeliveryDirective === 'string'
      ? scrubText(payloadRec.audioDeliveryDirective, 140)
      : '';
  const lintWarningMessage =
    typeof payloadRec.lintWarningMessage === 'string'
      ? scrubText(payloadRec.lintWarningMessage, 180)
      : '';

  if (prependDirective) rulePayload.prependDirective = prependDirective;
  if (appendMotionRule) rulePayload.appendMotionRule = appendMotionRule;
  if (audioDeliveryDirective) rulePayload.audioDeliveryDirective = audioDeliveryDirective;
  if (lintWarningMessage) rulePayload.lintWarningMessage = lintWarningMessage;

  const suppressPositiveTokens = sanitizeStringArray(payloadRec.suppressPositiveTokens, 8, 60);
  const extraNegativeGuardrails = sanitizeStringArray(payloadRec.extraNegativeGuardrails, 8, 60);
  const lintTriggerKeywords = sanitizeStringArray(payloadRec.lintTriggerKeywords, 8, 40);
  const lintConflictKeywords = sanitizeStringArray(payloadRec.lintConflictKeywords, 8, 40);

  if (suppressPositiveTokens.length > 0) {
    rulePayload.suppressPositiveTokens = suppressPositiveTokens;
  }
  if (extraNegativeGuardrails.length > 0) {
    rulePayload.extraNegativeGuardrails = extraNegativeGuardrails;
  }
  if (lintTriggerKeywords.length > 0) {
    rulePayload.lintTriggerKeywords = lintTriggerKeywords;
  }
  if (lintConflictKeywords.length > 0) {
    rulePayload.lintConflictKeywords = lintConflictKeywords;
  }

  if (
    typeof payloadRec.maxWordBudgetOverride === 'number' &&
    Number.isFinite(payloadRec.maxWordBudgetOverride)
  ) {
    rulePayload.maxWordBudgetOverride = Math.max(
      40,
      Math.min(190, Math.round(payloadRec.maxWordBudgetOverride))
    );
  }

  const slug = slugifyOdinRune(
    typeof raw.slug === 'string' && raw.slug.trim() ? raw.slug : title
  );
  const targetEngine =
    trimText(raw.targetEngine ?? raw.target_engine, 40).toLowerCase() || 'all';

  return {
    runeType,
    slug,
    title,
    targetEngine,
    mediumTags,
    aspectRatios,
    rulePayload,
    citations: [],
    evidenceTakeId: takeId,
  };
}

function normalizeRuneDbRow(raw: unknown): OdinKnowledgeRune | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null;
  const now = new Date().toISOString();
  const citationsRaw = Array.isArray(raw.source_citations) ? raw.source_citations : [];
  const sourceCitations: OdinCitation[] = [];
  for (const item of citationsRaw) {
    if (isRecord(item) && typeof item.uri === 'string' && isSafeOdinCitationHttpsUrl(item.uri)) {
      sourceCitations.push({
        title: trimText(item.title, 120) || 'Grounded Source',
        uri: item.uri.trim(),
      });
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
      : 'take_autopsy_lesson',
    slug: trimText(raw.slug, 80) || 'odin-rune',
    title: trimText(raw.title, 90) || 'Odin Rune',
    target_engine: trimText(raw.target_engine, 40) || 'all',
    medium_tags: Array.isArray(raw.medium_tags)
      ? (raw.medium_tags.filter(
          (m): m is OdinMediumTag => typeof m === 'string' && VALID_MEDIUM_TAGS.has(m as OdinMediumTag)
        ) as OdinMediumTag[])
      : [],
    aspect_ratios: Array.isArray(raw.aspect_ratios)
      ? raw.aspect_ratios.filter((r): r is string => typeof r === 'string')
      : [],
    rule_payload: isRecord(raw.rule_payload)
      ? (raw.rule_payload as OdinRunePayloadV1)
      : {},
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

async function upsertSeriesRuneAndAudit(params: {
  admin: SupabaseClient;
  userId: string;
  seriesId: string;
  evalResult: ReturnType<typeof evaluateCandidateOdinRune>;
}): Promise<{ rune: OdinKnowledgeRune | null; schemaMissing: boolean }> {
  const { admin, userId, seriesId, evalResult } = params;
  const p = evalResult.sanitizedProposal;
  const slug = slugifyOdinRune(p.slug ?? p.title);
  const scope: OdinRuneScope = 'series';
  const status: OdinRuneStatus = evalResult.placement.status;
  const now = new Date().toISOString();

  const { data: existingRow, error: lookupErr } = await admin
    .from('odin_knowledge_directory')
    .select('*')
    .eq('scope', scope)
    .eq('owner_user_id', userId)
    .eq('series_id', seriesId)
    .eq('slug', slug)
    .maybeSingle();

  if (lookupErr) {
    if (isMissingSchemaError(lookupErr)) {
      return { rune: null, schemaMissing: true };
    }
    console.warn('[api/forge/odin/watch] rune lookup warning:', lookupErr.message);
    return { rune: null, schemaMissing: false };
  }

  const baseFields = {
    scope,
    status,
    owner_user_id: userId,
    series_id: seriesId,
    rune_type: p.runeType,
    slug,
    title: p.title,
    target_engine: p.targetEngine ?? 'all',
    medium_tags: p.mediumTags,
    aspect_ratios: p.aspectRatios ?? [],
    rule_payload: p.rulePayload,
    source_citations: p.citations ?? [],
    evidence_take_id: p.evidenceTakeId ?? null,
    golden_eval_passed: evalResult.gate3Report.passed,
    golden_eval_report: evalResult.gate3Report,
    quarantine_reason: evalResult.placement.quarantineReason,
    sha256_hash: evalResult.sha256Hash,
    updated_at: now,
  };

  let savedRow: unknown = null;
  let previousState: Record<string, unknown> | null = null;

  if (existingRow && isRecord(existingRow) && typeof existingRow.id === 'string') {
    previousState = existingRow;
    const nextVersion = clampNumber(existingRow.version, 1, 99999, 1) + 1;
    const { data: updated, error: updateErr } = await admin
      .from('odin_knowledge_directory')
      .update({ ...baseFields, version: nextVersion })
      .eq('id', existingRow.id)
      .select('*')
      .single();
    if (updateErr) {
      if (isMissingSchemaError(updateErr)) return { rune: null, schemaMissing: true };
      console.warn('[api/forge/odin/watch] rune update warning:', updateErr.message);
      return { rune: null, schemaMissing: false };
    }
    savedRow = updated;
  } else {
    const { data: inserted, error: insertErr } = await admin
      .from('odin_knowledge_directory')
      .insert({ ...baseFields, version: 1, applied_count: 0, crowned_count: 0 })
      .select('*')
      .single();
    if (insertErr) {
      if (isMissingSchemaError(insertErr)) return { rune: null, schemaMissing: true };
      if (insertErr.code === '23505') {
        const { data: retryRow } = await admin
          .from('odin_knowledge_directory')
          .select('*')
          .eq('scope', scope)
          .eq('owner_user_id', userId)
          .eq('series_id', seriesId)
          .eq('slug', slug)
          .maybeSingle();
        if (retryRow && isRecord(retryRow) && typeof retryRow.id === 'string') {
          previousState = retryRow;
          const nextVersion = clampNumber(retryRow.version, 1, 99999, 1) + 1;
          const { data: updatedRetry } = await admin
            .from('odin_knowledge_directory')
            .update({ ...baseFields, version: nextVersion })
            .eq('id', retryRow.id)
            .select('*')
            .single();
          savedRow = updatedRetry ?? null;
        }
      } else {
        console.warn('[api/forge/odin/watch] rune insert warning:', insertErr.message);
        return { rune: null, schemaMissing: false };
      }
    } else {
      savedRow = inserted;
    }
  }

  const normalizedRune = normalizeRuneDbRow(savedRow);
  if (normalizedRune) {
    const auditEvent: OdinAuditEventType = evalResult.placement.auditEvent;
    const nextState = {
      id: normalizedRune.id,
      scope: normalizedRune.scope,
      status: normalizedRune.status,
      slug: normalizedRune.slug,
      title: normalizedRune.title,
      version: normalizedRune.version,
      golden_eval_passed: normalizedRune.golden_eval_passed,
      quarantine_reason: normalizedRune.quarantine_reason,
    };
    const auditSha = computeOdinRuneSha256({
      actor: userId,
      event: auditEvent,
      previousState,
      nextState,
      timestamp: now,
    });
    const { error: auditErr } = await admin.from('odin_directory_audit_log').insert({
      rune_id: normalizedRune.id,
      actor_user_id: userId,
      event_type: auditEvent,
      previous_state: previousState,
      next_state: nextState,
      sha256_hash: auditSha,
    });
    if (auditErr && !isMissingSchemaError(auditErr)) {
      console.warn('[api/forge/odin/watch] audit log insert warning:', auditErr.message);
    }
  }

  return { rune: normalizedRune, schemaMissing: false };
}

function clampSurgicalEditPrompt(raw: unknown, alignmentScore: number): string {
  if (alignmentScore < 45) return '';
  if (typeof raw !== 'string') return '';
  const cleaned = scrubText(raw.trim(), 320);
  if (!cleaned) return '';
  const words = cleaned.split(/\s+/).filter(Boolean);
  return words.slice(0, 35).join(' ');
}

function stripPromptHashFromPatch(raw: unknown): OdinSuggestedShotPatch {
  if (!isRecord(raw)) return {};
  const clean: OdinSuggestedShotPatch = {};
  if (typeof raw.visualPrompt === 'string') clean.visualPrompt = raw.visualPrompt;
  if (typeof raw.negativePrompt === 'string') clean.negativePrompt = raw.negativePrompt;
  if (
    typeof raw.cameraMotion === 'string' &&
    VALID_CAMERA_MOTIONS.has(raw.cameraMotion as ForgeCameraMotion)
  ) {
    clean.cameraMotion = raw.cameraMotion as ForgeCameraMotion;
  }
  if (
    typeof raw.dialogueDeliveryMode === 'string' &&
    VALID_DIALOGUE_DELIVERY_MODES.has(raw.dialogueDeliveryMode as ForgeDialogueDeliveryMode)
  ) {
    clean.dialogueDeliveryMode = raw.dialogueDeliveryMode as ForgeDialogueDeliveryMode;
  }
  if (typeof raw.durationSeconds === 'number' && Number.isFinite(raw.durationSeconds)) {
    clean.durationSeconds = raw.durationSeconds;
  }
  return clean;
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    const payload: OdinWatchApiResponse = {
      ok: false,
      error: 'Too many Eye of Odin watch requests. Please wait a minute and try again.',
    };
    return NextResponse.json(payload, {
      status: 429,
      headers: { 'Retry-After': String(rate.retryAfterSec) },
    });
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const takeId = trimText(body.takeId ?? body.take_id, 64);
  if (!UUID_RE.test(takeId)) {
    return NextResponse.json<OdinWatchApiResponse>(
      { ok: false, error: 'A valid takeId UUID is required.' },
      { status: 400 }
    );
  }

  const rawBenchmark = body.benchmarkYoutubeUrl ?? body.benchmark_youtube_url;
  const forceRewatch = body.forceRewatch === true;
  let benchmarkYoutubeUrl: string | null = null;
  if (rawBenchmark !== undefined && rawBenchmark !== null) {
    if (typeof rawBenchmark !== 'string') {
      return NextResponse.json<OdinWatchApiResponse>(
        { ok: false, error: 'benchmarkYoutubeUrl must be a valid YouTube watch URL.' },
        { status: 400 }
      );
    }
    if (rawBenchmark.trim().length > 0) {
      benchmarkYoutubeUrl = validateOdinBenchmarkYoutubeUrl(rawBenchmark);
      if (!benchmarkYoutubeUrl) {
        return NextResponse.json<OdinWatchApiResponse>(
          {
            ok: false,
            error:
              'Invalid benchmarkYoutubeUrl. Only standard https://youtube.com/watch?v=... or https://youtu.be/... links are permitted.',
          },
          { status: 400 }
        );
      }
    }
  }

  const { data: takeRow, error: takeErr } = await auth.db
    .from('forge_shot_takes')
    .select('*')
    .eq('id', takeId)
    .eq('series_id', seriesId)
    .maybeSingle();

  if (takeErr) {
    return NextResponse.json<OdinWatchApiResponse>(
      { ok: false, error: 'Unable to load the specified take record.' },
      { status: 400 }
    );
  }
  if (!takeRow || !isRecord(takeRow)) {
    return NextResponse.json<OdinWatchApiResponse>(
      { ok: false, error: 'Take not found in this series.' },
      { status: 404 }
    );
  }

  const shotCardId =
    typeof takeRow.shot_card_id === 'string' && UUID_RE.test(takeRow.shot_card_id)
      ? takeRow.shot_card_id
      : null;

  let shotRow: Record<string, unknown> | null = null;
  let worldAssets: Record<string, unknown>[] = [];
  if (shotCardId) {
    const [shotRes, assetsRes] = await Promise.all([
      auth.db
        .from('forge_shot_cards')
        .select('*')
        .eq('id', shotCardId)
        .eq('series_id', seriesId)
        .maybeSingle(),
      auth.db
        .from('forge_world_assets')
        .select('id, name, asset_type, visual_prompt, negative_prompt')
        .eq('series_id', seriesId),
    ]);
    if (!shotRes.error && isRecord(shotRes.data)) {
      shotRow = shotRes.data;
    }
    if (!assetsRes.error && Array.isArray(assetsRes.data)) {
      worldAssets = (assetsRes.data as unknown[]).filter((item): item is Record<string, unknown> =>
        isRecord(item)
      );
    }
  }

  const dialectRec = isRecord(takeRow.dialect_payload) ? takeRow.dialect_payload : {};

  // Deterministic SHA-256 prompt hash for 7-day $0 exact autopsy cache
  const promptHash = sha256Hex(
    JSON.stringify({
      compiledPrompt: trimText(takeRow.compiled_prompt, 4000),
      visualPrompt: trimText(shotRow?.visual_prompt, 2000),
      cameraMotion: trimText(shotRow?.camera_motion, 40),
      shotType: trimText(shotRow?.shot_type, 40),
      negativePrompt:
        trimText(shotRow?.negative_prompt, 1500) ||
        trimText(takeRow.negative_prompt, 1500),
      dialogueDeliveryMode:
        trimText(shotRow?.dialogue_delivery_mode, 32) ||
        trimText(dialectRec.dialogueDeliveryMode, 32) ||
        'lip_sync',
      durationSeconds: clampNumber(
        shotRow?.duration_seconds ?? takeRow.duration_seconds,
        0.5,
        120,
        5,
        1
      ),
      aspectRatio:
        trimText(shotRow?.aspect_ratio, 16) ||
        trimText(takeRow.aspect_ratio, 16) ||
        auth.series.primary_aspect_ratio ||
        '16:9',
    })
  );

  const admin = createAdminClient();

  if (!forceRewatch && !benchmarkYoutubeUrl) {
    const cacheDb = admin ?? auth.db;
    const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: cachedRow, error: cacheErr } = await cacheDb
      .from('odin_take_autopsies')
      .select('*')
      .eq('take_id', takeId)
      .eq('user_id', auth.user.id)
      .gte('created_at', sevenDaysAgoIso)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (cacheErr) {
      if (!isMissingSchemaError(cacheErr)) {
        console.warn('[api/forge/odin/watch] autopsy cache lookup warning:', cacheErr.message);
      }
    } else if (
      cachedRow &&
      isRecord(cachedRow) &&
      typeof cachedRow.id === 'string' &&
      isRecord(cachedRow.suggested_shot_patch) &&
      cachedRow.suggested_shot_patch._promptHash === promptHash
    ) {
      let cachedSpawnedRune: OdinKnowledgeRune | null = null;
      const spawnedRuneId =
        typeof cachedRow.spawned_rune_id === 'string' && UUID_RE.test(cachedRow.spawned_rune_id)
          ? cachedRow.spawned_rune_id
          : null;
      if (spawnedRuneId) {
        const { data: runeRow, error: runeErr } = await cacheDb
          .from('odin_knowledge_directory')
          .select('*')
          .eq('id', spawnedRuneId)
          .or(`owner_user_id.eq.${auth.user.id},scope.eq.global`)
          .maybeSingle();
        if (!runeErr && runeRow) {
          cachedSpawnedRune = normalizeRuneDbRow(runeRow);
        }
      }

      const cachedFindings: OdinTakeAutopsyTimestampFinding[] = [];
      if (Array.isArray(cachedRow.timestamp_findings)) {
        for (const f of cachedRow.timestamp_findings) {
          if (!isRecord(f)) continue;
          cachedFindings.push({
            timecode: trimText(f.timecode, 20) || '00:00',
            category: trimText(f.category, 32) || 'framing',
            observed: trimText(f.observed, 300),
            fix: trimText(f.fix, 300),
          });
        }
      }

      const cachedScore = clampNumber(cachedRow.alignment_score, 0, 100, 70);
      const cachedSurgicalEditPrompt =
        clampSurgicalEditPrompt(cachedRow.suggested_shot_patch._surgicalEditPrompt, cachedScore) ||
        clampSurgicalEditPrompt(dialectRec._surgicalEditPrompt, cachedScore);

      return NextResponse.json<OdinWatchApiResponse>({
        ok: true,
        cacheHit: true,
        creditsCharged: 0,
        sparkCreditsCharged: 0,
        message: 'Loaded cached 7-day autopsy — 0 ⚡ charged. Click Re-Watch Fresh to re-analyze.',
        persistedToServer: true,
        schema0016Applied: true,
        modelUsed: 'odin-autopsy-cache',
        autopsy: {
          id: cachedRow.id,
          takeId,
          shotId: typeof cachedRow.shot_id === 'string' ? cachedRow.shot_id : shotCardId,
          seriesId: typeof cachedRow.series_id === 'string' ? cachedRow.series_id : seriesId,
          alignmentScore: cachedScore,
          verdict: VALID_VERDICTS.has(cachedRow.verdict as OdinAutopsyVerdict)
            ? (cachedRow.verdict as OdinAutopsyVerdict)
            : 'needs_tweak',
          summary: trimText(cachedRow.summary, 1000),
          timestampFindings: cachedFindings,
          suggestedShotPatch: stripPromptHashFromPatch(cachedRow.suggested_shot_patch),
          suggestedSurgicalEditPrompt: cachedSurgicalEditPrompt,
          spawnedRune: cachedSpawnedRune,
          modelUsed: 'odin-autopsy-cache',
          sparkCreditsCharged: 0,
          createdAt:
            typeof cachedRow.created_at === 'string'
              ? cachedRow.created_at
              : new Date().toISOString(),
        },
      });
    }
  }

  // Dual-rail Gemini credential resolution
  const rawBillingMode = trimText(body.billingMode ?? body.billing_mode, 32).toLowerCase();
  const headerKey = request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const headerProvider = normalizeGeminiByokProviderAlias(
    request.headers.get('x-ff-byok-provider')?.trim() ?? ''
  );

  let byokKey: string | null = null;
  if (rawBillingMode !== 'spark_credits') {
    if (headerKey && (!headerProvider || headerProvider === 'gemini_veo')) {
      if (!isValidGeminiApiKeyFormat(headerKey)) {
        return NextResponse.json<OdinWatchApiResponse>(
          {
            ok: false,
            error: 'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
          },
          { status: 400 }
        );
      }
      byokKey = headerKey;
    } else {
      byokKey = await resolveStoredByokGeminiKey(auth.supabase, auth.user.id);
    }
  }

  let billingMode: 'byok' | 'spark_credits';
  let apiKey = '';
  if (rawBillingMode === 'spark_credits') {
    billingMode = 'spark_credits';
  } else if (rawBillingMode === 'byok') {
    if (!byokKey) {
      return NextResponse.json<OdinWatchApiResponse>(
        {
          ok: false,
          error: 'Connect a valid personal Gemini API key in Bifrost to run Eye of Odin Watch at no Spark cost.',
        },
        { status: 400 }
      );
    }
    billingMode = 'byok';
    apiKey = byokKey;
  } else {
    billingMode = byokKey ? 'byok' : 'spark_credits';
    if (byokKey) apiKey = byokKey;
  }

  const managedGemini = resolveManagedEngineKey('gemini_veo');
  if (billingMode === 'spark_credits') {
    if (!managedGemini.configured || !managedGemini.apiKey) {
      return NextResponse.json<OdinWatchApiResponse>(
        {
          ok: false,
          error:
            'Managed Eye of Odin inspection is not currently available. Connect a personal Gemini API key in Bifrost to continue.',
        },
        { status: 503 }
      );
    }
    apiKey = managedGemini.apiKey;
  }

  // Acquire video part(s) safely before reserving Spark credits
  const takeBillingMode = trimText(takeRow.billing_mode, 32);
  const previewVideoUrl =
    typeof takeRow.preview_video_url === 'string' ? takeRow.preview_video_url.trim() : '';
  const providerJobId =
    typeof takeRow.provider_job_id === 'string' ? takeRow.provider_job_id.trim() : '';
  const dialectInteractionId =
    typeof dialectRec.interactionId === 'string' ? dialectRec.interactionId.trim() : '';
  const interactionIdCandidate =
    (dialectInteractionId.startsWith('v1_') ? dialectInteractionId : '') ||
    (providerJobId.startsWith('v1_') ? providerJobId : '');

  const isGeminiTake =
    Boolean(interactionIdCandidate) ||
    (previewVideoUrl.length > 0 && isGeminiFilesUrl(previewVideoUrl));

  let takeFetchKey = apiKey;
  if (isGeminiTake) {
    if (takeBillingMode === 'spark_credits' && managedGemini.configured && managedGemini.apiKey) {
      takeFetchKey = managedGemini.apiKey;
    } else if (takeBillingMode !== 'spark_credits' && byokKey) {
      takeFetchKey = byokKey;
    }
  }
  const sameKeyForTakeAndAudit = takeFetchKey === apiKey;

  const videoParts: GeminiVideoPart[] = [];

  if (isGeminiTake) {
    try {
      const target = validateGeminiMediaProxyTarget({
        mediaUri: previewVideoUrl && isGeminiFilesUrl(previewVideoUrl) ? previewVideoUrl : null,
        interactionId:
          !(previewVideoUrl && isGeminiFilesUrl(previewVideoUrl))
            ? interactionIdCandidate
            : null,
      });

      if (target.kind === 'file') {
        if (sameKeyForTakeAndAudit) {
          const cleanUri = toCanonicalGeminiFileUri(target.url);
          if (cleanUri) {
            videoParts.push({ file_data: { mime_type: 'video/mp4', file_uri: cleanUri } });
          } else {
            const downloaded = await fetchGeminiFileAsInlinePart(target.url, takeFetchKey);
            if (!downloaded.ok) {
              return NextResponse.json<OdinWatchApiResponse>(
                { ok: false, error: downloaded.error },
                { status: 502 }
              );
            }
            videoParts.push(downloaded.part);
          }
        } else {
          const downloaded = await fetchGeminiFileAsInlinePart(target.url, takeFetchKey);
          if (!downloaded.ok) {
            return NextResponse.json<OdinWatchApiResponse>(
              { ok: false, error: downloaded.error },
              { status: 502 }
            );
          }
          videoParts.push(downloaded.part);
        }
      } else {
        const interactionRes = await fetch(target.url, {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(30_000),
          headers: { 'x-goog-api-key': takeFetchKey },
        });
        if (!interactionRes.ok) {
          return NextResponse.json<OdinWatchApiResponse>(
            {
              ok: false,
              error: `Unable to load Gemini Omni take details (HTTP ${interactionRes.status}).`,
            },
            { status: 502 }
          );
        }
        const interactionJson = (await interactionRes.json()) as unknown;
        const parsedInteraction = parseGeminiOmniInteractionResponse(interactionJson);
        if (parsedInteraction.status === 'running') {
          return NextResponse.json<OdinWatchApiResponse>(
            {
              ok: false,
              error: 'This take is still rendering. Wait for completion before running Eye of Odin Watch.',
            },
            { status: 409 }
          );
        }
        if (parsedInteraction.status === 'failed') {
          return NextResponse.json<OdinWatchApiResponse>(
            { ok: false, error: 'Cannot inspect a failed Gemini Omni render.' },
            { status: 400 }
          );
        }
        if (parsedInteraction.inlineVideoBase64) {
          const rawB64 = parsedInteraction.inlineVideoBase64.includes(',')
            ? parsedInteraction.inlineVideoBase64.slice(
                parsedInteraction.inlineVideoBase64.indexOf(',') + 1
              )
            : parsedInteraction.inlineVideoBase64;
          const compact = rawB64.replace(/\s+/g, '');
          const maxEncodedLen = Math.ceil((ODIN_MAX_INLINE_VIDEO_BYTES * 4) / 3) + 16;
          if (!compact || compact.length > maxEncodedLen) {
            return NextResponse.json<OdinWatchApiResponse>(
              { ok: false, error: 'Inline take video exceeds the 16 MB inspection limit.' },
              { status: 400 }
            );
          }
          const decodedBytes = Buffer.from(compact, 'base64');
          if (decodedBytes.byteLength === 0 || decodedBytes.byteLength > ODIN_MAX_INLINE_VIDEO_BYTES) {
            return NextResponse.json<OdinWatchApiResponse>(
              { ok: false, error: 'Inline take video is empty or exceeds the 16 MB limit.' },
              { status: 400 }
            );
          }
          const rawMime = (parsedInteraction.inlineVideoMimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
          const safeMime = SAFE_VIDEO_MIME_RE.test(rawMime) ? rawMime : 'video/mp4';
          videoParts.push({ inline_data: { mime_type: safeMime, data: compact } });
        } else if (parsedInteraction.mediaUri) {
          const nestedTarget = validateGeminiMediaProxyTarget({
            mediaUri: parsedInteraction.mediaUri,
          });
          if (sameKeyForTakeAndAudit) {
            const cleanUri = toCanonicalGeminiFileUri(nestedTarget.url);
            if (cleanUri) {
              videoParts.push({ file_data: { mime_type: 'video/mp4', file_uri: cleanUri } });
            } else {
              const downloaded = await fetchGeminiFileAsInlinePart(nestedTarget.url, takeFetchKey);
              if (!downloaded.ok) {
                return NextResponse.json<OdinWatchApiResponse>(
                  { ok: false, error: downloaded.error },
                  { status: 502 }
                );
              }
              videoParts.push(downloaded.part);
            }
          } else {
            const downloaded = await fetchGeminiFileAsInlinePart(nestedTarget.url, takeFetchKey);
            if (!downloaded.ok) {
              return NextResponse.json<OdinWatchApiResponse>(
                { ok: false, error: downloaded.error },
                { status: 502 }
              );
            }
            videoParts.push(downloaded.part);
          }
        }
      }
    } catch (err) {
      console.warn(
        '[api/forge/odin/watch] Gemini take video acquisition error:',
        redactSecrets(err instanceof Error ? err.message : 'acquisition error', [takeFetchKey, apiKey])
      );
      if (!benchmarkYoutubeUrl) {
        return NextResponse.json<OdinWatchApiResponse>(
          { ok: false, error: 'Unable to safely load the Gemini take clip for inspection.' },
          { status: 502 }
        );
      }
    }
  } else if (previewVideoUrl) {
    if (!isSafeOdinCitationHttpsUrl(previewVideoUrl)) {
      return NextResponse.json<OdinWatchApiResponse>(
        { ok: false, error: 'Take preview video URL failed public HTTPS safety checks.' },
        { status: 400 }
      );
    }
    try {
      const videoRes = await fetch(previewVideoUrl, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(25_000),
      });
      if (!videoRes.ok) {
        return NextResponse.json<OdinWatchApiResponse>(
          { ok: false, error: `Unable to fetch take video clip (HTTP ${videoRes.status}).` },
          { status: 502 }
        );
      }
      const rawContentType =
        videoRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
      if (
        rawContentType &&
        !rawContentType.startsWith('video/') &&
        rawContentType !== 'application/octet-stream'
      ) {
        return NextResponse.json<OdinWatchApiResponse>(
          { ok: false, error: 'Take preview URL did not return a video media stream.' },
          { status: 400 }
        );
      }
      const buf = await readResponseBytesWithLimit(videoRes, ODIN_MAX_INLINE_VIDEO_BYTES);
      if (!buf || buf.byteLength === 0) {
        return NextResponse.json<OdinWatchApiResponse>(
          { ok: false, error: 'Take video clip is empty or exceeds the 16 MB inline limit.' },
          { status: 400 }
        );
      }
      const safeMime = SAFE_VIDEO_MIME_RE.test(rawContentType) ? rawContentType : 'video/mp4';
      videoParts.push({
        inline_data: {
          mime_type: safeMime,
          data: buf.toString('base64'),
        },
      });
    } catch (err) {
      console.warn(
        '[api/forge/odin/watch] public HTTPS preview video fetch failed:',
        redactSecrets(err instanceof Error ? err.message : 'fetch error')
      );
      return NextResponse.json<OdinWatchApiResponse>(
        { ok: false, error: 'Unable to download the take video clip for inspection.' },
        { status: 502 }
      );
    }
  } else if (
    takeRow.embed_provider === 'youtube' &&
    typeof takeRow.embed_external_id === 'string' &&
    YOUTUBE_ID_RE.test(takeRow.embed_external_id.trim())
  ) {
    const takeYoutube = validateOdinBenchmarkYoutubeUrl(
      `https://www.youtube.com/watch?v=${takeRow.embed_external_id.trim()}`
    );
    if (takeYoutube) {
      videoParts.push({ file_data: { file_uri: takeYoutube } });
    }
  }

  if (benchmarkYoutubeUrl) {
    videoParts.push({ file_data: { file_uri: benchmarkYoutubeUrl } });
  }

  if (videoParts.length === 0) {
    return NextResponse.json<OdinWatchApiResponse>(
      { ok: false, error: 'Take does not have an inspectable video clip yet.' },
      { status: 400 }
    );
  }

  let activeHoldId: string | null = null;
  let sparkCreditsCharged = 0;

  const refundHoldIfNeeded = async (reason: string): Promise<void> => {
    if (activeHoldId && admin) {
      const holdToRelease = activeHoldId;
      activeHoldId = null;
      await releaseSparkHoldRpc(holdToRelease, reason, admin);
    }
  };

  try {
    if (billingMode === 'spark_credits') {
      if (!admin) {
        return NextResponse.json<OdinWatchApiResponse>(
          { ok: false, error: 'Spark Credits service is currently unavailable.' },
          { status: 503 }
        );
      }

      const reserve = await reserveSparkCreditsRpc(
        {
          userId: auth.user.id,
          seriesId,
          shotCardId,
          idempotencyKey: `odin_watch:${randomUUID()}`,
          engineSlug: 'odin_watch',
          modelVariant: ODIN_GEMINI_MODEL_CHAIN[0],
          resolution: 'multimodal',
          durationSeconds: 5,
          credits: ODIN_WATCH_SPARK_COST,
          wholesaleUsd: 0.005,
          maxConcurrent: 4,
        },
        admin
      );

      if (!reserve.ok) {
        if (reserve.schemaMissing || reserve.errorCode === 'admin_client_unavailable') {
          return NextResponse.json<OdinWatchApiResponse>(
            {
              ok: false,
              error:
                'Spark Credits tables are not active yet. Connect a personal Gemini API key in Bifrost to inspect takes.',
            },
            { status: 503 }
          );
        }
        if (reserve.errorCode === 'insufficient_credits') {
          return NextResponse.json<OdinWatchApiResponse>(
            {
              ok: false,
              error: `Insufficient Spark Credits. Eye of Odin Watch requires ${ODIN_WATCH_SPARK_COST} Spark.`,
            },
            { status: 402 }
          );
        }
        if (reserve.errorCode === 'max_concurrent_holds') {
          return NextResponse.json<OdinWatchApiResponse>(
            {
              ok: false,
              error: 'Too many Spark operations are currently in flight. Please wait a moment.',
            },
            { status: 429, headers: { 'Retry-After': '5' } }
          );
        }
        return NextResponse.json<OdinWatchApiResponse>(
          { ok: false, error: 'Unable to reserve Spark Credits for take inspection.' },
          { status: 500 }
        );
      }

      activeHoldId = reserve.holdId;
      sparkCreditsCharged = ODIN_WATCH_SPARK_COST;
    }

    const taggedCharIds = Array.isArray(shotRow?.character_asset_ids)
      ? new Set(
          shotRow.character_asset_ids.filter((id): id is string => typeof id === 'string')
        )
      : new Set<string>();
    const taggedChars = worldAssets
      .filter((a) => typeof a.id === 'string' && taggedCharIds.has(a.id))
      .map(
        (a) =>
          `${trimText(a.name, 60)}: ${trimText(a.visual_prompt, 240)} (avoid: ${trimText(a.negative_prompt, 120)})`
      )
      .slice(0, 6);

    const auditPromptText = [
      'You are Eye of Odin, a surgical film director & continuity supervisor auditing an AI-generated shot take.',
      benchmarkYoutubeUrl && videoParts.length >= 2
        ? 'The FIRST video is the generated take. The SECOND video is the reference benchmark clip to compare pacing, blocking, framing, and motion against.'
        : benchmarkYoutubeUrl
          ? 'Inspect the attached YouTube reference benchmark clip and distill actionable direction rules for this shot.'
          : 'Inspect the attached generated take video frame-by-frame against the shot specification.',
      `Series genre tags: ${(auth.series.genre_tags ?? []).join(', ') || 'unspecified'}`,
      `Target engine: ${trimText(takeRow.platform_slug, 40) || 'unknown'}`,
      `Compiled prompt: ${trimText(takeRow.compiled_prompt, 1800) || '(none)'}`,
      shotRow
        ? `Shot card spec — type: ${trimText(shotRow.shot_type, 32)}, camera: ${trimText(shotRow.camera_motion, 32)}, aspect: ${trimText(shotRow.aspect_ratio, 16)}, dialogueDeliveryMode: ${trimText(shotRow.dialogue_delivery_mode, 32)}, durationSeconds: ${String(shotRow.duration_seconds ?? 5)}, visualPrompt: ${trimText(shotRow.visual_prompt, 800)}`
        : 'No linked Shot Card specification.',
      taggedChars.length > 0 ? `Tagged characters:\n${taggedChars.join('\n')}` : '',
      'Return STRICT JSON ONLY with this exact structure (no markdown fences, no raw HTML, no URLs):',
      JSON.stringify({
        alignmentScore: 78,
        verdict: 'pass | needs_tweak | reshoot_recommended',
        summary: '2-3 crisp directorial sentences.',
        timestampFindings: [
          {
            timecode: '00:01.5',
            category: 'blocking | character_separation | lip_sync | motion | framing | lighting | style_drift | audio',
            observed: 'What actually happened on screen.',
            fix: 'Concrete 1-sentence directorial fix.',
          },
        ],
        suggestedShotPatch: {
          visualPrompt: 'optional improved prompt',
          negativePrompt: 'optional improved negative prompt',
          cameraMotion: 'optional valid camera motion enum',
          dialogueDeliveryMode: 'optional lip_sync | telepathy_closed_mouth | offscreen_vo',
          durationSeconds: 5,
        },
        suggestedSurgicalEditPrompt:
          'Single targeted <=35-word video repair instruction when alignmentScore >= 45, or empty string when alignmentScore < 45.',
        candidateRuneProposal: {
          runeType: 'take_autopsy_lesson',
          slug: 'short-kebab-slug',
          title: 'Short reusable rule title (3..90 chars)',
          targetEngine: 'all or engine slug',
          mediumTags: ['2d_anime | 2_5d_illustrated | 3d_cgi | live_action_cinema | archival_documentary'],
          aspectRatios: ['16:9 | 2.35:1 | 4:3 | 9:16 | 1:1'],
          rulePayload: {
            prependDirective: 'optional <=140 chars',
            appendMotionRule: 'optional <=160 chars',
            audioDeliveryDirective: 'optional <=140 chars',
            extraNegativeGuardrails: ['optional short negative token'],
          },
        },
      }),
    ]
      .filter(Boolean)
      .join('\n\n');

    // Video part(s) FIRST in contents[0].parts, text prompt LAST; NO agentic processing.
    const parts: GeminiContentPart[] = [...videoParts, { text: auditPromptText }];

    let parsedOutput: Record<string, unknown> | null = null;
    let modelUsed = '';
    let lastStatus = 0;

    for (const model of ODIN_GEMINI_MODEL_CHAIN) {
      const endpoint = `${GEMINI_API_BASE}/models/${model}:generateContent`;
      let res: Response;
      try {
        res = await fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(45_000),
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.2,
            },
          }),
        });
      } catch (err) {
        console.warn(
          '[api/forge/odin/watch] Gemini generateContent network error:',
          model,
          redactSecrets(err instanceof Error ? err.message : 'network error', [apiKey, takeFetchKey])
        );
        lastStatus = 502;
        continue;
      }

      if (!res.ok) {
        lastStatus = res.status;
        const errBody = await res.text().catch((readErr: unknown) => {
          console.warn('[api/forge/odin/watch] error body read failed:', readErr);
          return '';
        });
        console.warn(
          '[api/forge/odin/watch] Gemini model rejected:',
          model,
          res.status,
          redactSecrets(errBody, [apiKey, takeFetchKey]).slice(0, 220)
        );
        if (res.status === 401 || res.status === 403) {
          await refundHoldIfNeeded('odin_watch_auth_failed');
          return NextResponse.json<OdinWatchApiResponse>(
            {
              ok: false,
              error: 'Gemini rejected the configured API credentials.',
            },
            { status: 401 }
          );
        }
        if (RETRYABLE_STATUSES.has(res.status)) {
          continue;
        }
        await refundHoldIfNeeded('odin_watch_upstream_error');
        return NextResponse.json<OdinWatchApiResponse>(
          {
            ok: false,
            error: 'Eye of Odin could not complete the video autopsy right now. Please try again.',
          },
          { status: 502 }
        );
      }

      const json = (await res.json()) as unknown;
      const candidates = isRecord(json) && Array.isArray(json.candidates) ? json.candidates : [];
      const firstCand = isRecord(candidates[0]) ? candidates[0] : null;
      const content = firstCand && isRecord(firstCand.content) ? firstCand.content : null;
      const respParts = content && Array.isArray(content.parts) ? content.parts : [];
      const textChunk = respParts
        .filter((p): p is { text: string } => isRecord(p) && typeof p.text === 'string')
        .map((p) => p.text)
        .join('\n');

      const candidateObj = parseJsonObjectSafe(textChunk);
      if (candidateObj) {
        parsedOutput = candidateObj;
        modelUsed = model;
        break;
      }
    }

    if (!parsedOutput) {
      await refundHoldIfNeeded('odin_watch_no_valid_output');
      return NextResponse.json<OdinWatchApiResponse>(
        {
          ok: false,
          error:
            lastStatus === 429
              ? 'Eye of Odin inspection is temporarily busy. Please try again in a few moments.'
              : 'Eye of Odin did not return a structured autopsy. Your Spark Credit was refunded if charged.',
        },
        { status: lastStatus === 429 ? 429 : 502 }
      );
    }

    const alignmentScore = clampNumber(parsedOutput.alignmentScore, 0, 100, 70);
    const rawVerdict = trimText(parsedOutput.verdict, 32) as OdinAutopsyVerdict;
    const verdict: OdinAutopsyVerdict = VALID_VERDICTS.has(rawVerdict)
      ? rawVerdict
      : alignmentScore >= 80
        ? 'pass'
        : alignmentScore >= 55
          ? 'needs_tweak'
          : 'reshoot_recommended';

    const summary =
      scrubText(trimText(parsedOutput.summary, 1200), 800) ||
      'Eye of Odin completed inspecting this take.';

    const timestampFindings: OdinTakeAutopsyTimestampFinding[] = [];
    if (Array.isArray(parsedOutput.timestampFindings)) {
      for (const item of parsedOutput.timestampFindings) {
        if (!isRecord(item)) continue;
        const observed = scrubText(trimText(item.observed, 400), 300);
        const fix = scrubText(trimText(item.fix, 400), 300);
        if (!observed && !fix) continue;
        timestampFindings.push({
          timecode: scrubText(trimText(item.timecode, 24), 20) || '00:00',
          category: scrubText(trimText(item.category, 40), 32) || 'framing',
          observed,
          fix,
        });
        if (timestampFindings.length >= 12) break;
      }
    }

    const suggestedShotPatch: OdinSuggestedShotPatch = {};
    if (isRecord(parsedOutput.suggestedShotPatch)) {
      const rawPatch = parsedOutput.suggestedShotPatch;
      const vp =
        typeof rawPatch.visualPrompt === 'string'
          ? scrubText(rawPatch.visualPrompt, 2000)
          : '';
      const np =
        typeof rawPatch.negativePrompt === 'string'
          ? scrubText(rawPatch.negativePrompt, 1000)
          : '';
      const cm = trimText(rawPatch.cameraMotion, 32) as ForgeCameraMotion;
      const ddm = trimText(rawPatch.dialogueDeliveryMode, 32) as ForgeDialogueDeliveryMode;

      if (vp) suggestedShotPatch.visualPrompt = vp;
      if (np) suggestedShotPatch.negativePrompt = np;
      if (VALID_CAMERA_MOTIONS.has(cm)) suggestedShotPatch.cameraMotion = cm;
      if (VALID_DIALOGUE_DELIVERY_MODES.has(ddm)) {
        suggestedShotPatch.dialogueDeliveryMode = ddm;
      }
      if (
        typeof rawPatch.durationSeconds === 'number' &&
        Number.isFinite(rawPatch.durationSeconds)
      ) {
        suggestedShotPatch.durationSeconds = clampNumber(
          rawPatch.durationSeconds,
          0.5,
          120,
          5,
          1
        );
      }
    }

    const suggestedSurgicalEditPrompt = clampSurgicalEditPrompt(
      parsedOutput.suggestedSurgicalEditPrompt,
      alignmentScore
    );

    // Settle Spark hold strictly after valid parsed autopsy
    if (activeHoldId && admin) {
      const holdToSettle = activeHoldId;
      activeHoldId = null;
      const settleRes = await settleSparkHoldRpc(holdToSettle, null, admin);
      if (!settleRes.ok) {
        console.warn(
          '[api/forge/odin/watch] settle warning after autopsy:',
          settleRes.errorCode ?? 'unknown'
        );
      }
    }

    let spawnedRune: OdinKnowledgeRune | null = null;
    let schema0016Applied = true;
    let persistedToServer = false;
    let warning: string | undefined;
    const now = new Date().toISOString();
    let autopsyId = `local-autopsy-${randomUUID()}`;

    const candidateProposal = sanitizeCandidateRuneProposal(
      parsedOutput.candidateRuneProposal,
      takeId
    );
    if (candidateProposal) {
      const evalResult = evaluateCandidateOdinRune({
        proposal: { ...candidateProposal, evidenceTakeId: takeId },
        seriesId,
      });

      if (admin) {
        const saved = await upsertSeriesRuneAndAudit({
          admin,
          userId: auth.user.id,
          seriesId,
          evalResult,
        });
        if (saved.schemaMissing) {
          schema0016Applied = false;
          warning =
            'Live autopsy completed, but Eye of Odin Directory storage is pending the latest database migration.';
        } else {
          spawnedRune = saved.rune;
        }
      } else {
        schema0016Applied = false;
      }
    } else if (!admin) {
      schema0016Applied = false;
    }

    // Best-effort persist _surgicalEditPrompt onto the take's dialect_payload JSONB
    if (suggestedSurgicalEditPrompt || typeof dialectRec._surgicalEditPrompt === 'string') {
      const nextDialect: Record<string, unknown> = {
        ...dialectRec,
        _surgicalEditPrompt: suggestedSurgicalEditPrompt,
      };
      const takeUpdater = admin ?? auth.db;
      const { error: takeUpdateErr } = await takeUpdater
        .from('forge_shot_takes')
        .update({
          dialect_payload: nextDialect,
          updated_at: now,
        })
        .eq('id', takeId)
        .eq('series_id', seriesId);
      if (
        takeUpdateErr &&
        !isMissingSchemaError(takeUpdateErr) &&
        !isMissingColumnError(takeUpdateErr)
      ) {
        console.warn(
          '[api/forge/odin/watch] non-fatal take surgical edit prompt save warning:',
          takeUpdateErr.message
        );
      }
    }

    if (admin && schema0016Applied) {
      const { data: insertedAutopsy, error: autopsyErr } = await admin
        .from('odin_take_autopsies')
        .insert({
          take_id: takeId,
          shot_id: shotCardId,
          series_id: seriesId,
          user_id: auth.user.id,
          alignment_score: alignmentScore,
          verdict,
          summary,
          timestamp_findings: timestampFindings,
          suggested_shot_patch: {
            ...suggestedShotPatch,
            _promptHash: promptHash,
            _surgicalEditPrompt: suggestedSurgicalEditPrompt,
          },
          spawned_rune_id: spawnedRune?.id ?? null,
        })
        .select('id, created_at')
        .single();

      if (autopsyErr) {
        if (isMissingSchemaError(autopsyErr)) {
          schema0016Applied = false;
          warning =
            'Live autopsy completed, but Eye of Odin Directory storage is pending the latest database migration.';
        } else {
          console.warn('[api/forge/odin/watch] autopsy insert warning:', autopsyErr.message);
          warning = 'Autopsy completed, though saving it to history failed.';
        }
      } else if (insertedAutopsy && isRecord(insertedAutopsy)) {
        if (typeof insertedAutopsy.id === 'string') autopsyId = insertedAutopsy.id;
        persistedToServer = true;
      }
    }

    const autopsy: OdinTakeAutopsyResult = {
      id: autopsyId,
      takeId,
      shotId: shotCardId,
      seriesId,
      alignmentScore,
      verdict,
      summary,
      timestampFindings,
      suggestedShotPatch,
      suggestedSurgicalEditPrompt,
      spawnedRune,
      modelUsed,
      billingMode,
      sparkCreditsCharged,
      createdAt: now,
    };

    const responsePayload: OdinWatchApiResponse = {
      ok: true,
      autopsy,
      persistedToServer,
      schema0016Applied,
      billingMode,
      sparkCreditsCharged,
      creditsCharged: sparkCreditsCharged,
      modelUsed,
      ...(warning ? { warning } : {}),
    };
    return NextResponse.json(responsePayload);
  } catch (err) {
    console.warn(
      '[api/forge/odin/watch] unexpected error:',
      redactSecrets(err instanceof Error ? err.message : 'unknown error', [apiKey, takeFetchKey])
    );
    await refundHoldIfNeeded('odin_watch_unexpected_error');
    return NextResponse.json<OdinWatchApiResponse>(
      {
        ok: false,
        error: 'Eye of Odin watch encountered an unexpected error. Please try again.',
      },
      { status: 502 }
    );
  }
}
