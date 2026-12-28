import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireStaffCapability } from '@/lib/auth/staff-rbac';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import { computeMemoryEngramSha256 } from '@/lib/forge/odin-counsel-engine';
import {
  computeOdinRuneSha256,
  evaluateCandidateOdinRune,
  isSafeOdinCitationHttpsUrl,
  quarantineAndSanitizeUntrustedText,
  slugifyOdinRune,
  type OdinCitation,
  type OdinGoldenEvalReport,
  type OdinKnowledgeRune,
  type OdinMediumTag,
  type OdinRunePayloadV1,
  type OdinRuneProposalInput,
  type OdinRuneScope,
  type OdinRuneStatus,
  type OdinRuneType,
} from '@/lib/forge/odin-directory-guardrails';
import {
  generateOdinEmbedding768,
  ODIN_PACK_SCHEMA_VERSION,
  validateAndSanitizeOdinCartridge,
} from '@/lib/forge/odin-foundry-cartridge';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
  VALID_ASPECT_RATIOS,
} from '@/lib/forge/ownership';
import { resolveManagedEngineKey } from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  OdinChatThreadRecord,
  OdinComputeOverrideMode,
  OdinEngramKind,
  OdinEngramStatus,
  OdinMemoryApiResponse,
  OdinMemoryConsentMode,
  OdinMemoryEngramRecord,
  OdinVoiceRegister,
} from '@/lib/types/phase21-odin-counsel.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
const VALID_VOICE_REGISTERS = new Set<OdinVoiceRegister>([
  'norse_showrunner',
  'chief_sakkan',
  'allfather_architect',
]);
const VALID_CONSENT_MODES = new Set<OdinMemoryConsentMode>([
  'ask_every_time',
  'auto_with_undo',
  'off',
]);
const VALID_COMPUTE_OVERRIDES = new Set<OdinComputeOverrideMode>([
  'auto',
  'deep_think',
  'web_docs',
  'python_math',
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

function formatPgVector(vec: number[] | null): string | null {
  if (!vec || vec.length !== 768) return null;
  return `[${vec.map((n) => (Number.isFinite(n) ? n.toFixed(6) : '0')).join(',')}]`;
}

function scrubText(raw: string, maxLen: number): string {
  return quarantineAndSanitizeUntrustedText(raw, { stripUrls: true }).sanitizedText.slice(0, maxLen);
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = scrubText(item, 32).toLowerCase();
    if (cleaned) unique.add(cleaned);
    if (unique.size >= 6) break;
  }
  return Array.from(unique);
}

async function resolveOptionalEmbeddingKey(
  request: NextRequest,
  supabase: SupabaseClient,
  userId: string
): Promise<string | null> {
  const headerKey = request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const headerProvider = normalizeGeminiByokProviderAlias(
    request.headers.get('x-ff-byok-provider')?.trim() ?? ''
  );
  if (headerKey && (!headerProvider || headerProvider === 'gemini_veo') && isValidGeminiApiKeyFormat(headerKey)) {
    return headerKey;
  }
  if (isCloudEncryptionConfigured()) {
    const { data, error } = await supabase
      .from('maker_provider_connections')
      .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
      .eq('user_id', userId)
      .in('provider', [...getProviderLookupAliases('gemini_veo')])
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);
    if (!error && Array.isArray(data) && data.length > 0) {
      const row = data[0];
      if (isRecord(row) && typeof row.encrypted_key_ciphertext === 'string') {
        try {
          const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
          if (isValidGeminiApiKeyFormat(decrypted)) return decrypted;
        } catch (err) {
          console.warn(
            '[api/forge/odin/memory] decrypt stored Gemini key warning:',
            redactSecrets(err instanceof Error ? err.message : 'decrypt error')
          );
        }
      }
    } else if (error && !isMissingSchemaError(error) && !isMissingColumnError(error)) {
      console.warn('[api/forge/odin/memory] stored key lookup warning:', error.message);
    }
  }
  const managed = resolveManagedEngineKey('odin_counsel');
  return managed.configured ? managed.apiKey : null;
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

function normalizeRuneRow(raw: unknown): OdinKnowledgeRune | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null;
  const now = new Date().toISOString();
  const citations: OdinCitation[] = [];
  if (Array.isArray(raw.source_citations)) {
    for (const c of raw.source_citations) {
      if (isRecord(c) && typeof c.uri === 'string' && isSafeOdinCitationHttpsUrl(c.uri)) {
        citations.push({
          title: trimText(c.title, 120) || 'Grounded Source',
          uri: c.uri.trim(),
        });
      }
    }
  }
  return {
    id: raw.id,
    scope: (raw.scope as OdinRuneScope) ?? 'global',
    status: (raw.status as OdinRuneStatus) ?? 'active',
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
    source_citations: citations,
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

function sanitizeRuneProposalInput(raw: unknown): OdinRuneProposalInput | null {
  if (!isRecord(raw)) return null;
  const title = scrubText(trimText(raw.title, 120), 90);
  if (title.length < 3) return null;
  const runeTypeRaw = trimText(raw.runeType, 40) as OdinRuneType;
  const runeType: OdinRuneType = VALID_RUNE_TYPES.has(runeTypeRaw) ? runeTypeRaw : 'dialect_rule';
  const mediumTags: OdinMediumTag[] = Array.isArray(raw.mediumTags)
    ? raw.mediumTags.filter(
        (m): m is OdinMediumTag => typeof m === 'string' && VALID_MEDIUM_TAGS.has(m as OdinMediumTag)
      )
    : [];
  const aspectRatios: AspectRatio[] = Array.isArray(raw.aspectRatios)
    ? raw.aspectRatios.filter(
        (r): r is AspectRatio => typeof r === 'string' && VALID_ASPECT_RATIOS.has(r as AspectRatio)
      )
    : [];
  const citations: OdinCitation[] = [];
  if (Array.isArray(raw.citations)) {
    for (const item of raw.citations) {
      if (isRecord(item) && typeof item.uri === 'string' && isSafeOdinCitationHttpsUrl(item.uri)) {
        citations.push({
          title: scrubText(trimText(item.title, 120), 120) || 'Grounded Source',
          uri: item.uri.trim(),
        });
      }
    }
  }
  const rulePayload = isRecord(raw.rulePayload) ? (raw.rulePayload as OdinRunePayloadV1) : {};
  return {
    runeType,
    slug: slugifyOdinRune(typeof raw.slug === 'string' && raw.slug.trim() ? raw.slug : title),
    title,
    targetEngine: trimText(raw.targetEngine, 40).toLowerCase() || 'all',
    mediumTags: mediumTags.length > 0 ? mediumTags : ['live_action_cinema'],
    aspectRatios,
    rulePayload,
    citations,
    evidenceTakeId: null,
  };
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rawSeriesId = (
    request.nextUrl.searchParams.get('seriesId') ??
    request.nextUrl.searchParams.get('series_id') ??
    ''
  ).trim();
  let authorizedSeriesId: string | null = null;
  if (rawSeriesId) {
    const auth = await authorizeForgeSeriesAccess(rawSeriesId);
    if (!auth.ok) return auth.response;
    authorizedSeriesId = rawSeriesId;
  }

  const readDb = createAdminClient() ?? authPrecheck.supabase;
  const userId = authPrecheck.user.id;
  let query = readDb
    .from('odin_memory_engrams')
    .select(
      'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
    )
    .eq('user_id', userId)
    .in('status', ['active', 'pending_consent'])
    .order('updated_at', { ascending: false })
    .limit(100);

  query = authorizedSeriesId
    ? query.or(`series_id.is.null,series_id.eq.${authorizedSeriesId}`)
    : query.is('series_id', null);

  const { data, error } = await query;
  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json<OdinMemoryApiResponse>({
        ok: true,
        activeMemories: [],
        pendingMemories: [],
        schema0019Applied: false,
        persistedToServer: false,
      });
    }
    console.warn('[api/forge/odin/memory] GET warning:', error.message);
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'Unable to load Muninn memory engrams.' },
      { status: 500 }
    );
  }

  const engrams = (data ?? [])
    .map((row) => normalizeEngramRow(row))
    .filter((e): e is OdinMemoryEngramRecord => e !== null && e.user_id === userId);

  return NextResponse.json<OdinMemoryApiResponse>({
    ok: true,
    activeMemories: engrams.filter((e) => e.status === 'active'),
    pendingMemories: engrams.filter((e) => e.status === 'pending_consent'),
    schema0019Applied: true,
    persistedToServer: true,
  });
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const action = trimText(body.action, 40);
  const userId = authPrecheck.user.id;
  const now = new Date().toISOString();

  if (action === 'promote_curator_global') {
    const staffGuard = await requireStaffCapability('system:gpu_finops');
    if (!staffGuard.ok) return staffGuard.response;

    const admin = staffGuard.adminClient;
    const targetKind = trimText(body.targetKind, 24);
    const promotedFromSeriesId =
      typeof body.seriesId === 'string' && UUID_RE.test(body.seriesId.trim())
        ? body.seriesId.trim()
        : null;

    if (targetKind === 'rune') {
      const proposal = sanitizeRuneProposalInput(body.runeProposal);
      if (!proposal) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'A valid runeProposal payload is required.' },
          { status: 400 }
        );
      }

      const evalResult = evaluateCandidateOdinRune({
        proposal,
        seriesId: promotedFromSeriesId,
      });
      if (
        !evalResult.gate1Passed ||
        !evalResult.gate2Passed ||
        !evalResult.gate3Report.passed ||
        evalResult.gate3Report.passedCount < evalResult.gate3Report.totalCount
      ) {
        return NextResponse.json<OdinMemoryApiResponse>(
          {
            ok: false,
            schema0019Applied: true,
            error: `Rune failed Gates 1–3 (${evalResult.gate3Report.passedCount}/${evalResult.gate3Report.totalCount} Golden Eval) and cannot be promoted globally.`,
          },
          { status: 400 }
        );
      }

      const slug = slugifyOdinRune(evalResult.sanitizedProposal.slug ?? evalResult.sanitizedProposal.title);
      const { data: existingRow, error: lookupErr } = await admin
        .from('odin_knowledge_directory')
        .select('*')
        .eq('scope', 'global')
        .is('owner_user_id', null)
        .is('series_id', null)
        .eq('slug', slug)
        .maybeSingle();

      if (lookupErr) {
        if (isMissingSchemaError(lookupErr)) {
          return NextResponse.json<OdinMemoryApiResponse>({
            ok: false,
            schema0019Applied: false,
            persistedToServer: false,
            error: 'Global Odin Directory migration (0016) is not applied yet.',
          });
        }
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Unable to check existing global Rune.' },
          { status: 500 }
        );
      }

      const globalSha = computeOdinRuneSha256({
        ...evalResult.sanitizedProposal,
        scope: 'global',
        status: 'active',
        promotedBy: userId,
      });
      const baseFields = {
        scope: 'global',
        status: 'active',
        owner_user_id: null,
        series_id: null,
        rune_type: evalResult.sanitizedProposal.runeType,
        slug,
        title: evalResult.sanitizedProposal.title,
        target_engine: evalResult.sanitizedProposal.targetEngine ?? 'all',
        medium_tags: evalResult.sanitizedProposal.mediumTags,
        aspect_ratios: evalResult.sanitizedProposal.aspectRatios ?? [],
        rule_payload: evalResult.sanitizedProposal.rulePayload,
        source_citations: evalResult.sanitizedProposal.citations ?? [],
        evidence_take_id: null,
        golden_eval_passed: true,
        golden_eval_report: evalResult.gate3Report,
        quarantine_reason: null,
        sha256_hash: globalSha,
        promoted_from_series_id: promotedFromSeriesId,
        updated_at: now,
      };

      const isUpdate = isRecord(existingRow) && typeof existingRow.id === 'string';
      const saveRes = isUpdate
        ? await admin
            .from('odin_knowledge_directory')
            .update({
              ...baseFields,
              version: clampNumber(existingRow.version, 1, 99999, 1) + 1,
            })
            .eq('id', existingRow.id as string)
            .select('*')
            .single()
        : await admin
            .from('odin_knowledge_directory')
            .insert({ ...baseFields, version: 1, applied_count: 0, crowned_count: 0 })
            .select('*')
            .single();

      if (saveRes.error) {
        if (isMissingSchemaError(saveRes.error)) {
          return NextResponse.json<OdinMemoryApiResponse>({
            ok: false,
            schema0019Applied: false,
            persistedToServer: false,
            error: 'Global Odin Directory migration (0016) is not applied yet.',
          });
        }
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Unable to promote global Rune.' },
          { status: 500 }
        );
      }

      const promotedRune = normalizeRuneRow(saveRes.data);
      if (promotedRune) {
        const nextState = {
          id: promotedRune.id,
          scope: 'global',
          status: 'active',
          slug: promotedRune.slug,
          title: promotedRune.title,
          version: promotedRune.version,
          promoted_from_counsel: true,
        };
        const auditSha = computeOdinRuneSha256({
          actor: userId,
          event: 'promote_to_global',
          previousState: isUpdate ? existingRow : null,
          nextState,
          timestamp: now,
        });
        const { error: auditErr } = await admin.from('odin_directory_audit_log').insert({
          rune_id: promotedRune.id,
          actor_user_id: userId,
          event_type: 'promote_to_global',
          previous_state: isUpdate ? existingRow : null,
          next_state: nextState,
          sha256_hash: auditSha,
        });
        if (auditErr && !isMissingSchemaError(auditErr)) {
          console.warn('[api/forge/odin/memory] audit log warning:', auditErr.message);
        }
      }

      return NextResponse.json<OdinMemoryApiResponse>({
        ok: true,
        promotedRune,
        schema0019Applied: true,
        persistedToServer: Boolean(promotedRune),
        message: 'Promoted Rune to Global Canon after 10/10 Golden Eval.',
      });
    }

    if (targetKind === 'shot_dna') {
      const rawEntry = isRecord(body.shotDnaEntry) ? body.shotDnaEntry : null;
      if (!rawEntry) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'A valid shotDnaEntry object is required.' },
          { status: 400 }
        );
      }
      const cartridgeCheck = validateAndSanitizeOdinCartridge({
        schemaVersion: ODIN_PACK_SCHEMA_VERSION,
        packTitle: 'Counsel Curator Promotion',
        shotDnaEntries: [rawEntry],
      });
      if (!cartridgeCheck.ok || cartridgeCheck.shotDnaEntries.length === 0) {
        return NextResponse.json<OdinMemoryApiResponse>(
          {
            ok: false,
            schema0019Applied: true,
            error:
              cartridgeCheck.rejectedReasons[0] ??
              'Shot DNA entry failed Gates 1–2 safety verification.',
          },
          { status: 400 }
        );
      }

      const entry = cartridgeCheck.shotDnaEntries[0];
      const embKey = await resolveOptionalEmbeddingKey(request, authPrecheck.supabase, userId);
      const embeddingVec = embKey
        ? await generateOdinEmbedding768(
            `${entry.title}\n${entry.dnaSummary}\n${entry.cameraBlockingRule}`,
            embKey
          )
        : null;
      const embeddingLiteral = formatPgVector(embeddingVec);

      const upsertPayload: Record<string, unknown> = {
        slug: entry.slug,
        title: entry.title,
        source_kind: 'chat_cartridge',
        source_label: entry.sourceLabel ?? 'Odin Counsel Curator Promotion',
        source_url: entry.sourceUrl ?? null,
        medium_tag: entry.mediumTag,
        aspect_ratio: entry.aspectRatio,
        shot_type: entry.shotType,
        camera_motion: entry.cameraMotion,
        tempo_pacing: entry.tempoPacing,
        dna_summary: entry.dnaSummary,
        camera_blocking_rule: entry.cameraBlockingRule,
        lighting_grade_rule: entry.lightingGradeRule ?? null,
        audio_layering_rule: entry.audioLayeringRule ?? null,
        anti_failure_guardrails: entry.antiFailureGuardrails,
        engine_payload_templates: entry.enginePayloadTemplates,
        motion_blueprint_slug: entry.motionBlueprintSlug ?? null,
        status: 'active',
        sha256_hash: entry.sha256Hash,
        created_by: userId,
        updated_at: now,
      };
      if (embeddingLiteral) {
        upsertPayload.embedding = embeddingLiteral;
      }

      const { error: dnaErr } = await admin
        .from('odin_shot_dna_memory')
        .upsert(upsertPayload, { onConflict: 'slug' });

      if (dnaErr) {
        if (isMissingSchemaError(dnaErr)) {
          return NextResponse.json<OdinMemoryApiResponse>({
            ok: false,
            schema0019Applied: false,
            persistedToServer: false,
            error: 'Odin Shot DNA table (migration 0017) is not applied yet.',
          });
        }
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Unable to promote global Shot DNA entry.' },
          { status: 500 }
        );
      }

      const nextState = {
        target_kind: 'shot_dna',
        slug: entry.slug,
        title: entry.title,
        medium_tag: entry.mediumTag,
        sha256_hash: entry.sha256Hash,
        promoted_from_series_id: promotedFromSeriesId,
      };
      const auditSha = computeOdinRuneSha256({
        actor: userId,
        event: 'promote_to_global',
        previousState: null,
        nextState,
        timestamp: now,
      });
      const { error: auditErr } = await admin.from('odin_directory_audit_log').insert({
        rune_id: null,
        actor_user_id: userId,
        event_type: 'promote_to_global',
        previous_state: null,
        next_state: nextState,
        sha256_hash: auditSha,
      });
      if (auditErr && !isMissingSchemaError(auditErr)) {
        console.warn('[api/forge/odin/memory] shot_dna audit log warning:', auditErr.message);
      }

      return NextResponse.json<OdinMemoryApiResponse>({
        ok: true,
        promotedShotDnaSlug: entry.slug,
        schema0019Applied: true,
        persistedToServer: true,
        message: 'Promoted Shot DNA entry to global Cortex memory.',
      });
    }

    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'targetKind must be "rune" or "shot_dna".' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  if (action === 'dismiss_consent') {
    const engramId =
      typeof body.engramId === 'string' && UUID_RE.test(body.engramId.trim())
        ? body.engramId.trim()
        : null;
    const sha256Hash = trimText(body.sha256Hash, 128);

    if (!engramId && !sha256Hash) {
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'engramId or sha256Hash is required.' },
        { status: 400 }
      );
    }

    if (!admin) {
      return NextResponse.json<OdinMemoryApiResponse>({
        ok: true,
        schema0019Applied: false,
        persistedToServer: false,
        message: 'Dismissed locally.',
      });
    }

    if (engramId) {
      const { data: existing, error: lookupErr } = await admin
        .from('odin_memory_engrams')
        .select('id, user_id')
        .eq('id', engramId)
        .maybeSingle();

      if (lookupErr) {
        if (isMissingSchemaError(lookupErr)) {
          return NextResponse.json<OdinMemoryApiResponse>({
            ok: true,
            schema0019Applied: false,
            persistedToServer: false,
          });
        }
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Unable to look up memory proposal.' },
          { status: 500 }
        );
      }
      if (!existing || !isRecord(existing)) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Memory proposal not found.' },
          { status: 404 }
        );
      }
      if (existing.user_id !== userId) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'You do not have permission to dismiss this memory.' },
          { status: 403 }
        );
      }

      const { error: updateErr } = await admin
        .from('odin_memory_engrams')
        .update({ status: 'archived', updated_at: now })
        .eq('id', engramId)
        .eq('user_id', userId);
      if (updateErr) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Unable to dismiss memory proposal.' },
          { status: 500 }
        );
      }
    } else {
      const { error: updateErr } = await admin
        .from('odin_memory_engrams')
        .update({ status: 'archived', updated_at: now })
        .eq('user_id', userId)
        .eq('sha256_hash', sha256Hash);
      if (updateErr && isMissingSchemaError(updateErr)) {
        return NextResponse.json<OdinMemoryApiResponse>({
          ok: true,
          schema0019Applied: false,
          persistedToServer: false,
        });
      }
    }

    return NextResponse.json<OdinMemoryApiResponse>({
      ok: true,
      schema0019Applied: true,
      persistedToServer: true,
      message: 'Memory proposal dismissed.',
    });
  }

  if (action === 'confirm_consent' || action === 'create_manual') {
    const kindRaw = trimText(body.engramKind, 40) as OdinEngramKind;
    if (!VALID_ENGRAM_KINDS.has(kindRaw)) {
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'Invalid engramKind.' },
        { status: 400 }
      );
    }

    const scope = body.scope === 'series_only' ? 'series_only' : 'user_global';
    let targetSeriesId: string | null = null;
    if (scope === 'series_only') {
      const rawSeriesId = trimText(body.seriesId, 64);
      const auth = await authorizeForgeSeriesAccess(rawSeriesId);
      if (!auth.ok) return auth.response;
      targetSeriesId = rawSeriesId;
    }

    const rawSummary = typeof body.summary === 'string' ? body.summary.trim() : '';
    const gate1 = quarantineAndSanitizeUntrustedText(rawSummary, { stripUrls: true });
    const summary = gate1.sanitizedText.trim().slice(0, 280);
    if (!gate1.passed || summary.length < 8) {
      return NextResponse.json<OdinMemoryApiResponse>(
        {
          ok: false,
          schema0019Applied: true,
          error: !gate1.passed
            ? 'Memory summary was rejected by Gate 1 safety quarantine.'
            : 'Memory summary must be at least 8 characters.',
        },
        { status: 400 }
      );
    }

    const triggerTags = sanitizeTags(body.triggerTags);
    const sha256Hash = computeMemoryEngramSha256({
      engramKind: kindRaw,
      seriesId: targetSeriesId,
      summary,
    });

    if (!admin) {
      return NextResponse.json<OdinMemoryApiResponse>({
        ok: true,
        schema0019Applied: false,
        persistedToServer: false,
        engram: {
          id: `local-${sha256Hash.slice(0, 12)}`,
          user_id: userId,
          series_id: targetSeriesId,
          engram_kind: kindRaw,
          summary,
          trigger_tags: triggerTags,
          source_message_id: null,
          confidence_score: 0.95,
          applied_count: 0,
          status: 'active',
          sha256_hash: sha256Hash,
          created_at: now,
          updated_at: now,
        },
        message: 'Saved locally (database admin client unavailable).',
      });
    }

    const engramId =
      action === 'confirm_consent' &&
      typeof body.engramId === 'string' &&
      UUID_RE.test(body.engramId.trim())
        ? body.engramId.trim()
        : null;

    let existingOwnedId: string | null = null;
    if (engramId) {
      const { data: existing, error: lookupErr } = await admin
        .from('odin_memory_engrams')
        .select('id, user_id')
        .eq('id', engramId)
        .maybeSingle();

      if (lookupErr) {
        if (isMissingSchemaError(lookupErr)) {
          return NextResponse.json<OdinMemoryApiResponse>({
            ok: true,
            schema0019Applied: false,
            persistedToServer: false,
          });
        }
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Unable to verify memory ownership.' },
          { status: 500 }
        );
      }
      if (existing && isRecord(existing) && existing.user_id !== userId) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'You do not have permission to modify this memory.' },
          { status: 403 }
        );
      }
      if (existing && isRecord(existing) && existing.user_id === userId) {
        existingOwnedId = engramId;
      }
    }

    let safeSourceMessageId: string | null = null;
    if (
      action === 'confirm_consent' &&
      typeof body.sourceMessageId === 'string' &&
      UUID_RE.test(body.sourceMessageId.trim())
    ) {
      const { data: msgRow } = await admin
        .from('odin_chat_messages')
        .select('id')
        .eq('id', body.sourceMessageId.trim())
        .eq('user_id', userId)
        .maybeSingle();
      if (isRecord(msgRow) && typeof msgRow.id === 'string') {
        safeSourceMessageId = msgRow.id;
      }
    }

    const embKey = await resolveOptionalEmbeddingKey(request, authPrecheck.supabase, userId);
    const embeddingVec = embKey ? await generateOdinEmbedding768(summary, embKey) : null;
    const embeddingLiteral = formatPgVector(embeddingVec);

    const payload: Record<string, unknown> = {
      user_id: userId,
      series_id: targetSeriesId,
      engram_kind: kindRaw,
      summary,
      trigger_tags: triggerTags,
      ...(safeSourceMessageId ? { source_message_id: safeSourceMessageId } : {}),
      confidence_score: 0.95,
      status: 'active',
      sha256_hash: sha256Hash,
      updated_at: now,
    };
    if (embeddingLiteral) {
      payload.embedding = embeddingLiteral;
    }

    const saveRes = existingOwnedId
      ? await admin
          .from('odin_memory_engrams')
          .update(payload)
          .eq('id', existingOwnedId)
          .eq('user_id', userId)
          .select(
            'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
          )
          .single()
      : await admin
          .from('odin_memory_engrams')
          .upsert(payload, { onConflict: 'user_id,sha256_hash' })
          .select(
            'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
          )
          .single();

    if (saveRes.error) {
      if (isMissingSchemaError(saveRes.error)) {
        return NextResponse.json<OdinMemoryApiResponse>({
          ok: true,
          schema0019Applied: false,
          persistedToServer: false,
          engram: {
            id: `local-${sha256Hash.slice(0, 12)}`,
            user_id: userId,
            series_id: targetSeriesId,
            engram_kind: kindRaw,
            summary,
            trigger_tags: triggerTags,
            source_message_id: null,
            confidence_score: 0.95,
            applied_count: 0,
            status: 'active',
            sha256_hash: sha256Hash,
            created_at: now,
            updated_at: now,
          },
          message: 'Saved locally (migration 0019 pending).',
        });
      }
      if (saveRes.error.code === '23505') {
        const { data: existingDup } = await admin
          .from('odin_memory_engrams')
          .update({ status: 'active', summary, trigger_tags: triggerTags, updated_at: now })
          .eq('user_id', userId)
          .eq('sha256_hash', sha256Hash)
          .select(
            'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
          )
          .maybeSingle();
        return NextResponse.json<OdinMemoryApiResponse>({
          ok: true,
          engram: normalizeEngramRow(existingDup),
          schema0019Applied: true,
          persistedToServer: true,
          message: 'Memory engram saved to Muninn.',
        });
      }
      console.warn('[api/forge/odin/memory] POST save warning:', saveRes.error.message);
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'Unable to save memory engram.' },
        { status: 500 }
      );
    }

    return NextResponse.json<OdinMemoryApiResponse>({
      ok: true,
      engram: normalizeEngramRow(saveRes.data),
      schema0019Applied: true,
      persistedToServer: true,
      message: 'Memory engram saved to Muninn.',
    });
  }

  return NextResponse.json<OdinMemoryApiResponse>(
    {
      ok: false,
      schema0019Applied: true,
      error: 'Unsupported action. Use confirm_consent, dismiss_consent, create_manual, or promote_curator_global.',
    },
    { status: 400 }
  );
}

export async function PATCH(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const userId = authPrecheck.user.id;
  const now = new Date().toISOString();
  const admin = createAdminClient();

  if (!admin) {
    return NextResponse.json<OdinMemoryApiResponse>({
      ok: true,
      schema0019Applied: false,
      persistedToServer: false,
    });
  }

  const threadId = trimText(body.threadId ?? body.thread_id, 64);
  if (threadId) {
    if (!UUID_RE.test(threadId)) {
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'Invalid threadId UUID.' },
        { status: 400 }
      );
    }

    const { data: existingThread, error: lookupErr } = await admin
      .from('odin_chat_threads')
      .select('id, user_id')
      .eq('id', threadId)
      .maybeSingle();

    if (lookupErr) {
      if (isMissingSchemaError(lookupErr)) {
        return NextResponse.json<OdinMemoryApiResponse>({
          ok: true,
          schema0019Applied: false,
          persistedToServer: false,
        });
      }
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'Unable to look up thread.' },
        { status: 500 }
      );
    }
    if (!existingThread || !isRecord(existingThread)) {
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'Thread not found.' },
        { status: 404 }
      );
    }
    if (existingThread.user_id !== userId) {
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'You do not have permission to edit this thread.' },
        { status: 403 }
      );
    }

    const updateFields: Record<string, unknown> = { updated_at: now };
    const consentRaw = trimText(body.memory_consent_mode ?? body.memoryConsentMode, 40) as OdinMemoryConsentMode;
    const voiceRaw = trimText(body.voice_register ?? body.voiceRegister, 40) as OdinVoiceRegister;
    const computeRaw = trimText(body.default_compute_mode ?? body.defaultComputeMode, 40) as OdinComputeOverrideMode;

    if (consentRaw) {
      if (!VALID_CONSENT_MODES.has(consentRaw)) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Invalid memory_consent_mode.' },
          { status: 400 }
        );
      }
      updateFields.memory_consent_mode = consentRaw;
    }
    if (voiceRaw) {
      if (!VALID_VOICE_REGISTERS.has(voiceRaw)) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Invalid voice_register.' },
          { status: 400 }
        );
      }
      updateFields.voice_register = voiceRaw;
    }
    if (computeRaw) {
      if (!VALID_COMPUTE_OVERRIDES.has(computeRaw)) {
        return NextResponse.json<OdinMemoryApiResponse>(
          { ok: false, schema0019Applied: true, error: 'Invalid default_compute_mode.' },
          { status: 400 }
        );
      }
      updateFields.default_compute_mode = computeRaw;
    }

    const { data: updatedThread, error: updateErr } = await admin
      .from('odin_chat_threads')
      .update(updateFields)
      .eq('id', threadId)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (updateErr) {
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'Unable to update thread preferences.' },
        { status: 500 }
      );
    }

    return NextResponse.json<OdinMemoryApiResponse>({
      ok: true,
      thread: normalizeThreadRow(updatedThread),
      schema0019Applied: true,
      persistedToServer: true,
      message: 'Thread preferences updated.',
    });
  }

  // Edit owned memory summary
  const engramId = trimText(body.id ?? body.engramId, 64);
  if (!UUID_RE.test(engramId)) {
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'A valid threadId or memory id UUID is required.' },
      { status: 400 }
    );
  }

  const { data: existing, error: lookupErr } = await admin
    .from('odin_memory_engrams')
    .select('id, user_id, series_id, engram_kind, trigger_tags')
    .eq('id', engramId)
    .maybeSingle();

  if (lookupErr) {
    if (isMissingSchemaError(lookupErr)) {
      return NextResponse.json<OdinMemoryApiResponse>({
        ok: true,
        schema0019Applied: false,
        persistedToServer: false,
      });
    }
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'Unable to look up memory engram.' },
      { status: 500 }
    );
  }
  if (!existing || !isRecord(existing)) {
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'Memory engram not found.' },
      { status: 404 }
    );
  }
  if (existing.user_id !== userId) {
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'You do not have permission to edit this memory.' },
      { status: 403 }
    );
  }

  const rawSummary = typeof body.summary === 'string' ? body.summary.trim() : '';
  const gate1 = quarantineAndSanitizeUntrustedText(rawSummary, { stripUrls: true });
  const summary = gate1.sanitizedText.trim().slice(0, 280);
  if (!gate1.passed || summary.length < 8) {
    return NextResponse.json<OdinMemoryApiResponse>(
      {
        ok: false,
        schema0019Applied: true,
        error: !gate1.passed
          ? 'Memory summary was rejected by Gate 1 safety quarantine.'
          : 'Memory summary must be at least 8 characters.',
      },
      { status: 400 }
    );
  }

  const kindRaw = trimText(body.engramKind ?? body.engram_kind, 40) as OdinEngramKind;
  const engramKind: OdinEngramKind = VALID_ENGRAM_KINDS.has(kindRaw)
    ? kindRaw
    : VALID_ENGRAM_KINDS.has(existing.engram_kind as OdinEngramKind)
      ? (existing.engram_kind as OdinEngramKind)
      : 'taste_preference';
  const seriesId = typeof existing.series_id === 'string' ? existing.series_id : null;
  const triggerTags =
    body.triggerTags !== undefined
      ? sanitizeTags(body.triggerTags)
      : Array.isArray(existing.trigger_tags)
        ? existing.trigger_tags.filter((t): t is string => typeof t === 'string')
        : [];
  const sha256Hash = computeMemoryEngramSha256({ engramKind, seriesId, summary });

  const embKey = await resolveOptionalEmbeddingKey(request, authPrecheck.supabase, userId);
  const embeddingVec = embKey ? await generateOdinEmbedding768(summary, embKey) : null;
  const embeddingLiteral = formatPgVector(embeddingVec);

  const updatePayload: Record<string, unknown> = {
    engram_kind: engramKind,
    summary,
    trigger_tags: triggerTags,
    sha256_hash: sha256Hash,
    updated_at: now,
  };
  if (embeddingLiteral) {
    updatePayload.embedding = embeddingLiteral;
  }

  const { data: updatedRow, error: updateErr } = await admin
    .from('odin_memory_engrams')
    .update(updatePayload)
    .eq('id', engramId)
    .eq('user_id', userId)
    .select(
      'id, user_id, series_id, engram_kind, summary, trigger_tags, source_message_id, confidence_score, applied_count, status, sha256_hash, created_at, updated_at'
    )
    .single();

  if (updateErr) {
    if (updateErr.code === '23505') {
      return NextResponse.json<OdinMemoryApiResponse>(
        { ok: false, schema0019Applied: true, error: 'An identical memory engram already exists.' },
        { status: 409 }
      );
    }
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'Unable to update memory engram.' },
      { status: 500 }
    );
  }

  return NextResponse.json<OdinMemoryApiResponse>({
    ok: true,
    engram: normalizeEngramRow(updatedRow),
    schema0019Applied: true,
    persistedToServer: true,
    message: 'Memory engram updated.',
  });
}

export async function DELETE(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  let engramId = (
    request.nextUrl.searchParams.get('id') ??
    request.nextUrl.searchParams.get('engramId') ??
    ''
  ).trim();

  if (!engramId) {
    const parsedBody = await parseJsonBodyObject(request, true);
    if (!parsedBody.ok) return parsedBody.response;
    engramId = trimText(parsedBody.data.id ?? parsedBody.data.engramId, 64);
  }

  if (!UUID_RE.test(engramId)) {
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'A valid memory id UUID is required.' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json<OdinMemoryApiResponse>({
      ok: true,
      schema0019Applied: false,
      persistedToServer: false,
    });
  }

  const userId = authPrecheck.user.id;
  const { data: existing, error: lookupErr } = await admin
    .from('odin_memory_engrams')
    .select('id, user_id')
    .eq('id', engramId)
    .maybeSingle();

  if (lookupErr) {
    if (isMissingSchemaError(lookupErr)) {
      return NextResponse.json<OdinMemoryApiResponse>({
        ok: true,
        schema0019Applied: false,
        persistedToServer: false,
      });
    }
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'Unable to look up memory engram.' },
      { status: 500 }
    );
  }
  if (!existing || !isRecord(existing)) {
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'Memory engram not found.' },
      { status: 404 }
    );
  }
  if (existing.user_id !== userId) {
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'You do not have permission to delete this memory.' },
      { status: 403 }
    );
  }

  const { error: deleteErr } = await admin
    .from('odin_memory_engrams')
    .delete()
    .eq('id', engramId)
    .eq('user_id', userId);

  if (deleteErr) {
    return NextResponse.json<OdinMemoryApiResponse>(
      { ok: false, schema0019Applied: true, error: 'Unable to delete memory engram.' },
      { status: 500 }
    );
  }

  return NextResponse.json<OdinMemoryApiResponse>({
    ok: true,
    schema0019Applied: true,
    persistedToServer: true,
    message: 'Memory engram permanently forgotten.',
  });
}
