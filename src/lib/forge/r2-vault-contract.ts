/**
 * Pure isomorphic Phase 25 module:
 * Client-safe contracts, byte-identical `MIGRATION_0022_SQL`, size formatters,
 * and presigned R2 URL expiry guard.
 * ZERO `node:*` or server-only imports.
 */

export const R2_VAULT_MAX_VIDEO_BYTES = 157_286_400; // 150 MB
export const R2_VAULT_DEFAULT_GET_TTL_SECONDS = 14_400; // 4 hours
export const R2_VAULT_DEFAULT_PUT_TTL_SECONDS = 900; // 15 minutes
export const R2_VAULT_ASSEMBLE_GET_TTL_SECONDS = 1_800; // 30 minutes
export const R2_VAULT_ALLOWED_VIDEO_CONTENT_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
] as const;

export type R2VaultAllowedVideoContentType =
  (typeof R2_VAULT_ALLOWED_VIDEO_CONTENT_TYPES)[number];

export type R2TakeStorageStatus =
  | 'provider_ephemeral'
  | 'r2_syncing'
  | 'r2_synced'
  | 'r2_deleted';

export const VALID_R2_STORAGE_STATUSES = new Set<R2TakeStorageStatus>([
  'provider_ephemeral',
  'r2_syncing',
  'r2_synced',
  'r2_deleted',
]);

export interface R2VaultTakeHydrationEntry {
  r2PlaybackUrl: string | null;
  r2DownloadUrl: string | null;
  r2SizeBytes: number | null;
  storageStatus: R2TakeStorageStatus;
  isPinned: boolean;
}

export interface R2VaultSeriesSnapshot {
  ok: boolean;
  r2VaultConfigured: boolean;
  schema0022Applied: boolean;
  totalVaultedTakes: number;
  totalVaultedBytes: number;
  unvaultedCompletedTakes: number;
  takes: Record<string, R2VaultTakeHydrationEntry>;
}

export interface R2VaultOpsHealthSnapshot {
  configured: boolean;
  pendingOutboxCount: number;
  vaultedTakesCount: number;
  totalVaultedBytes: number;
}

export function normalizeR2StorageStatus(raw: unknown): R2TakeStorageStatus {
  if (typeof raw === 'string') {
    const trimmed = raw.trim() as R2TakeStorageStatus;
    if (VALID_R2_STORAGE_STATUSES.has(trimmed)) {
      return trimmed;
    }
  }
  return 'provider_ephemeral';
}

export const R2_VAULT_ALLOWED_ASSET_CONTENT_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'image/png',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
] as const;

export function isAllowedR2VideoContentType(
  raw: string
): raw is R2VaultAllowedVideoContentType {
  const clean = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  return (R2_VAULT_ALLOWED_VIDEO_CONTENT_TYPES as readonly string[]).includes(clean);
}

export function isAllowedR2VaultAssetContentType(raw: string): boolean {
  const clean = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  return (R2_VAULT_ALLOWED_ASSET_CONTENT_TYPES as readonly string[]).includes(clean);
}

export function formatR2VaultMegabytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '0.0 MB';
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 100) return `${mb.toFixed(0)} MB`;
  if (mb >= 10) return `${mb.toFixed(1)} MB`;
  return `${Math.max(0.1, mb).toFixed(1)} MB`;
}

function parseAmzDateUtcMs(rawDate: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(rawDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = Date.UTC(year, month, day, hour, minute, second);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Validates that a candidate R2 presigned playback URL is HTTPS and not expired
 * (or within `skewMs` of expiration) when SigV4 query parameters are present.
 */
export function isUnexpiredR2PresignedUrl(
  rawUrl: string | null | undefined,
  skewMs = 30_000,
  nowMs = Date.now()
): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 4096 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (err) {
    void err;
    return false;
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return false;
  }

  const amzDate = parsed.searchParams.get('X-Amz-Date');
  const amzExpires = parsed.searchParams.get('X-Amz-Expires');
  if (amzDate && amzExpires) {
    const signedAtMs = parseAmzDateUtcMs(amzDate);
    const expiresSeconds = Number(amzExpires);
    if (
      signedAtMs === null ||
      !Number.isFinite(expiresSeconds) ||
      expiresSeconds <= 0
    ) {
      return false;
    }
    const expiresAtMs = signedAtMs + expiresSeconds * 1000;
    if (expiresAtMs - skewMs <= nowMs) {
      return false;
    }
  }

  return true;
}

export const MIGRATION_0022_SQL = `-- 0022_r2_shot_vault_and_orphan_outbox.sql
-- Additive, idempotent migration for Phase 25:
--   Sovereign Cloudflare R2 Shot Vault columns on forge_shot_takes,
--   episode-level auto_prune_takes preference on forge_episode_plans,
--   and trigger-backed forge_r2_delete_outbox for zero-orphan cascade cleanup.
-- Safe & idempotent: preserves migrations 0001 through 0021 untouched.

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS r2_object_key TEXT;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS r2_size_bytes BIGINT
  CHECK (r2_size_bytes IS NULL OR r2_size_bytes >= 0);

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS r2_sha256 TEXT;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS r2_synced_at TIMESTAMPTZ;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS storage_status TEXT NOT NULL DEFAULT 'provider_ephemeral'
  CHECK (storage_status IN ('provider_ephemeral', 'r2_syncing', 'r2_synced', 'r2_deleted'));

ALTER TABLE public.forge_episode_plans
  ADD COLUMN IF NOT EXISTS auto_prune_takes BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_forge_shot_takes_r2_key
  ON public.forge_shot_takes (series_id, shot_card_id)
  WHERE r2_object_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.forge_r2_delete_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  series_id UUID,
  object_key TEXT NOT NULL UNIQUE,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_forge_r2_delete_outbox_queued_at
  ON public.forge_r2_delete_outbox (queued_at ASC);

CREATE INDEX IF NOT EXISTS idx_forge_r2_delete_outbox_series
  ON public.forge_r2_delete_outbox (series_id, queued_at ASC);

ALTER TABLE public.forge_r2_delete_outbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_r2_delete_outbox_owner_select"
  ON public.forge_r2_delete_outbox;

CREATE POLICY "forge_r2_delete_outbox_owner_select"
  ON public.forge_r2_delete_outbox
  FOR SELECT
  USING (auth.uid() = owner_user_id);

CREATE OR REPLACE FUNCTION public.enqueue_retired_forge_take_r2_key()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_user_id UUID;
BEGIN
  IF OLD.r2_object_key IS NOT NULL
     AND length(btrim(OLD.r2_object_key)) > 0
     AND (TG_OP = 'DELETE' OR OLD.r2_object_key IS DISTINCT FROM NEW.r2_object_key)
  THEN
    SELECT c.auth_user_id
      INTO v_owner_user_id
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
     WHERE s.id = OLD.series_id
     LIMIT 1;

    INSERT INTO public.forge_r2_delete_outbox (owner_user_id, series_id, object_key)
    VALUES (v_owner_user_id, OLD.series_id, btrim(OLD.r2_object_key))
    ON CONFLICT (object_key) DO NOTHING;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_forge_shot_takes_r2_outbox
  ON public.forge_shot_takes;

CREATE TRIGGER trg_forge_shot_takes_r2_outbox
  AFTER DELETE OR UPDATE OF r2_object_key
  ON public.forge_shot_takes
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_retired_forge_take_r2_key();
`;
