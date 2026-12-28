import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OdinFoundryDeskPanel } from '@/components/ops/OdinFoundryDeskPanel';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import type { OdinShotDnaEntry } from '@/lib/forge/odin-cortex-adapters';
import type {
  OdinMotionBlueprint,
  OdinMotionBlueprintCategory,
} from '@/lib/forge/odin-motion-blueprints';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type { ForgeTempoPacing } from '@/lib/types/phase5-episodic-forge.types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Odin Foundry',
  robots: { index: false, follow: false },
};

const VALID_TEMPO = new Set<ForgeTempoPacing>([
  'snappy_sakuga',
  'balanced',
  'measured_cinema',
  'slow_burn',
]);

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

const VALID_DNA_STATUS = new Set<OdinShotDnaEntry['status']>([
  'active',
  'quarantined',
  'archived',
]);

interface ShotDnaDbRow {
  id: string;
  slug: string;
  title: string;
  source_kind: string;
  source_label: string | null;
  source_url: string | null;
  medium_tag: string;
  aspect_ratio: string | null;
  shot_type: string | null;
  camera_motion: string | null;
  tempo_pacing: string | null;
  dna_summary: string;
  camera_blocking_rule: string;
  lighting_grade_rule: string | null;
  audio_layering_rule: string | null;
  anti_failure_guardrails: string[] | null;
  engine_payload_templates: Record<string, unknown> | null;
  motion_blueprint_slug: string | null;
  win_count: number | string | null;
  sample_count: number | string | null;
  status: string;
  sha256_hash: string;
}

interface MotionBlueprintDbRow {
  id: string;
  slug: string;
  title: string;
  category: string;
  medium_tags: string[] | null;
  recommended_engines: string[] | null;
  preview_clip_url: string | null;
  start_pose_directive: string;
  end_pose_directive: string;
  trajectory_directive: string;
  secondary_physics_rule: string;
  default_duration_seconds: number | string | null;
  engine_overrides_json: Record<string, unknown> | null;
  is_active: boolean | null;
  sha256_hash: string;
}

function toSafeInt(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
}

function toSafeDuration(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 10) / 10 : 4.5;
}

function mapShotDnaRow(row: ShotDnaDbRow): OdinShotDnaEntry {
  const sourceKind = VALID_SOURCE_KINDS.has(
    row.source_kind as OdinShotDnaEntry['sourceKind']
  )
    ? (row.source_kind as OdinShotDnaEntry['sourceKind'])
    : 'curated_seed';
  const tempo = VALID_TEMPO.has(row.tempo_pacing as ForgeTempoPacing)
    ? (row.tempo_pacing as ForgeTempoPacing)
    : 'balanced';
  const status = VALID_DNA_STATUS.has(row.status as OdinShotDnaEntry['status'])
    ? (row.status as OdinShotDnaEntry['status'])
    : 'active';

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    sourceKind,
    sourceLabel: row.source_label ?? null,
    sourceUrl: row.source_url ?? null,
    mediumTag: row.medium_tag || 'all',
    aspectRatio: row.aspect_ratio || 'all',
    shotType: row.shot_type || 'medium',
    cameraMotion: row.camera_motion || 'static',
    tempoPacing: tempo,
    dnaSummary: row.dna_summary,
    cameraBlockingRule: row.camera_blocking_rule,
    lightingGradeRule: row.lighting_grade_rule ?? null,
    audioLayeringRule: row.audio_layering_rule ?? null,
    antiFailureGuardrails: Array.isArray(row.anti_failure_guardrails)
      ? row.anti_failure_guardrails.filter((g): g is string => typeof g === 'string')
      : [],
    enginePayloadTemplates:
      typeof row.engine_payload_templates === 'object' &&
      row.engine_payload_templates !== null &&
      !Array.isArray(row.engine_payload_templates)
        ? row.engine_payload_templates
        : {},
    motionBlueprintSlug: row.motion_blueprint_slug ?? null,
    winCount: toSafeInt(row.win_count),
    sampleCount: toSafeInt(row.sample_count),
    status,
    sha256Hash: row.sha256_hash,
  };
}

function mapBlueprintRow(row: MotionBlueprintDbRow): OdinMotionBlueprint {
  const category = VALID_BLUEPRINT_CATEGORIES.has(
    row.category as OdinMotionBlueprintCategory
  )
    ? (row.category as OdinMotionBlueprintCategory)
    : 'cinema_dop';
  const overrides =
    typeof row.engine_overrides_json === 'object' &&
    row.engine_overrides_json !== null &&
    !Array.isArray(row.engine_overrides_json)
      ? row.engine_overrides_json
      : {};
  const rawTempo = overrides.recommendedTempo;
  const recommendedTempo =
    typeof rawTempo === 'string' && VALID_TEMPO.has(rawTempo as ForgeTempoPacing)
      ? (rawTempo as ForgeTempoPacing)
      : 'balanced';

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category,
    mediumTags: Array.isArray(row.medium_tags)
      ? row.medium_tags.filter((m): m is string => typeof m === 'string')
      : ['all'],
    recommendedEngines: Array.isArray(row.recommended_engines)
      ? row.recommended_engines.filter((e): e is string => typeof e === 'string')
      : ['veo', 'kling'],
    previewClipUrl: row.preview_clip_url ?? null,
    startPoseDirective: row.start_pose_directive,
    endPoseDirective: row.end_pose_directive,
    trajectoryDirective: row.trajectory_directive,
    secondaryPhysicsRule: row.secondary_physics_rule,
    defaultDurationSeconds: toSafeDuration(row.default_duration_seconds),
    recommendedTempo,
    engineOverridesJson: overrides,
    isActive: row.is_active !== false,
    isBuiltin: false,
    sha256Hash: row.sha256_hash,
  };
}

export default async function OdinFoundryPage() {
  const session = await getStaffSession();
  if (!session.isAuthenticated) {
    redirect('/login?next=/curator/odin-foundry');
  }
  if (
    !(
      session.isSuperCurator ||
      hasCapability(session, 'system:gpu_finops') ||
      hasCapability(session, 'system:migrations')
    )
  ) {
    redirect('/curator');
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return (
      <div className="space-y-4 rounded-2xl border border-[#C84B31]/30 bg-[#FFFFFF] p-6">
        <h1 className="font-serif text-xl font-medium text-[#191817]">
          Odin Foundry temporarily unavailable
        </h1>
        <p className="text-sm text-[#6E6A63]">
          Operations storage is temporarily unreachable. Please retry shortly.
        </p>
        <RetryRouteButton label="Retry" />
      </div>
    );
  }

  const [shotDnaRes, blueprintsRes, prefCountRes] = await Promise.all([
    adminClient
      .from('odin_shot_dna_memory')
      .select(
        'id, slug, title, source_kind, source_label, source_url, medium_tag, aspect_ratio, shot_type, camera_motion, tempo_pacing, dna_summary, camera_blocking_rule, lighting_grade_rule, audio_layering_rule, anti_failure_guardrails, engine_payload_templates, motion_blueprint_slug, win_count, sample_count, status, sha256_hash'
      )
      .order('updated_at', { ascending: false })
      .limit(100),
    adminClient
      .from('odin_motion_blueprints')
      .select(
        'id, slug, title, category, medium_tags, recommended_engines, preview_clip_url, start_pose_directive, end_pose_directive, trajectory_directive, secondary_physics_rule, default_duration_seconds, engine_overrides_json, is_active, sha256_hash'
      )
      .order('updated_at', { ascending: false })
      .limit(50),
    adminClient
      .from('odin_take_preference_pairs')
      .select('id', { head: true, count: 'exact' }),
  ]);

  const missingSchema = Boolean(
    (shotDnaRes.error && isMissingSchemaError(shotDnaRes.error)) ||
      (blueprintsRes.error && isMissingSchemaError(blueprintsRes.error)) ||
      (prefCountRes.error && isMissingSchemaError(prefCountRes.error))
  );

  let initialShotDna: OdinShotDnaEntry[] = [];
  let initialCustomBlueprints: OdinMotionBlueprint[] = [];
  let preferencePairsCount = 0;

  if (!missingSchema) {
    if (shotDnaRes.error) {
      console.warn(
        '[OdinFoundryPage] odin_shot_dna_memory query warning:',
        shotDnaRes.error.message
      );
    } else if (Array.isArray(shotDnaRes.data)) {
      initialShotDna = (shotDnaRes.data as ShotDnaDbRow[]).map(mapShotDnaRow);
    }

    if (blueprintsRes.error) {
      console.warn(
        '[OdinFoundryPage] odin_motion_blueprints query warning:',
        blueprintsRes.error.message
      );
    } else if (Array.isArray(blueprintsRes.data)) {
      initialCustomBlueprints = (
        blueprintsRes.data as MotionBlueprintDbRow[]
      ).map(mapBlueprintRow);
    }

    if (prefCountRes.error) {
      console.warn(
        '[OdinFoundryPage] odin_take_preference_pairs count warning:',
        prefCountRes.error.message
      );
    } else if (typeof prefCountRes.count === 'number') {
      preferencePairsCount = Math.max(0, prefCountRes.count);
    }
  }

  return (
    <OdinFoundryDeskPanel
      schema0017Applied={!missingSchema}
      initialShotDna={initialShotDna}
      initialCustomBlueprints={initialCustomBlueprints}
      preferencePairsCount={preferencePairsCount}
    />
  );
}
