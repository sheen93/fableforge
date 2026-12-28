import { NextRequest, NextResponse } from 'next/server';
import type {
  OdinCortexRecallResponse,
  OdinShotDnaEntry,
} from '@/lib/forge/odin-cortex-adapters';
import {
  areEquivalentOdinVideoEngines,
  isSafeOdinCitationHttpsUrl,
} from '@/lib/forge/odin-directory-guardrails';
import { rankShotDnaLocally } from '@/lib/forge/odin-foundry-cartridge';
import {
  BUILTIN_ODIN_MOTION_BLUEPRINTS,
  type OdinMotionBlueprint,
  type OdinMotionBlueprintCategory,
} from '@/lib/forge/odin-motion-blueprints';
import {
  clampNumber,
  isRecord,
  requireAuthenticatedRequest,
  trimText,
  VALID_TEMPO_PACING,
} from '@/lib/forge/ownership';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type { ForgeTempoPacing } from '@/lib/types/phase5-episodic-forge.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_BLUEPRINT_CATEGORIES = new Set<OdinMotionBlueprintCategory>([
  'cinema_dop',
  'anime_sakuga',
  'action_choreography',
  'commercial_product',
]);

const VALID_SOURCE_KINDS = new Set<OdinShotDnaEntry['sourceKind']>([
  'video_ingest',
  'doc_ingest',
  'chat_cartridge',
  'curated_seed',
]);

function normalizeBlueprintRow(raw: unknown): OdinMotionBlueprint | null {
  if (!isRecord(raw)) return null;
  const slug = trimText(raw.slug, 80);
  const title = trimText(raw.title, 120);
  if (!slug || !title) return null;

  const categoryRaw = trimText(raw.category, 40) as OdinMotionBlueprintCategory;
  const overrides = isRecord(raw.engine_overrides_json) ? raw.engine_overrides_json : {};
  const tempoFromOverrides = trimText(overrides.recommendedTempo, 32) as ForgeTempoPacing;

  return {
    id: typeof raw.id === 'string' ? raw.id : undefined,
    slug,
    title,
    category: VALID_BLUEPRINT_CATEGORIES.has(categoryRaw) ? categoryRaw : 'cinema_dop',
    mediumTags: Array.isArray(raw.medium_tags)
      ? raw.medium_tags.filter((m): m is string => typeof m === 'string')
      : ['all'],
    recommendedEngines: Array.isArray(raw.recommended_engines)
      ? raw.recommended_engines.filter((e): e is string => typeof e === 'string')
      : ['veo', 'kling'],
    previewClipUrl:
      typeof raw.preview_clip_url === 'string' &&
      isSafeOdinCitationHttpsUrl(raw.preview_clip_url)
        ? raw.preview_clip_url
        : null,
    startPoseDirective: trimText(raw.start_pose_directive, 400),
    endPoseDirective: trimText(raw.end_pose_directive, 400),
    trajectoryDirective: trimText(raw.trajectory_directive, 400),
    secondaryPhysicsRule: trimText(raw.secondary_physics_rule, 400),
    defaultDurationSeconds: clampNumber(raw.default_duration_seconds, 2.5, 12, 4.5, 1),
    recommendedTempo: VALID_TEMPO_PACING.has(tempoFromOverrides)
      ? tempoFromOverrides
      : 'balanced',
    engineOverridesJson: overrides,
    isActive: raw.is_active !== false,
    isBuiltin: false,
    sha256Hash: trimText(raw.sha256_hash, 128),
  };
}

function normalizeShotDnaRow(raw: unknown): OdinShotDnaEntry | null {
  if (!isRecord(raw)) return null;
  const slug = trimText(raw.slug, 80);
  const title = trimText(raw.title, 120);
  if (!slug || !title) return null;

  const sourceKindRaw = trimText(raw.source_kind, 32) as OdinShotDnaEntry['sourceKind'];
  const tempoRaw = trimText(raw.tempo_pacing, 32) as ForgeTempoPacing;
  const scoreVal =
    typeof raw.score === 'number' && Number.isFinite(raw.score)
      ? Math.round(raw.score * 1000) / 1000
      : undefined;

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
    lightingGradeRule:
      typeof raw.lighting_grade_rule === 'string' ? raw.lighting_grade_rule : null,
    audioLayeringRule:
      typeof raw.audio_layering_rule === 'string' ? raw.audio_layering_rule : null,
    antiFailureGuardrails: Array.isArray(raw.anti_failure_guardrails)
      ? raw.anti_failure_guardrails.filter((g): g is string => typeof g === 'string')
      : [],
    enginePayloadTemplates: isRecord(raw.engine_payload_templates)
      ? raw.engine_payload_templates
      : {},
    motionBlueprintSlug:
      typeof raw.motion_blueprint_slug === 'string' ? raw.motion_blueprint_slug : null,
    winCount: clampNumber(raw.win_count, 0, 1_000_000, 0),
    sampleCount: clampNumber(raw.sample_count, 0, 1_000_000, 0),
    status: 'active',
    sha256Hash: trimText(raw.sha256_hash, 128),
    ...(scoreVal !== undefined ? { score: scoreVal } : {}),
  };
}

function getBlueprintMediumRank(
  blueprint: OdinMotionBlueprint,
  mediumTag: string
): number {
  if (!mediumTag || mediumTag === 'all') return 0;
  const normalized = blueprint.mediumTags.map((m) => m.trim().toLowerCase());
  if (normalized.includes(mediumTag)) return 0;
  if (normalized.includes('all')) return 1;
  return 2;
}

function getBlueprintEngineRank(
  blueprint: OdinMotionBlueprint,
  targetEngine: string
): number {
  if (!targetEngine || targetEngine === 'all') return 0;
  const normalized = blueprint.recommendedEngines.map((e) => e.trim().toLowerCase());
  if (
    normalized.some(
      (eng) => eng !== 'all' && areEquivalentOdinVideoEngines(eng, targetEngine)
    )
  ) {
    return 0;
  }
  if (normalized.includes('all')) return 1;
  return 2;
}

export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedRequest();
  if (!auth.ok) return auth.response;

  const params = request.nextUrl.searchParams;
  const mediumTag = trimText(params.get('mediumTag'), 40).toLowerCase() || 'all';
  const targetEngine = trimText(params.get('targetEngine'), 40).toLowerCase();
  const shotType = trimText(params.get('shotType'), 32).toLowerCase();
  const cameraMotion = trimText(params.get('cameraMotion'), 32).toLowerCase();
  const queryText = trimText(params.get('q'), 300);

  let schema0017Applied = true;
  const blueprintBySlug = new Map<string, OdinMotionBlueprint>(
    BUILTIN_ODIN_MOTION_BLUEPRINTS.map((bp) => [bp.slug.toLowerCase(), bp])
  );

  const { data: bpData, error: bpErr } = await auth.supabase
    .from('odin_motion_blueprints')
    .select('*')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(250);

  if (bpErr) {
    if (isMissingSchemaError(bpErr)) {
      schema0017Applied = false;
    } else {
      console.warn('[api/forge/odin/cortex] blueprint lookup warning:', bpErr.message);
    }
  } else if (Array.isArray(bpData)) {
    for (const row of bpData) {
      const normalized = normalizeBlueprintRow(row);
      if (normalized) {
        blueprintBySlug.set(normalized.slug.toLowerCase(), normalized);
      }
    }
  }

  let matchedShotDna: OdinShotDnaEntry[] = [];

  if (schema0017Applied) {
    const rpcRes = await auth.supabase.rpc('match_odin_shot_dna', {
      query_embedding: null,
      query_text: queryText,
      filter_medium: mediumTag === 'all' ? null : mediumTag,
      match_limit: 8,
    });

    if (rpcRes.error) {
      if (isMissingSchemaError(rpcRes.error)) {
        schema0017Applied = false;
      } else {
        console.warn('[api/forge/odin/cortex] match_odin_shot_dna fallback:', rpcRes.error.message);
      }
    } else if (Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
      const normalizedRpcRows = rpcRes.data
        .map((row) => normalizeShotDnaRow(row))
        .filter((entry): entry is OdinShotDnaEntry => entry !== null);

      matchedShotDna =
        queryText || shotType || cameraMotion
          ? rankShotDnaLocally({
              queryText,
              mediumTag,
              shotType,
              cameraMotion,
              candidates: normalizedRpcRows,
              limit: 8,
            })
          : normalizedRpcRows;
    }

    if (schema0017Applied && matchedShotDna.length === 0) {
      const { data: dnaRows, error: dnaErr } = await auth.supabase
        .from('odin_shot_dna_memory')
        .select('*')
        .eq('status', 'active')
        .order('win_count', { ascending: false })
        .limit(160);

      if (dnaErr) {
        if (isMissingSchemaError(dnaErr)) {
          schema0017Applied = false;
        } else {
          console.warn('[api/forge/odin/cortex] Shot DNA table fallback warning:', dnaErr.message);
        }
      } else if (Array.isArray(dnaRows) && dnaRows.length > 0) {
        const candidates = dnaRows
          .map((row) => normalizeShotDnaRow(row))
          .filter((entry): entry is OdinShotDnaEntry => entry !== null);
        matchedShotDna = queryText || shotType || cameraMotion || mediumTag !== 'all'
          ? rankShotDnaLocally({
              queryText,
              mediumTag,
              shotType,
              cameraMotion,
              candidates,
              limit: 8,
            })
          : candidates.slice(0, 8);
      }
    }
  }

  const hasMediumFilter = mediumTag !== 'all';
  const hasEngineFilter = Boolean(targetEngine && targetEngine !== 'all');
  const allBlueprints = Array.from(blueprintBySlug.values());
  const motionBlueprints =
    hasMediumFilter || hasEngineFilter
      ? allBlueprints
          .map((bp, index) => ({
            bp,
            index,
            mediumRank: getBlueprintMediumRank(bp, mediumTag),
            engineRank: getBlueprintEngineRank(bp, targetEngine),
          }))
          .sort((a, b) => {
            if (a.mediumRank !== b.mediumRank) return a.mediumRank - b.mediumRank;
            if (a.engineRank !== b.engineRank) return a.engineRank - b.engineRank;
            return a.bp.title.localeCompare(b.bp.title) || a.index - b.index;
          })
          .map((item) => item.bp)
      : allBlueprints;

  const responseBody: OdinCortexRecallResponse = {
    ok: true,
    motionBlueprints,
    matchedShotDna,
    schema0017Applied,
  };

  return NextResponse.json(responseBody);
}
