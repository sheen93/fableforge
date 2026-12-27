import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import {
  buildMakerPromotionDiff,
  canManualOverrideQuarantinedRune,
  computeOdinRuneSha256,
  evaluateCandidateOdinRune,
  isSafeOdinCitationHttpsUrl,
  slugifyOdinRune,
  type OdinAuditEventType,
  type OdinAutopsyVerdict,
  type OdinCitation,
  type OdinDirectoryAuditEntry,
  type OdinDirectoryGetResponse,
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
} from '@/lib/forge/odin-directory-guardrails';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeDialogueDeliveryMode,
} from '@/lib/types/phase5-episodic-forge.types';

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
const VALID_DIALOGUE_DELIVERY_MODES = new Set<ForgeDialogueDeliveryMode>([
  'lip_sync',
  'telepathy_closed_mouth',
  'offscreen_vo',
]);

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_RUNE_SCOPES = new Set<OdinRuneScope>(['series', 'maker', 'global']);
const VALID_RUNE_STATUSES = new Set<OdinRuneStatus>(['active', 'quarantined', 'archived']);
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
const VALID_AUDIT_EVENTS = new Set<OdinAuditEventType>([
  'auto_activate_series',
  'quarantine_failed_gate',
  'promote_to_maker',
  'promote_to_global',
  'revert_quarantine',
  'auto_demote_low_winrate',
]);
const VALID_VERDICTS = new Set<OdinAutopsyVerdict>([
  'pass',
  'needs_tweak',
  'reshoot_recommended',
]);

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
    scope: VALID_RUNE_SCOPES.has(raw.scope as OdinRuneScope)
      ? (raw.scope as OdinRuneScope)
      : 'series',
    status: VALID_RUNE_STATUSES.has(raw.status as OdinRuneStatus)
      ? (raw.status as OdinRuneStatus)
      : 'quarantined',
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
          (m): m is OdinMediumTag =>
            typeof m === 'string' && VALID_MEDIUM_TAGS.has(m as OdinMediumTag)
        )
      : [],
    aspect_ratios: Array.isArray(raw.aspect_ratios)
      ? raw.aspect_ratios.filter((r): r is string => typeof r === 'string')
      : [],
    rule_payload: isRecord(raw.rule_payload)
      ? (raw.rule_payload as OdinRunePayloadV1)
      : {},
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

function normalizeAutopsyRow(
  raw: unknown,
  runeById: Map<string, OdinKnowledgeRune>
): OdinTakeAutopsyResult | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.take_id !== 'string') {
    return null;
  }
  const findings: OdinTakeAutopsyTimestampFinding[] = [];
  if (Array.isArray(raw.timestamp_findings)) {
    for (const f of raw.timestamp_findings) {
      if (!isRecord(f)) continue;
      findings.push({
        timecode: trimText(f.timecode, 20) || '00:00',
        category: trimText(f.category, 32) || 'framing',
        observed: trimText(f.observed, 300),
        fix: trimText(f.fix, 300),
      });
    }
  }
  const spawnedId = typeof raw.spawned_rune_id === 'string' ? raw.spawned_rune_id : null;

  const suggestedShotPatch: OdinSuggestedShotPatch = {};
  if (isRecord(raw.suggested_shot_patch)) {
    const patch = raw.suggested_shot_patch;
    if (typeof patch.visualPrompt === 'string') {
      suggestedShotPatch.visualPrompt = patch.visualPrompt;
    }
    if (typeof patch.negativePrompt === 'string') {
      suggestedShotPatch.negativePrompt = patch.negativePrompt;
    }
    if (
      typeof patch.cameraMotion === 'string' &&
      VALID_CAMERA_MOTIONS.has(patch.cameraMotion as ForgeCameraMotion)
    ) {
      suggestedShotPatch.cameraMotion = patch.cameraMotion as ForgeCameraMotion;
    }
    if (
      typeof patch.dialogueDeliveryMode === 'string' &&
      VALID_DIALOGUE_DELIVERY_MODES.has(patch.dialogueDeliveryMode as ForgeDialogueDeliveryMode)
    ) {
      suggestedShotPatch.dialogueDeliveryMode =
        patch.dialogueDeliveryMode as ForgeDialogueDeliveryMode;
    }
    if (typeof patch.durationSeconds === 'number' && Number.isFinite(patch.durationSeconds)) {
      suggestedShotPatch.durationSeconds = patch.durationSeconds;
    }
  }

  return {
    id: raw.id,
    takeId: raw.take_id,
    shotId: typeof raw.shot_id === 'string' ? raw.shot_id : null,
    seriesId: typeof raw.series_id === 'string' ? raw.series_id : '',
    alignmentScore: clampNumber(raw.alignment_score, 0, 100, 70),
    verdict: VALID_VERDICTS.has(raw.verdict as OdinAutopsyVerdict)
      ? (raw.verdict as OdinAutopsyVerdict)
      : 'needs_tweak',
    summary: trimText(raw.summary, 1000),
    timestampFindings: findings,
    suggestedShotPatch,
    spawnedRune: spawnedId ? (runeById.get(spawnedId) ?? null) : null,
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
  };
}

function normalizeAuditRow(raw: unknown): OdinDirectoryAuditEntry | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') return null;
  const eventType = VALID_AUDIT_EVENTS.has(raw.event_type as OdinAuditEventType)
    ? (raw.event_type as OdinAuditEventType)
    : 'revert_quarantine';
  return {
    id: raw.id,
    rune_id: typeof raw.rune_id === 'string' ? raw.rune_id : null,
    actor_user_id: typeof raw.actor_user_id === 'string' ? raw.actor_user_id : null,
    event_type: eventType,
    previous_state: isRecord(raw.previous_state) ? raw.previous_state : null,
    next_state: isRecord(raw.next_state) ? raw.next_state : {},
    sha256_hash: trimText(raw.sha256_hash, 128),
    created_at: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
  };
}

function runeToProposal(rune: OdinKnowledgeRune): OdinRuneProposalInput {
  return {
    runeType: rune.rune_type,
    slug: rune.slug,
    title: rune.title,
    targetEngine: rune.target_engine,
    mediumTags: rune.medium_tags,
    aspectRatios: rune.aspect_ratios as AspectRatio[],
    rulePayload: rune.rule_payload,
    citations: rune.source_citations,
    evidenceTakeId: rune.evidence_take_id,
  };
}

async function appendAuditLog(params: {
  admin: SupabaseClient;
  runeId: string;
  actorUserId: string;
  eventType: OdinAuditEventType;
  previousState: Record<string, unknown> | null;
  nextState: Record<string, unknown>;
}): Promise<void> {
  const sha = computeOdinRuneSha256({
    actor: params.actorUserId,
    event: params.eventType,
    previousState: params.previousState,
    nextState: params.nextState,
    timestamp: new Date().toISOString(),
  });
  const { error } = await params.admin.from('odin_directory_audit_log').insert({
    rune_id: params.runeId,
    actor_user_id: params.actorUserId,
    event_type: params.eventType,
    previous_state: params.previousState,
    next_state: params.nextState,
    sha256_hash: sha,
  });
  if (error && !isMissingSchemaError(error)) {
    console.warn('[api/forge/odin/directory] audit log insert warning:', error.message);
  }
}

async function upsertPromotedRune(params: {
  admin: SupabaseClient;
  targetScope: 'maker' | 'global';
  ownerUserId: string | null;
  sourceRune: OdinKnowledgeRune;
  sha256Hash: string;
  now: string;
}): Promise<{ rune: OdinKnowledgeRune | null; previousState: Record<string, unknown> | null; errorMsg?: string }> {
  const { admin, targetScope, ownerUserId, sourceRune, sha256Hash, now } = params;
  const slug = slugifyOdinRune(sourceRune.slug || sourceRune.title);

  let lookupQuery = admin
    .from('odin_knowledge_directory')
    .select('*')
    .eq('scope', targetScope)
    .is('series_id', null)
    .eq('slug', slug);
  lookupQuery = ownerUserId
    ? lookupQuery.eq('owner_user_id', ownerUserId)
    : lookupQuery.is('owner_user_id', null);

  const { data: existingRow, error: lookupErr } = await lookupQuery.maybeSingle();
  if (lookupErr) {
    return {
      rune: null,
      previousState: null,
      errorMsg: 'Unable to check existing promoted Rune.',
    };
  }

  const baseFields = {
    scope: targetScope,
    status: 'active' as const,
    owner_user_id: ownerUserId,
    series_id: null,
    rune_type: sourceRune.rune_type,
    slug,
    title: sourceRune.title,
    target_engine: sourceRune.target_engine,
    medium_tags: sourceRune.medium_tags,
    aspect_ratios: sourceRune.aspect_ratios,
    rule_payload: sourceRune.rule_payload,
    source_citations: sourceRune.source_citations,
    evidence_take_id: sourceRune.evidence_take_id,
    golden_eval_passed: true,
    golden_eval_report: sourceRune.golden_eval_report,
    quarantine_reason: null,
    sha256_hash: sha256Hash,
    promoted_from_series_id: sourceRune.series_id ?? sourceRune.promoted_from_series_id,
    updated_at: now,
  };

  if (existingRow && isRecord(existingRow) && typeof existingRow.id === 'string') {
    const nextVersion = clampNumber(existingRow.version, 1, 99999, 1) + 1;
    const { data: updated, error: updateErr } = await admin
      .from('odin_knowledge_directory')
      .update({ ...baseFields, version: nextVersion })
      .eq('id', existingRow.id)
      .select('*')
      .single();
    if (updateErr) {
      return {
        rune: null,
        previousState: existingRow,
        errorMsg: 'Unable to update promoted Rune.',
      };
    }
    return { rune: normalizeRuneRow(updated), previousState: existingRow };
  }

  const { data: inserted, error: insertErr } = await admin
    .from('odin_knowledge_directory')
    .insert({ ...baseFields, version: 1, applied_count: 0, crowned_count: 0 })
    .select('*')
    .single();
  if (insertErr) {
    return {
      rune: null,
      previousState: null,
      errorMsg: 'Unable to insert promoted Rune.',
    };
  }
  return { rune: normalizeRuneRow(inserted), previousState: null };
}

function emptyDirectoryResponse(schema0016Applied: boolean): OdinDirectoryGetResponse {
  return {
    ok: true,
    seriesRunes: [],
    makerRunes: [],
    globalRunes: [],
    quarantinedRunes: [],
    recentAutopsies: [],
    auditLog: [],
    schema0016Applied,
  };
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const searchParams = request.nextUrl.searchParams;
  const curatorAll =
    searchParams.get('curatorAll') === '1' || searchParams.get('curatorAll') === 'true';

  if (curatorAll) {
    const session = await getStaffSession();
    if (!session.isAuthenticated || !hasCapability(session, 'system:read')) {
      return NextResponse.json(
        { ok: false, error: 'Curator permission required to view all directory Runes.' },
        { status: 403 }
      );
    }

    const admin = createAdminClient();
    if (!admin) {
      return NextResponse.json<OdinDirectoryGetResponse>(emptyDirectoryResponse(false));
    }

    const [allRunesRes, auditRes] = await Promise.all([
      admin
        .from('odin_knowledge_directory')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(200),
      admin
        .from('odin_directory_audit_log')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    if (
      (allRunesRes.error && isMissingSchemaError(allRunesRes.error)) ||
      (auditRes.error && isMissingSchemaError(auditRes.error))
    ) {
      return NextResponse.json<OdinDirectoryGetResponse>(emptyDirectoryResponse(false));
    }

    if (allRunesRes.error && !isMissingSchemaError(allRunesRes.error)) {
      return NextResponse.json<OdinDirectoryGetResponse>(
        {
          ...emptyDirectoryResponse(true),
          ok: false,
          error: 'Unable to load Odin directory Runes right now.',
        },
        { status: 500 }
      );
    }

    const allRunes = (allRunesRes.data ?? [])
      .map((r) => normalizeRuneRow(r))
      .filter((r): r is OdinKnowledgeRune => r !== null);

    return NextResponse.json<OdinDirectoryGetResponse>({
      ok: true,
      seriesRunes: allRunes.filter((r) => r.scope === 'series' && r.status === 'active'),
      makerRunes: allRunes.filter((r) => r.scope === 'maker' && r.status === 'active'),
      globalRunes: allRunes.filter((r) => r.scope === 'global' && r.status === 'active'),
      quarantinedRunes: allRunes.filter(
        (r) => r.status === 'quarantined' || r.status === 'archived'
      ),
      recentAutopsies: [],
      auditLog: (auditRes.data ?? [])
        .map((a) => normalizeAuditRow(a))
        .filter((a): a is OdinDirectoryAuditEntry => a !== null),
      schema0016Applied: true,
    });
  }

  const rawSeriesId = (searchParams.get('seriesId') ?? searchParams.get('series_id') ?? '').trim();
  let authorizedSeriesId: string | null = null;
  let readDb: SupabaseClient = authPrecheck.supabase;

  if (rawSeriesId) {
    const auth = await authorizeForgeSeriesAccess(rawSeriesId);
    if (!auth.ok) return auth.response;
    authorizedSeriesId = rawSeriesId;
    readDb = auth.db;
  } else {
    const admin = createAdminClient();
    if (admin) readDb = admin;
  }

  const userId = authPrecheck.user.id;

  const seriesQuery = authorizedSeriesId
    ? readDb
        .from('odin_knowledge_directory')
        .select('*')
        .eq('scope', 'series')
        .eq('status', 'active')
        .eq('series_id', authorizedSeriesId)
        .order('updated_at', { ascending: false })
    : Promise.resolve({ data: [], error: null });

  const autopsiesQuery = authorizedSeriesId
    ? readDb
        .from('odin_take_autopsies')
        .select('*')
        .eq('series_id', authorizedSeriesId)
        .order('created_at', { ascending: false })
        .limit(12)
    : Promise.resolve({ data: [], error: null });

  const [seriesRes, makerRes, globalRes, quarantinedRes, autopsiesRes, auditRes] =
    await Promise.all([
      seriesQuery,
      readDb
        .from('odin_knowledge_directory')
        .select('*')
        .eq('scope', 'maker')
        .eq('status', 'active')
        .eq('owner_user_id', userId)
        .order('updated_at', { ascending: false }),
      readDb
        .from('odin_knowledge_directory')
        .select('*')
        .eq('scope', 'global')
        .eq('status', 'active')
        .order('updated_at', { ascending: false }),
      readDb
        .from('odin_knowledge_directory')
        .select('*')
        .eq('owner_user_id', userId)
        .in('status', ['quarantined', 'archived'])
        .order('updated_at', { ascending: false }),
      autopsiesQuery,
      readDb
        .from('odin_directory_audit_log')
        .select('*')
        .eq('actor_user_id', userId)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

  const anyMissingSchema = [
    seriesRes.error,
    makerRes.error,
    globalRes.error,
    quarantinedRes.error,
    autopsiesRes.error,
    auditRes.error,
  ].some((err) => Boolean(err && isMissingSchemaError(err)));

  if (anyMissingSchema) {
    return NextResponse.json<OdinDirectoryGetResponse>(emptyDirectoryResponse(false));
  }

  if (
    seriesRes.error ||
    makerRes.error ||
    globalRes.error
  ) {
    return NextResponse.json<OdinDirectoryGetResponse>(
      {
        ...emptyDirectoryResponse(true),
        ok: false,
        error: 'Unable to load Odin directory Runes right now.',
      },
      { status: 500 }
    );
  }

  const seriesRunes = (seriesRes.data ?? [])
    .map((r) => normalizeRuneRow(r))
    .filter((r): r is OdinKnowledgeRune => r !== null);
  const makerRunes = (makerRes.data ?? [])
    .map((r) => normalizeRuneRow(r))
    .filter((r): r is OdinKnowledgeRune => r !== null);
  const globalRunes = (globalRes.data ?? [])
    .map((r) => normalizeRuneRow(r))
    .filter((r): r is OdinKnowledgeRune => r !== null);
  const quarantinedRunes = (quarantinedRes.data ?? [])
    .map((r) => normalizeRuneRow(r))
    .filter((r): r is OdinKnowledgeRune => r !== null);

  const runeById = new Map<string, OdinKnowledgeRune>();
  for (const r of [...seriesRunes, ...makerRunes, ...globalRunes, ...quarantinedRunes]) {
    runeById.set(r.id, r);
  }

  const recentAutopsies = (autopsiesRes.data ?? [])
    .map((a) => normalizeAutopsyRow(a, runeById))
    .filter((a): a is OdinTakeAutopsyResult => a !== null);

  const auditLog = (auditRes.data ?? [])
    .map((a) => normalizeAuditRow(a))
    .filter((a): a is OdinDirectoryAuditEntry => a !== null);

  return NextResponse.json<OdinDirectoryGetResponse>({
    ok: true,
    seriesRunes,
    makerRunes,
    globalRunes,
    quarantinedRunes,
    recentAutopsies,
    auditLog,
    schema0016Applied: true,
  });
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const action = trimText(body.action, 40);
  const runeId = trimText(body.runeId ?? body.rune_id, 64);

  if (!UUID_RE.test(runeId)) {
    return NextResponse.json(
      { ok: false, error: 'A valid runeId UUID is required.' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: 'Eye of Odin Directory service is temporarily unavailable.' },
      { status: 503 }
    );
  }

  const { data: runeRow, error: lookupErr } = await admin
    .from('odin_knowledge_directory')
    .select('*')
    .eq('id', runeId)
    .maybeSingle();

  if (lookupErr) {
    if (isMissingSchemaError(lookupErr)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Eye of Odin Directory is pending the latest database migration.',
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: false, error: 'Unable to fetch the specified Rune.' },
      { status: 400 }
    );
  }

  const rune = normalizeRuneRow(runeRow);
  if (!rune) {
    return NextResponse.json(
      { ok: false, error: 'Rune not found.' },
      { status: 404 }
    );
  }

  const now = new Date().toISOString();

  if (action === 'promote_to_maker') {
    if (rune.scope !== 'series') {
      return NextResponse.json(
        { ok: false, error: 'Only Series sandbox Runes can be promoted to Maker scope.' },
        { status: 400 }
      );
    }
    if (rune.owner_user_id !== authPrecheck.user.id) {
      return NextResponse.json(
        { ok: false, error: 'You do not have permission to promote this Rune.' },
        { status: 403 }
      );
    }
    if (!rune.golden_eval_passed) {
      return NextResponse.json(
        { ok: false, error: 'Rune must pass the 10-fixture Golden Eval before promotion.' },
        { status: 400 }
      );
    }

    const confirmedDiffSha256 = trimText(
      body.confirmedDiffSha256 ?? body.confirmed_diff_sha256,
      128
    ).toLowerCase();
    const diff = buildMakerPromotionDiff(rune);
    if (!confirmedDiffSha256 || confirmedDiffSha256 !== diff.diffSha256.toLowerCase()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Promotion diff confirmation does not match the current Rune state. Review the preview diff and confirm again.',
          diff,
        },
        { status: 409 }
      );
    }

    const recheck = evaluateCandidateOdinRune({
      proposal: runeToProposal(rune),
      seriesId: rune.series_id ?? 'maker-promotion-check',
    });
    if (!recheck.gate1Passed || !recheck.gate2Passed || !recheck.gate3Report.passed) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Rune failed 5-Gate safety re-verification and cannot be promoted.',
        },
        { status: 400 }
      );
    }

    const promotedSha = computeOdinRuneSha256({
      ...runeToProposal(rune),
      scope: 'maker',
      status: 'active',
      promotedFrom: rune.id,
    });

    const upsertRes = await upsertPromotedRune({
      admin,
      targetScope: 'maker',
      ownerUserId: authPrecheck.user.id,
      sourceRune: rune,
      sha256Hash: promotedSha,
      now,
    });

    if (!upsertRes.rune) {
      return NextResponse.json(
        { ok: false, error: upsertRes.errorMsg ?? 'Unable to promote Rune to Maker scope.' },
        { status: 400 }
      );
    }

    await appendAuditLog({
      admin,
      runeId: upsertRes.rune.id,
      actorUserId: authPrecheck.user.id,
      eventType: 'promote_to_maker',
      previousState: {
        source_rune_id: rune.id,
        source_scope: rune.scope,
        source_status: rune.status,
        existing_maker: upsertRes.previousState,
      },
      nextState: {
        id: upsertRes.rune.id,
        scope: upsertRes.rune.scope,
        status: upsertRes.rune.status,
        slug: upsertRes.rune.slug,
        title: upsertRes.rune.title,
        version: upsertRes.rune.version,
        diff_sha256: diff.diffSha256,
      },
    });

    return NextResponse.json({
      ok: true,
      rune: upsertRes.rune,
      diff,
      schema0016Applied: true,
    });
  }

  if (action === 'revert_quarantine') {
    const isOwner = rune.owner_user_id === authPrecheck.user.id;
    if (!isOwner) {
      const staff = await getStaffSession();
      const canCurate =
        staff.isAuthenticated &&
        (staff.isSuperCurator ||
          hasCapability(staff, 'guild:feature_series') ||
          hasCapability(staff, 'system:migrations'));
      if (!canCurate) {
        return NextResponse.json(
          { ok: false, error: 'You do not have permission to quarantine this Rune.' },
          { status: 403 }
        );
      }
    }

    const quarantineReason =
      trimText(body.reason, 300) || 'Reverted to quarantine for manual review.';
    const { data: updatedRow, error: updateErr } = await admin
      .from('odin_knowledge_directory')
      .update({
        status: 'quarantined',
        quarantine_reason: quarantineReason,
        updated_at: now,
      })
      .eq('id', rune.id)
      .select('*')
      .single();

    if (updateErr) {
      return NextResponse.json(
        { ok: false, error: 'Unable to revert Rune to quarantine.' },
        { status: 400 }
      );
    }

    const updatedRune = normalizeRuneRow(updatedRow);
    await appendAuditLog({
      admin,
      runeId: rune.id,
      actorUserId: authPrecheck.user.id,
      eventType: 'revert_quarantine',
      previousState: {
        status: rune.status,
        scope: rune.scope,
        quarantine_reason: rune.quarantine_reason,
      },
      nextState: {
        status: 'quarantined',
        scope: rune.scope,
        quarantine_reason: quarantineReason,
      },
    });

    return NextResponse.json({
      ok: true,
      rune: updatedRune,
      schema0016Applied: true,
    });
  }

  if (action === 'promote_to_global') {
    const staff = await getStaffSession();
    if (
      !staff.isAuthenticated ||
      !(staff.isSuperCurator || hasCapability(staff, 'system:migrations'))
    ) {
      return NextResponse.json(
        { ok: false, error: 'Curator/Admin role required to promote Runes to Global Canon.' },
        { status: 403 }
      );
    }

    if (!rune.golden_eval_passed) {
      return NextResponse.json(
        { ok: false, error: 'Rune must pass the 10-fixture Golden Eval before Global promotion.' },
        { status: 400 }
      );
    }

    const recheck = evaluateCandidateOdinRune({
      proposal: runeToProposal(rune),
      seriesId: rune.series_id ?? 'global-canon-check',
    });
    if (!recheck.gate1Passed || !recheck.gate2Passed || !recheck.gate3Report.passed) {
      return NextResponse.json(
        { ok: false, error: 'Rune failed 5-Gate re-verification and cannot join Global Canon.' },
        { status: 400 }
      );
    }

    const globalSha = computeOdinRuneSha256({
      ...runeToProposal(rune),
      scope: 'global',
      status: 'active',
      promotedFrom: rune.id,
    });

    const upsertRes = await upsertPromotedRune({
      admin,
      targetScope: 'global',
      ownerUserId: null,
      sourceRune: rune,
      sha256Hash: globalSha,
      now,
    });

    if (!upsertRes.rune) {
      return NextResponse.json(
        { ok: false, error: upsertRes.errorMsg ?? 'Unable to promote Rune to Global Canon.' },
        { status: 400 }
      );
    }

    await appendAuditLog({
      admin,
      runeId: upsertRes.rune.id,
      actorUserId: authPrecheck.user.id,
      eventType: 'promote_to_global',
      previousState: {
        source_rune_id: rune.id,
        source_scope: rune.scope,
        source_status: rune.status,
        existing_global: upsertRes.previousState,
      },
      nextState: {
        id: upsertRes.rune.id,
        scope: 'global',
        status: 'active',
        slug: upsertRes.rune.slug,
        title: upsertRes.rune.title,
        version: upsertRes.rune.version,
      },
    });

    return NextResponse.json({
      ok: true,
      rune: upsertRes.rune,
      schema0016Applied: true,
    });
  }

  if (action === 'approve_quarantined_to_series') {
    const isOwner = rune.owner_user_id === authPrecheck.user.id;
    if (!isOwner) {
      const staff = await getStaffSession();
      const canCurate =
        staff.isAuthenticated &&
        (staff.isSuperCurator ||
          hasCapability(staff, 'guild:feature_series') ||
          hasCapability(staff, 'system:migrations'));
      if (!canCurate) {
        return NextResponse.json(
          { ok: false, error: 'You do not have permission to approve this Rune.' },
          { status: 403 }
        );
      }
    }

    if (rune.scope !== 'series' || !rune.series_id) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Only quarantined Runes attached to a Series sandbox can be manually activated.',
        },
        { status: 400 }
      );
    }

    if (!canManualOverrideQuarantinedRune(rune)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Manual sandbox override is only allowed for quarantined Runes that passed Gate 1 security and Gate 3 golden evaluation with a citation-only notice.',
        },
        { status: 400 }
      );
    }

    // Re-run Gates 1–3 on the stored Rune (ignoring only missing-provenance errors)
    const recheck = evaluateCandidateOdinRune({
      proposal: runeToProposal(rune),
      seriesId: rune.series_id,
    });
    const nonProvenanceGate2Errors = recheck.gate2Errors.filter(
      (err) => !/provenance required|at least one valid public https source/i.test(err)
    );
    if (
      !recheck.gate1Passed ||
      nonProvenanceGate2Errors.length > 0 ||
      !recheck.gate3Report.passed
    ) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Rune failed safety, medium/delivery hygiene, or golden evaluation re-check and cannot be manually activated.',
        },
        { status: 400 }
      );
    }

    const overrideSha = computeOdinRuneSha256({
      slug: rune.slug,
      title: rune.title,
      runeType: rune.rune_type,
      targetEngine: rune.target_engine,
      mediumTags: rune.medium_tags,
      aspectRatios: rune.aspect_ratios,
      rulePayload: rune.rule_payload,
      citations: rune.source_citations,
      evidenceTakeId: rune.evidence_take_id,
      scope: 'series',
      status: 'active',
      manualOverride: true,
    });

    const { data: updatedRow, error: updateErr } = await admin
      .from('odin_knowledge_directory')
      .update({
        scope: 'series',
        status: 'active',
        quarantine_reason: null,
        sha256_hash: overrideSha,
        updated_at: now,
      })
      .eq('id', rune.id)
      .select('*')
      .single();

    if (updateErr) {
      return NextResponse.json(
        { ok: false, error: 'Unable to activate quarantined Rune in Series sandbox.' },
        { status: 400 }
      );
    }

    const updatedRune = normalizeRuneRow(updatedRow);
    await appendAuditLog({
      admin,
      runeId: rune.id,
      actorUserId: authPrecheck.user.id,
      eventType: 'auto_activate_series',
      previousState: {
        status: rune.status,
        scope: rune.scope,
        quarantine_reason: rune.quarantine_reason,
        sha256_hash: rune.sha256_hash,
      },
      nextState: {
        id: updatedRune?.id ?? rune.id,
        scope: 'series',
        status: 'active',
        slug: updatedRune?.slug ?? rune.slug,
        title: updatedRune?.title ?? rune.title,
        version: updatedRune?.version ?? rune.version,
        quarantine_reason: null,
        sha256_hash: overrideSha,
        manualOverride: true,
        overrideAction: 'approve_quarantined_to_series',
      },
    });

    return NextResponse.json({
      ok: true,
      rune: updatedRune,
      schema0016Applied: true,
    });
  }

  return NextResponse.json(
    {
      ok: false,
      error:
        'Unsupported action. Use promote_to_maker, revert_quarantine, approve_quarantined_to_series, or promote_to_global.',
    },
    { status: 400 }
  );
}
