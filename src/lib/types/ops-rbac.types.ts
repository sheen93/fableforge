import type { OdinKnowledgeRune } from '@/lib/forge/odin-directory-guardrails';
export { MIGRATION_0021_SQL } from '@/lib/forge/odin-sequence-compiler';
import type { R2VaultOpsHealthSnapshot } from '@/lib/forge/r2-vault-contract';
import type { ReactNode } from 'react';
import type {
  AdminDashboardSnapshot,
  AdminSeriesRow,
} from '@/lib/types/phase1-admin-claim.types';
import type {
  CuratorManagedProfileRow,
  CuratorProfilesSnapshot,
  CuratorTelemetryToolRow,
} from '@/lib/types/phase3-class-curator.types';
import type {
  LoreEntryKind,
  HookedDigestRunReport,
} from '@/lib/types/phase10-community-pilots-hooks.types';
import type { StudioProjectBrief } from '@/lib/types/phase9-studio-bridge.types';
import type { CuratorSparkFinOpsSnapshot } from '@/lib/types/spark-credits.types';

export type StaffRole =
  | 'super_curator'
  | 'guild_curator'
  | 'althing_producer'
  | 'trust_moderator'
  | 'infra_finops'
  | 'support_agent';

export type OpsDeskSlug = 'guild' | 'althing' | 'safety' | 'system' | 'team';

export type StaffCapability =
  | 'guild:read'
  | 'guild:concierge_create'
  | 'guild:claim_tokens_read'
  | 'guild:claim_tokens_write'
  | 'guild:feature_series'
  | 'guild:verify_usco'
  | 'guild:promote_maker'
  | 'guild:bounties'
  | 'althing:read'
  | 'althing:triage_briefs'
  | 'althing:toggle_eligibility'
  | 'althing:manage_oathrings'
  | 'safety:read'
  | 'safety:toggle_publish'
  | 'safety:moderate_community'
  | 'safety:quarantine_media'
  | 'system:read'
  | 'system:affiliate_telemetry'
  | 'system:digest_preview'
  | 'system:migrations'
  | 'system:gpu_finops'
  | 'staff:read'
  | 'staff:manage'
  | 'audit:read';

export interface StaffSessionContext {
  isConfigured: boolean;
  isAuthenticated: boolean;
  userId: string | null;
  email: string | null;
  roles: StaffRole[];
  capabilities: StaffCapability[];
  accessibleDesks: OpsDeskSlug[];
  hasOpsAccess: boolean;
  isSuperCurator: boolean;
  isBreakGlassFounder: boolean;
  canViewSchemaNotices: boolean;
  schema0011Applied: boolean;
}

export interface StaffRoleAssignmentRecord {
  id: string;
  user_id: string | null;
  email_normalized: string;
  role: StaffRole;
  is_active: boolean;
  expires_at: string | null;
  note: string | null;
  granted_by: string | null;
  created_at: string;
  updated_at: string;
  isBreakGlass?: boolean;
  isExpired?: boolean;
}

export interface StaffAuditLogRecord {
  id: string;
  actor_user_id: string | null;
  actor_email: string;
  actor_roles: string[];
  capability_used: string;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface SafetyLoreModerationRow {
  id: string;
  series_id: string;
  series_slug: string;
  series_title: string;
  episode_number: number | null;
  author_display_name: string;
  author_handle: string | null;
  author_class: string;
  entry_kind: LoreEntryKind;
  headline: string;
  body: string;
  director_reply: string | null;
  is_canonized: boolean;
  helpful_count: number;
  created_at: string;
}

export interface SystemTelemetrySeriesRow {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  clicks: number;
}

export interface MigrationHealthMap {
  schema0003Applied: boolean;
  schema0004Applied: boolean;
  schema0005Applied: boolean;
  schema0006Applied: boolean;
  schema0007Applied: boolean;
  schema0008Applied: boolean;
  schema0009Applied: boolean;
  schema0010Applied: boolean;
  schema0011Applied: boolean;
  schema0012Applied: boolean;
  schema0013Applied: boolean;
  schema0014Applied: boolean;
  schema0015Applied?: boolean;
  schema0016Applied?: boolean;
  schema0017Applied?: boolean;
  schema0018Applied?: boolean;
  schema0019Applied?: boolean;
  schema0020Applied?: boolean;
  schema0021Applied?: boolean;
  schema0022Applied?: boolean;
  schema0023Applied?: boolean;
}

export interface OpsTriageMetrics {
  guild?: {
    totalCreators: number;
    unclaimedCreators: number;
    featuredSeries: number;
    openBounties: number;
  };
  althing?: {
    pendingBriefs: number;
    activeBriefs: number;
    eligibleDirectors: number;
    schema0009Applied: boolean;
  };
  safety?: {
    publishedSeries: number;
    unpublishedSeries: number;
    recentLorePosts: number;
    schema0010Applied: boolean;
  };
  system?: {
    totalAffiliateClicks: number;
    pendingMigrationsCount: number;
    schema0011Applied: boolean;
  };
  team?: {
    activeRoleAssignments: number;
    recentAuditEvents: number;
    schema0011Applied: boolean;
  };
}

export interface OpsShellNavProps {
  session: StaffSessionContext;
  children: ReactNode;
}

export interface OpsTriageLandingProps {
  session: StaffSessionContext;
  metrics: OpsTriageMetrics;
}

export interface GuildDeskPanelProps {
  session: StaffSessionContext;
  dashboardSnapshot: AdminDashboardSnapshot;
  profilesSnapshot: CuratorProfilesSnapshot;
  openBountiesCount: number;
  schema0003Applied: boolean;
}

export interface AlthingDeskPanelProps {
  session: StaffSessionContext;
  initialBriefs: StudioProjectBrief[];
  rosterCandidates: CuratorManagedProfileRow[];
  schema0009Applied: boolean;
}

export interface SafetyDeskPanelProps {
  session: StaffSessionContext;
  initialSeries: AdminSeriesRow[];
  initialLorePosts: SafetyLoreModerationRow[];
  schema0010Applied: boolean;
}

export interface SystemFinOpsDeskPanelProps {
  session: StaffSessionContext;
  telemetryTools: CuratorTelemetryToolRow[];
  telemetrySeries: SystemTelemetrySeriesRow[];
  totalClicks: number;
  migrationHealth: MigrationHealthMap;
  initialDigestReport?: HookedDigestRunReport | null;
  initialSparkFinOps?: CuratorSparkFinOpsSnapshot | null;
  initialOdinRunes?: OdinKnowledgeRune[];
  r2VaultHealth?: R2VaultOpsHealthSnapshot;
  phase26RailReadiness?: {
    runwareHub: boolean;
    vertexVeoLite: boolean;
    freeLlmRail: boolean;
    modalGpuPod: boolean;
    r2ShotVault: boolean;
  };
}

export interface TeamRbacDeskPanelProps {
  session: StaffSessionContext;
  initialAssignments: StaffRoleAssignmentRecord[];
  initialAuditLogs: StaffAuditLogRecord[];
  initialNextCursor: string | null;
  schema0011Applied: boolean;
}

export const MIGRATION_0011_SQL = `-- 0011_staff_rbac_and_audit.sql
-- Additive, idempotent migration for Phase 11.9:
-- Plug-and-Play Staff RBAC Role Assignments & Immutable Append-Only Staff Audit Ledger.
-- Safe: preserves migrations 0001 through 0010 untouched.

CREATE TABLE IF NOT EXISTS public.staff_role_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  email_normalized TEXT NOT NULL CHECK (
    email_normalized = LOWER(TRIM(email_normalized))
    AND POSITION('@' IN email_normalized) > 1
  ),
  role TEXT NOT NULL CHECK (
    role IN (
      'super_curator',
      'guild_curator',
      'althing_producer',
      'trust_moderator',
      'infra_finops',
      'support_agent'
    )
  ),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  note TEXT,
  granted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (email_normalized, role)
);

CREATE INDEX IF NOT EXISTS idx_staff_roles_active_uid
  ON public.staff_role_assignments (user_id)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_staff_roles_active_email
  ON public.staff_role_assignments (email_normalized)
  WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS public.staff_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  actor_roles TEXT[] NOT NULL DEFAULT '{}',
  capability_used TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_audit_created_desc
  ON public.staff_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_staff_audit_target
  ON public.staff_audit_logs (target_type, target_id, created_at DESC);

ALTER TABLE public.staff_role_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_roles_self_read_active" ON public.staff_role_assignments;
CREATE POLICY "staff_roles_self_read_active"
  ON public.staff_role_assignments
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id AND is_active = TRUE);

ALTER TABLE public.staff_audit_logs ENABLE ROW LEVEL SECURITY;
-- Zero anon/authenticated client policies on staff_audit_logs (service_role only).`;

export const MIGRATION_0012_SQL = `-- 0012_bifrost_multi_engine_mesh.sql
-- Additive, idempotent migration for Phase 12.0:
--   Bifrost 2.0 Multi-Engine Video Mesh, Live Connection Health & Provider Config.
--   Expands public.maker_provider_connections.provider CHECK constraint and adds
--   provider_config, last_health_status, and last_latency_ms columns.
-- Safe & idempotent: preserves migrations 0001 through 0011 and existing owner RLS untouched.

-- 1. EXPAND PROVIDER CHECK CONSTRAINT
DO $$
DECLARE
  c_rec RECORD;
BEGIN
  FOR c_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.maker_provider_connections'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%provider%'
      AND pg_get_constraintdef(oid) NOT ILIKE '%provider_config%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.maker_provider_connections DROP CONSTRAINT IF EXISTS %I',
      c_rec.conname
    );
  END LOOP;
END
$$;

ALTER TABLE public.maker_provider_connections
  ADD CONSTRAINT maker_provider_connections_provider_check CHECK (
    provider IN (
      'gemini_veo',
      'fal_ai',
      'seedance',
      'kling',
      'luma',
      'higgsfield',
      'runway',
      'hailuo',
      'replicate',
      'openrouter',
      'openai'
    )
  );

-- 2. ADD IDEMPOTENT CONFIG & HEALTH TELEMETRY COLUMNS (ZERO PLAINTEXT SECRETS)
ALTER TABLE public.maker_provider_connections
  ADD COLUMN IF NOT EXISTS provider_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.maker_provider_connections
  ADD COLUMN IF NOT EXISTS last_health_status TEXT;

ALTER TABLE public.maker_provider_connections
  ADD COLUMN IF NOT EXISTS last_latency_ms INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.maker_provider_connections'::regclass
      AND conname = 'maker_provider_connections_last_health_status_check'
  ) THEN
    ALTER TABLE public.maker_provider_connections
      ADD CONSTRAINT maker_provider_connections_last_health_status_check CHECK (
        last_health_status IS NULL OR last_health_status IN (
          'verified',
          'invalid_key',
          'quota_exceeded',
          'unreachable'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.maker_provider_connections'::regclass
      AND conname = 'maker_provider_connections_last_latency_ms_check'
  ) THEN
    ALTER TABLE public.maker_provider_connections
      ADD CONSTRAINT maker_provider_connections_last_latency_ms_check CHECK (
        last_latency_ms IS NULL OR last_latency_ms >= 0
      );
  END IF;
END
$$;

-- 3. RE-AFFIRM OWNER RLS (PRESERVES "maker_provider_connections_owner_all" auth.uid() = user_id)
ALTER TABLE public.maker_provider_connections ENABLE ROW LEVEL SECURITY;`;
