import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  isAllowedR2VideoContentType,
  MIGRATION_0022_SQL,
  normalizeR2StorageStatus,
  R2_VAULT_DEFAULT_GET_TTL_SECONDS,
  R2_VAULT_MAX_VIDEO_BYTES,
  type R2TakeStorageStatus,
} from '@/lib/forge/r2-vault-contract';
import { VALID_FORGE_TAKE_PASS_TYPES } from '@/lib/forge/nidavellir-contract';
import {
  buildCanonicalTakeR2Key,
  deleteR2VaultObjects,
  isR2VaultConfigured,
  isValidOwnedTakeR2Key,
  isValidOwnedVaultAssetR2Key,
  putR2VaultObject,
  signR2VaultGetUrl,
  type R2DeleteObjectsResult,
  type R2PutObjectParams,
  type R2PutObjectResult,
  type R2VaultConfig,
} from '@/lib/forge/r2-vault-sigv4';
import {
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import type {
  ForgeShotTake,
  ForgeTakePassType,
} from '@/lib/types/phase6-odin-bridge.types';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/r2-vault-service.ts is server-only and must never be imported into client components.'
  );
}

export { MIGRATION_0022_SQL };

export interface R2StorageAdapter {
  putObject: (params: R2PutObjectParams) => Promise<R2PutObjectResult>;
  deleteObjects: (objectKeys: ReadonlyArray<string>) => Promise<R2DeleteObjectsResult>;
  signGetUrl: (objectKey: string, expiresSeconds?: number) => string;
  isConfigured: () => boolean;
}

const DEFAULT_STORAGE_ADAPTER: R2StorageAdapter = {
  putObject: (params) => putR2VaultObject(params),
  deleteObjects: (keys) => deleteR2VaultObjects(keys),
  signGetUrl: (key, expiresSeconds) => signR2VaultGetUrl(key, expiresSeconds),
  isConfigured: () => isR2VaultConfigured(),
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeTakeR2Fields(raw: Record<string, unknown>): {
  r2_object_key: string | null;
  r2_size_bytes: number | null;
  r2_sha256: string | null;
  r2_synced_at: string | null;
  is_pinned: boolean;
  storage_status: R2TakeStorageStatus;
  pass_type: ForgeTakePassType;
  driving_video_r2_key: string | null;
  mask_r2_key: string | null;
  provider_meta: Record<string, unknown>;
} {
  const rawKey = typeof raw.r2_object_key === 'string' ? raw.r2_object_key.trim() : '';
  const rawSize =
    raw.r2_size_bytes !== null && raw.r2_size_bytes !== undefined
      ? Number(raw.r2_size_bytes)
      : NaN;
  const r2SizeBytes =
    Number.isFinite(rawSize) && rawSize >= 0 ? Math.floor(rawSize) : null;
  const r2Sha256 =
    typeof raw.r2_sha256 === 'string' && raw.r2_sha256.trim()
      ? raw.r2_sha256.trim().slice(0, 128)
      : null;
  const r2SyncedAt =
    typeof raw.r2_synced_at === 'string' && raw.r2_synced_at.trim()
      ? raw.r2_synced_at.trim().slice(0, 64)
      : null;
  const storageStatus = normalizeR2StorageStatus(raw.storage_status);
  const rawPassType =
    typeof raw.pass_type === 'string' ? raw.pass_type.trim() : '';
  const passType: ForgeTakePassType = VALID_FORGE_TAKE_PASS_TYPES.has(
    rawPassType as ForgeTakePassType
  )
    ? (rawPassType as ForgeTakePassType)
    : 'base_render';
  const drivingVideoR2Key =
    typeof raw.driving_video_r2_key === 'string' && raw.driving_video_r2_key.trim()
      ? raw.driving_video_r2_key.trim().slice(0, 300)
      : null;
  const maskR2Key =
    typeof raw.mask_r2_key === 'string' && raw.mask_r2_key.trim()
      ? raw.mask_r2_key.trim().slice(0, 300)
      : null;
  const providerMeta =
    typeof raw.provider_meta === 'object' &&
    raw.provider_meta !== null &&
    !Array.isArray(raw.provider_meta)
      ? (raw.provider_meta as Record<string, unknown>)
      : {};

  return {
    r2_object_key: rawKey || null,
    r2_size_bytes: r2SizeBytes,
    r2_sha256: r2Sha256,
    r2_synced_at: r2SyncedAt,
    is_pinned: Boolean(raw.is_pinned),
    storage_status: storageStatus,
    pass_type: passType,
    driving_video_r2_key: drivingVideoR2Key,
    mask_r2_key: maskR2Key,
    provider_meta: providerMeta,
  };
}

/**
 * Validates that raw bytes look like a real MP4/MOV (`ftyp`/`moov`/`mdat`) or WebM (`1A 45 DF A3`) container,
 * blocking HTML/JSON/SVG/XML error payloads from being vaulted into R2.
 */
export function hasValidVideoContainerMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return true;
  }
  // ISO BMFF (MP4 / QuickTime MOV): box type at bytes 4..7
  const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  return (
    boxType === 'ftyp' ||
    boxType === 'moov' ||
    boxType === 'mdat' ||
    boxType === 'free' ||
    boxType === 'wide' ||
    boxType === 'skip'
  );
}

/**
 * Signs 4-hour presigned R2 edge playback URLs in memory (`< 1ms` for 50 takes).
 * Leaves `provider_ephemeral` takes untouched so `/api/forge/render/media` remains the fallback.
 */
export function hydrateTakesWithR2PlaybackUrls<
  T extends Pick<
    ForgeShotTake,
    'id' | 'series_id' | 'take_number' | 'r2_object_key' | 'storage_status'
  > & {
    r2PlaybackUrl?: string | null;
    r2DownloadUrl?: string | null;
  },
>(
  takes: ReadonlyArray<T>,
  options?: {
    expiresSeconds?: number;
    includeDownloadUrl?: boolean;
    config?: R2VaultConfig | null;
  }
): T[] {
  const configured = isR2VaultConfigured(options?.config);
  if (!configured || takes.length === 0) {
    return takes.map((take) => ({
      ...take,
      r2PlaybackUrl: null,
      ...(options?.includeDownloadUrl ? { r2DownloadUrl: null } : {}),
    }));
  }

  const expiresSeconds = options?.expiresSeconds ?? R2_VAULT_DEFAULT_GET_TTL_SECONDS;
  const now = new Date();

  return takes.map((take) => {
    const key = take.r2_object_key?.trim() ?? '';
    const isSynced = take.storage_status === 'r2_synced';
    if (!key || !isSynced || !isValidOwnedTakeR2Key(key, take.series_id)) {
      return {
        ...take,
        r2PlaybackUrl: null,
        ...(options?.includeDownloadUrl ? { r2DownloadUrl: null } : {}),
      };
    }

    const r2PlaybackUrl = signR2VaultGetUrl(key, expiresSeconds, {
      now,
      config: options?.config,
    });
    if (!options?.includeDownloadUrl) {
      return {
        ...take,
        r2PlaybackUrl,
      };
    }

    const downloadFilename = `fableforge-take-${String(take.take_number).padStart(2, '0')}.mp4`;
    const r2DownloadUrl = signR2VaultGetUrl(key, expiresSeconds, {
      now,
      config: options?.config,
      responseContentDisposition: `attachment; filename="${downloadFilename}"`,
    });

    return {
      ...take,
      r2PlaybackUrl,
      r2DownloadUrl,
    };
  });
}

export interface SwapAndPruneRecord {
  id: string;
  shot_card_id: string | null;
  is_winning_take: boolean;
  is_pinned: boolean;
  r2_object_key: string | null;
}

export interface SwapAndPruneResult {
  ok: boolean;
  newTakeId: string;
  newObjectKey: string | null;
  prunedTakeIds: string[];
  deletedR2Keys: string[];
  error?: string;
}

/**
 * Pure state-machine executor for atomic Swap-and-Prune replacement:
 * 1) Uploads the NEW take binary to R2 FIRST. If upload throws/fails, existing takes stay intact.
 * 2) Commits the DB pointer swap (`commitNewTake`).
 * 3) Deletes sibling takes where `id !== newTakeId && !is_winning_take && !is_pinned` and removes their R2 keys.
 */
export async function executeSwapAndPruneReplacement(params: {
  seriesId: string;
  shotId: string;
  newTakeId: string;
  mp4Bytes: Uint8Array | Buffer;
  contentType?: string;
  autoPrune: boolean;
  uploadObject: (upload: {
    objectKey: string;
    body: Uint8Array | Buffer;
    contentType: string;
    sha256Hex: string;
    sizeBytes: number;
  }) => Promise<void>;
  commitNewTake: (committed: {
    objectKey: string;
    sha256Hex: string;
    sizeBytes: number;
  }) => Promise<void>;
  listShotTakes: () => Promise<SwapAndPruneRecord[]>;
  deleteDbTakes: (takeIds: string[]) => Promise<void>;
  deleteR2Keys: (objectKeys: string[]) => Promise<void>;
}): Promise<SwapAndPruneResult> {
  const bodyBuffer = Buffer.isBuffer(params.mp4Bytes)
    ? params.mp4Bytes
    : Buffer.from(
        params.mp4Bytes.buffer,
        params.mp4Bytes.byteOffset,
        params.mp4Bytes.byteLength
      );
  const sha256Hex = createHash('sha256').update(bodyBuffer).digest('hex');
  const hash8 = sha256Hex.slice(0, 8);
  const contentType = (params.contentType ?? 'video/mp4').trim().toLowerCase();
  const newObjectKey = buildCanonicalTakeR2Key({
    seriesId: params.seriesId,
    shotId: params.shotId,
    takeId: params.newTakeId,
    revisionToken: hash8,
  });

  // Step 1: Write new object FIRST before touching DB or old takes.
  try {
    await params.uploadObject({
      objectKey: newObjectKey,
      body: bodyBuffer,
      contentType,
      sha256Hex,
      sizeBytes: bodyBuffer.byteLength,
    });
  } catch (err) {
    return {
      ok: false,
      newTakeId: params.newTakeId,
      newObjectKey: null,
      prunedTakeIds: [],
      deletedR2Keys: [],
      error: err instanceof Error ? err.message : 'New take R2 upload failed.',
    };
  }

  // Step 2: Atomically commit DB row pointing to the newly uploaded key.
  await params.commitNewTake({
    objectKey: newObjectKey,
    sha256Hex,
    sizeBytes: bodyBuffer.byteLength,
  });

  if (!params.autoPrune) {
    return {
      ok: true,
      newTakeId: params.newTakeId,
      newObjectKey,
      prunedTakeIds: [],
      deletedR2Keys: [],
    };
  }

  // Step 3: Prune only superseded unpinned non-winning sibling takes.
  const allShotTakes = await params.listShotTakes();
  const superseded = allShotTakes.filter(
    (take) =>
      take.id !== params.newTakeId &&
      !take.is_winning_take &&
      !take.is_pinned
  );
  const prunedTakeIds = superseded.map((take) => take.id);
  const retiredKeys = superseded
    .map((take) => take.r2_object_key?.trim() ?? '')
    .filter((key) => key.length > 0 && key !== newObjectKey);

  if (prunedTakeIds.length > 0) {
    await params.deleteDbTakes(prunedTakeIds);
  }
  if (retiredKeys.length > 0) {
    await params.deleteR2Keys(retiredKeys);
  }

  return {
    ok: true,
    newTakeId: params.newTakeId,
    newObjectKey,
    prunedTakeIds,
    deletedR2Keys: retiredKeys,
  };
}

export async function purgeR2KeysAndDrainOutbox(params: {
  supabaseAdmin?: SupabaseClient | null;
  db?: SupabaseClient | null;
  explicitKeys?: ReadonlyArray<string | null | undefined>;
  seriesId?: string | null;
  ownerUserId?: string | null;
  limit?: number;
  storageAdapter?: R2StorageAdapter;
}): Promise<{
  ok: boolean;
  deletedR2Count: number;
  failedR2Count: number;
  outboxAvailable: boolean;
}> {
  const adapter = params.storageAdapter ?? DEFAULT_STORAGE_ADAPTER;
  const adminDb = params.supabaseAdmin ?? params.db ?? null;
  const keySet = new Set<string>();

  for (const raw of params.explicitKeys ?? []) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (clean) {
      if (!params.seriesId || isValidOwnedTakeR2Key(clean, params.seriesId)) {
        keySet.add(clean);
      }
    }
  }

  let outboxAvailable = true;
  const outboxRows: Array<{ id: string; object_key: string; attempts: number }> = [];

  if (adminDb && params.supabaseAdmin) {
    let query = params.supabaseAdmin
      .from('forge_r2_delete_outbox')
      .select('id, object_key, attempts')
      .order('queued_at', { ascending: true })
      .limit(Math.max(1, Math.min(500, params.limit ?? 200)));

    if (params.seriesId && UUID_RE.test(params.seriesId)) {
      query = query.eq('series_id', params.seriesId);
    }

    const { data, error } = await query;
    if (error) {
      if (isMissingSchemaError(error) || isMissingColumnError(error)) {
        outboxAvailable = false;
      } else {
        console.warn('[r2-vault-service] outbox query warning:', error.message);
      }
    } else if (Array.isArray(data)) {
      for (const row of data) {
        if (
          row &&
          typeof row === 'object' &&
          'id' in row &&
          'object_key' in row &&
          typeof row.id === 'string' &&
          typeof row.object_key === 'string'
        ) {
          const cleanKey = row.object_key.trim();
          if (
            cleanKey &&
            (!params.seriesId || isValidOwnedTakeR2Key(cleanKey, params.seriesId))
          ) {
            outboxRows.push({
              id: row.id,
              object_key: cleanKey,
              attempts:
                'attempts' in row && typeof row.attempts === 'number'
                  ? row.attempts
                  : 0,
            });
            keySet.add(cleanKey);
          }
        }
      }
    }
  }

  const targetKeys = Array.from(keySet);
  if (targetKeys.length === 0) {
    return {
      ok: true,
      deletedR2Count: 0,
      failedR2Count: 0,
      outboxAvailable,
    };
  }

  if (!adapter.isConfigured()) {
    return {
      ok: false,
      deletedR2Count: 0,
      failedR2Count: targetKeys.length,
      outboxAvailable,
    };
  }

  const deleteRes = await adapter.deleteObjects(targetKeys);
  const deletedSet = new Set(deleteRes.deletedKeys);
  const failedSet = new Set(deleteRes.failedKeys);

  if (outboxAvailable && params.supabaseAdmin) {
    const succeededOutboxIds = outboxRows
      .filter((row) => deletedSet.has(row.object_key))
      .map((row) => row.id);

    if (succeededOutboxIds.length > 0) {
      const { error: clearErr } = await params.supabaseAdmin
        .from('forge_r2_delete_outbox')
        .delete()
        .in('id', succeededOutboxIds);
      if (clearErr && !isMissingSchemaError(clearErr)) {
        console.warn('[r2-vault-service] outbox clear warning:', clearErr.message);
      }
    }

    const failedOutboxRows = outboxRows.filter((row) =>
      failedSet.has(row.object_key)
    );
    for (const row of failedOutboxRows) {
      const { error: bumpErr } = await params.supabaseAdmin
        .from('forge_r2_delete_outbox')
        .update({
          attempts: row.attempts + 1,
          last_error: (deleteRes.error ?? 'R2 delete failed.').slice(0, 300),
        })
        .eq('id', row.id);
      if (bumpErr && !isMissingSchemaError(bumpErr)) {
        console.warn('[r2-vault-service] outbox attempt update warning:', bumpErr.message);
      }
    }

    // Queue explicit keys that failed deletion if not already in outbox
    const existingOutboxKeys = new Set(outboxRows.map((row) => row.object_key));
    const newlyFailedExplicit = deleteRes.failedKeys.filter(
      (key) => !existingOutboxKeys.has(key)
    );
    if (newlyFailedExplicit.length > 0) {
      const validOwnerUserId =
        params.ownerUserId && UUID_RE.test(params.ownerUserId)
          ? params.ownerUserId
          : null;
      const insertRows = newlyFailedExplicit.map((objectKey) => ({
        ...(validOwnerUserId ? { owner_user_id: validOwnerUserId } : {}),
        series_id: params.seriesId && UUID_RE.test(params.seriesId) ? params.seriesId : null,
        object_key: objectKey,
        attempts: 1,
        last_error: (deleteRes.error ?? 'R2 delete failed.').slice(0, 300),
      }));
      const { error: enqueueErr } = await params.supabaseAdmin
        .from('forge_r2_delete_outbox')
        .upsert(insertRows, { onConflict: 'object_key', ignoreDuplicates: true });
      if (enqueueErr && !isMissingSchemaError(enqueueErr)) {
        console.warn('[r2-vault-service] outbox fallback enqueue warning:', enqueueErr.message);
      }
    }
  }

  return {
    ok: deleteRes.ok,
    deletedR2Count: deleteRes.deletedCount,
    failedR2Count: deleteRes.failedKeys.length,
    outboxAvailable,
  };
}

export async function collectSeriesR2KeysBeforeDelete(params: {
  db: SupabaseClient;
  seriesId: string;
  episodePlanId?: string | null;
  shotIds?: ReadonlyArray<string>;
  takeIds?: ReadonlyArray<string>;
}): Promise<string[]> {
  if (!UUID_RE.test(params.seriesId)) return [];

  let query = params.db
    .from('forge_shot_takes')
    .select('r2_object_key, driving_video_r2_key, mask_r2_key')
    .eq('series_id', params.seriesId);

  if (params.episodePlanId && UUID_RE.test(params.episodePlanId)) {
    query = query.eq('episode_plan_id', params.episodePlanId);
  }
  if (params.shotIds && params.shotIds.length > 0) {
    const validShotIds = params.shotIds.filter((id) => UUID_RE.test(id));
    if (validShotIds.length === 0) return [];
    query = query.in('shot_card_id', validShotIds);
  }
  if (params.takeIds && params.takeIds.length > 0) {
    const validTakeIds = params.takeIds.filter((id) => UUID_RE.test(id));
    if (validTakeIds.length === 0) return [];
    query = query.in('id', validTakeIds);
  }

  let { data, error } = await query;
  if (error && isMissingColumnError(error)) {
    let legacyQuery = params.db
      .from('forge_shot_takes')
      .select('r2_object_key')
      .eq('series_id', params.seriesId)
      .not('r2_object_key', 'is', null);
    if (params.episodePlanId && UUID_RE.test(params.episodePlanId)) {
      legacyQuery = legacyQuery.eq('episode_plan_id', params.episodePlanId);
    }
    if (params.shotIds && params.shotIds.length > 0) {
      legacyQuery = legacyQuery.in(
        'shot_card_id',
        params.shotIds.filter((id) => UUID_RE.test(id))
      );
    }
    if (params.takeIds && params.takeIds.length > 0) {
      legacyQuery = legacyQuery.in(
        'id',
        params.takeIds.filter((id) => UUID_RE.test(id))
      );
    }
    const legacyRes = await legacyQuery;
    data = legacyRes.data as typeof data;
    error = legacyRes.error;
  }

  if (error) {
    if (!isMissingColumnError(error) && !isMissingSchemaError(error)) {
      console.warn('[r2-vault-service] pre-delete R2 key collection warning:', error.message);
    }
    return [];
  }

  const keys: string[] = [];
  for (const row of data ?? []) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    for (const col of ['r2_object_key', 'driving_video_r2_key', 'mask_r2_key'] as const) {
      const raw = rec[col];
      if (typeof raw !== 'string') continue;
      const clean = raw.trim();
      if (
        clean &&
        !clean.startsWith('motion-rigs/') &&
        (isValidOwnedTakeR2Key(clean, params.seriesId) ||
          isValidOwnedVaultAssetR2Key(clean, params.seriesId))
      ) {
        keys.push(clean);
      }
    }
  }
  return Array.from(new Set(keys));
}

export async function pruneSupersededShotTakes(params: {
  db: SupabaseClient;
  supabaseAdmin?: SupabaseClient | null;
  seriesId: string;
  shotId: string;
  keepTakeId: string;
  storageAdapter?: R2StorageAdapter;
}): Promise<{
  prunedTakeIds: string[];
  deletedR2Count: number;
  failedR2Count: number;
}> {
  if (
    !UUID_RE.test(params.seriesId) ||
    !UUID_RE.test(params.shotId) ||
    !UUID_RE.test(params.keepTakeId)
  ) {
    return { prunedTakeIds: [], deletedR2Count: 0, failedR2Count: 0 };
  }

  const { data: candidates, error: listErr } = await params.db
    .from('forge_shot_takes')
    .select('id, r2_object_key, is_pinned, is_winning_take')
    .eq('series_id', params.seriesId)
    .eq('shot_card_id', params.shotId)
    .neq('id', params.keepTakeId)
    .eq('is_winning_take', false)
    .eq('is_pinned', false);

  if (listErr) {
    if (!isMissingColumnError(listErr) && !isMissingSchemaError(listErr)) {
      console.warn('[r2-vault-service] prune candidates query warning:', listErr.message);
    }
    return { prunedTakeIds: [], deletedR2Count: 0, failedR2Count: 0 };
  }

  const rows = Array.isArray(candidates) ? candidates : [];
  const prunedTakeIds: string[] = [];
  const retiredKeys: string[] = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const id = 'id' in row && typeof row.id === 'string' ? row.id.trim() : '';
    const isPinned = 'is_pinned' in row && Boolean(row.is_pinned);
    const isWinning = 'is_winning_take' in row && Boolean(row.is_winning_take);
    if (!id || id === params.keepTakeId || isPinned || isWinning) continue;

    prunedTakeIds.push(id);
    const key =
      'r2_object_key' in row && typeof row.r2_object_key === 'string'
        ? row.r2_object_key.trim()
        : '';
    if (key && isValidOwnedTakeR2Key(key, params.seriesId, params.shotId)) {
      retiredKeys.push(key);
    }
  }

  if (prunedTakeIds.length === 0) {
    return { prunedTakeIds: [], deletedR2Count: 0, failedR2Count: 0 };
  }

  const { error: delErr } = await params.db
    .from('forge_shot_takes')
    .delete()
    .in('id', prunedTakeIds)
    .eq('series_id', params.seriesId)
    .eq('is_winning_take', false)
    .eq('is_pinned', false);

  if (delErr) {
    console.warn('[r2-vault-service] prune DB delete warning:', delErr.message);
    return { prunedTakeIds: [], deletedR2Count: 0, failedR2Count: 0 };
  }

  const purgeRes = await purgeR2KeysAndDrainOutbox({
    supabaseAdmin: params.supabaseAdmin,
    db: params.db,
    explicitKeys: retiredKeys,
    seriesId: params.seriesId,
    storageAdapter: params.storageAdapter,
  });

  return {
    prunedTakeIds,
    deletedR2Count: purgeRes.deletedR2Count,
    failedR2Count: purgeRes.failedR2Count,
  };
}

export interface ArchiveTakeBinaryResult {
  ok: boolean;
  schema0022Missing?: boolean;
  r2ObjectKey: string | null;
  r2SizeBytes: number | null;
  r2Sha256: string | null;
  r2SyncedAt: string | null;
  r2PlaybackUrl: string | null;
  storageStatus: R2TakeStorageStatus;
  prunedTakeIds: string[];
  deletedR2Count: number;
  error?: string;
}

export async function archiveTakeBinaryToR2Vault(params: {
  db: SupabaseClient;
  supabaseAdmin?: SupabaseClient | null;
  userId?: string;
  seriesId: string;
  shotId: string;
  takeId: string;
  mp4Bytes: Uint8Array | Buffer;
  contentType?: string;
  autoPruneOtherTakes?: boolean;
  storageAdapter?: R2StorageAdapter;
}): Promise<ArchiveTakeBinaryResult> {
  const adapter = params.storageAdapter ?? DEFAULT_STORAGE_ADAPTER;
  if (!adapter.isConfigured()) {
    return {
      ok: false,
      r2ObjectKey: null,
      r2SizeBytes: null,
      r2Sha256: null,
      r2SyncedAt: null,
      r2PlaybackUrl: null,
      storageStatus: 'provider_ephemeral',
      prunedTakeIds: [],
      deletedR2Count: 0,
      error: 'R2 Shot Vault is not configured.',
    };
  }

  const bodyBuffer = Buffer.isBuffer(params.mp4Bytes)
    ? params.mp4Bytes
    : Buffer.from(
        params.mp4Bytes.buffer,
        params.mp4Bytes.byteOffset,
        params.mp4Bytes.byteLength
      );

  if (bodyBuffer.byteLength < 1 || bodyBuffer.byteLength > R2_VAULT_MAX_VIDEO_BYTES) {
    return {
      ok: false,
      r2ObjectKey: null,
      r2SizeBytes: null,
      r2Sha256: null,
      r2SyncedAt: null,
      r2PlaybackUrl: null,
      storageStatus: 'provider_ephemeral',
      prunedTakeIds: [],
      deletedR2Count: 0,
      error: 'Video payload size must be between 1 byte and 150 MB.',
    };
  }

  if (!hasValidVideoContainerMagicBytes(bodyBuffer)) {
    return {
      ok: false,
      r2ObjectKey: null,
      r2SizeBytes: null,
      r2Sha256: null,
      r2SyncedAt: null,
      r2PlaybackUrl: null,
      storageStatus: 'provider_ephemeral',
      prunedTakeIds: [],
      deletedR2Count: 0,
      error: 'Upstream payload failed video container magic-byte verification.',
    };
  }

  const normalizedContentType = (params.contentType ?? 'video/mp4')
    .split(';')[0]
    ?.trim()
    .toLowerCase();
  const safeContentType =
    normalizedContentType && isAllowedR2VideoContentType(normalizedContentType)
      ? normalizedContentType
      : 'video/mp4';

  const sha256Hex = createHash('sha256').update(bodyBuffer).digest('hex');
  const hash8 = sha256Hex.slice(0, 8);
  const objectKey = buildCanonicalTakeR2Key({
    seriesId: params.seriesId,
    shotId: params.shotId,
    takeId: params.takeId,
    revisionToken: hash8,
  });

  // Upload NEW R2 object FIRST before mutating Postgres row.
  const putRes = await adapter.putObject({
    objectKey,
    body: bodyBuffer,
    contentType: safeContentType,
    contentLength: bodyBuffer.byteLength,
    sha256Hex,
  });

  if (!putRes.ok) {
    return {
      ok: false,
      r2ObjectKey: null,
      r2SizeBytes: null,
      r2Sha256: null,
      r2SyncedAt: null,
      r2PlaybackUrl: null,
      storageStatus: 'provider_ephemeral',
      prunedTakeIds: [],
      deletedR2Count: 0,
      error: putRes.error ?? 'Unable to archive video into R2 Shot Vault.',
    };
  }

  const now = new Date().toISOString();
  const { data: updatedRow, error: updateErr } = await params.db
    .from('forge_shot_takes')
    .update({
      r2_object_key: objectKey,
      r2_size_bytes: bodyBuffer.byteLength,
      r2_sha256: sha256Hex,
      r2_synced_at: now,
      storage_status: 'r2_synced',
      updated_at: now,
    })
    .eq('id', params.takeId)
    .eq('series_id', params.seriesId)
    .select('id, is_winning_take')
    .maybeSingle();

  if (updateErr) {
    if (isMissingColumnError(updateErr) || isMissingSchemaError(updateErr)) {
      await adapter.deleteObjects([objectKey]);
      return {
        ok: false,
        schema0022Missing: true,
        r2ObjectKey: null,
        r2SizeBytes: null,
        r2Sha256: null,
        r2SyncedAt: null,
        r2PlaybackUrl: null,
        storageStatus: 'provider_ephemeral',
        prunedTakeIds: [],
        deletedR2Count: 0,
        error: 'Migration 0022 is required before persisting R2 Shot Vault metadata.',
      };
    }

    await adapter.deleteObjects([objectKey]);
    return {
      ok: false,
      r2ObjectKey: null,
      r2SizeBytes: null,
      r2Sha256: null,
      r2SyncedAt: null,
      r2PlaybackUrl: null,
      storageStatus: 'provider_ephemeral',
      prunedTakeIds: [],
      deletedR2Count: 0,
      error: updateErr.message,
    };
  }

  if (!updatedRow) {
    await adapter.deleteObjects([objectKey]);
    return {
      ok: false,
      r2ObjectKey: null,
      r2SizeBytes: null,
      r2Sha256: null,
      r2SyncedAt: null,
      r2PlaybackUrl: null,
      storageStatus: 'provider_ephemeral',
      prunedTakeIds: [],
      deletedR2Count: 0,
      error: 'Take was deleted concurrently before R2 metadata could be persisted.',
    };
  }

  let prunedTakeIds: string[] = [];
  let deletedR2Count = 0;

  const isWinner = Boolean(
    updatedRow &&
      typeof updatedRow === 'object' &&
      'is_winning_take' in updatedRow &&
      updatedRow.is_winning_take
  );

  if (params.autoPruneOtherTakes && isWinner) {
    const pruneRes = await pruneSupersededShotTakes({
      db: params.db,
      supabaseAdmin: params.supabaseAdmin,
      seriesId: params.seriesId,
      shotId: params.shotId,
      keepTakeId: params.takeId,
      storageAdapter: adapter,
    });
    prunedTakeIds = pruneRes.prunedTakeIds;
    deletedR2Count = pruneRes.deletedR2Count;
  } else {
    const drainRes = await purgeR2KeysAndDrainOutbox({
      supabaseAdmin: params.supabaseAdmin,
      db: params.db,
      seriesId: params.seriesId,
      ownerUserId: params.userId ?? null,
      storageAdapter: adapter,
    });
    deletedR2Count = drainRes.deletedR2Count;
  }

  const r2PlaybackUrl = adapter.signGetUrl(
    objectKey,
    R2_VAULT_DEFAULT_GET_TTL_SECONDS
  );

  return {
    ok: true,
    r2ObjectKey: objectKey,
    r2SizeBytes: bodyBuffer.byteLength,
    r2Sha256: sha256Hex,
    r2SyncedAt: now,
    r2PlaybackUrl,
    storageStatus: 'r2_synced',
    prunedTakeIds,
    deletedR2Count,
  };
}
