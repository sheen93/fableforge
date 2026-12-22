-- 0011_staff_rbac_and_audit.sql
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
-- Zero anon/authenticated client policies on staff_audit_logs (service_role only).
