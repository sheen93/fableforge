import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { isValidGeminiApiKeyFormat } from '@/lib/forge/gemini-omni-protocol';
import { generateOdinEmbedding768 } from '@/lib/forge/odin-foundry-cartridge';
import { isRecord, parseJsonBodyObject } from '@/lib/forge/ownership';
import { resolveManagedEngineKey } from '@/lib/forge/spark-credit-server';
import { validateAndSanitizeOdinPlatformKbAtlas } from '@/lib/odin/app-operations-registry';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type { OdinPlatformKbSyncApiResponse } from '@/lib/types/phase21-odin-counsel.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_PACK_BYTES = 2_000_000;
const EMBED_BATCH_SIZE = 5;
const LOCAL_ARMORY_ATLAS_PATH = path.resolve(
  process.cwd(),
  '../armory/odin-platform-kb/compiled-app-atlas.odin-kb.json'
);

const PRIVATE_ODIN_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

function withPrivateHeaders(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

function jsonKb(
  payload: OdinPlatformKbSyncApiResponse,
  status = 200
): NextResponse<OdinPlatformKbSyncApiResponse> {
  return NextResponse.json<OdinPlatformKbSyncApiResponse>(payload, {
    status,
    headers: PRIVATE_ODIN_HEADERS,
  });
}

function formatPgVector(vec: number[] | null): string | null {
  if (!vec || vec.length !== 768) return null;
  return `[${vec.map((n) => (Number.isFinite(n) ? n.toFixed(6) : '0')).join(',')}]`;
}

function resolveOptionalEmbeddingKey(request: NextRequest): string | null {
  const headerKey =
    request.headers.get('x-ff-byok-key')?.trim() ||
    request.headers.get('x-byok-api-key')?.trim() ||
    '';
  if (headerKey && isValidGeminiApiKeyFormat(headerKey)) {
    return headerKey;
  }
  const managed = resolveManagedEngineKey('odin_counsel');
  return managed.configured && managed.apiKey ? managed.apiKey : null;
}

async function readPlatformKbStats(adminClient: SupabaseClient): Promise<{
  schema0020Applied: boolean;
  totalChunks: number;
  byScope: { public: number; maker: number; staff_ops: number };
  docSlugs: string[];
  latestVersionTag: string | null;
  errorMessage?: string;
}> {
  const { data, error } = await adminClient
    .from('odin_platform_kb_chunks')
    .select('doc_slug, audience_scope, app_version_tag, updated_at')
    .limit(1000);

  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        schema0020Applied: false,
        totalChunks: 0,
        byScope: { public: 0, maker: 0, staff_ops: 0 },
        docSlugs: [],
        latestVersionTag: null,
      };
    }
    return {
      schema0020Applied: true,
      totalChunks: 0,
      byScope: { public: 0, maker: 0, staff_ops: 0 },
      docSlugs: [],
      latestVersionTag: null,
      errorMessage: error.message,
    };
  }

  const byScope = { public: 0, maker: 0, staff_ops: 0 };
  const slugSet = new Set<string>();
  let latestVersionTag: string | null = null;
  let latestTs = -1;
  const rows = Array.isArray(data) ? data : [];

  for (const row of rows) {
    if (!isRecord(row)) continue;
    if (row.audience_scope === 'public') byScope.public += 1;
    else if (row.audience_scope === 'maker') byScope.maker += 1;
    else if (row.audience_scope === 'staff_ops') byScope.staff_ops += 1;
    if (typeof row.doc_slug === 'string' && row.doc_slug.trim()) {
      slugSet.add(row.doc_slug.trim());
    }
    const ts =
      typeof row.updated_at === 'string' ? Date.parse(row.updated_at) : Number.NaN;
    if (
      typeof row.app_version_tag === 'string' &&
      row.app_version_tag.trim() &&
      (Number.isFinite(ts) ? ts >= latestTs : latestVersionTag === null)
    ) {
      if (Number.isFinite(ts)) latestTs = ts;
      latestVersionTag = row.app_version_tag.trim();
    }
  }

  return {
    schema0020Applied: true,
    totalChunks: rows.length,
    byScope,
    docSlugs: Array.from(slugSet).sort(),
    latestVersionTag,
  };
}

export async function GET() {
  const guard = await requireStaffCapability(
    ['system:gpu_finops', 'system:migrations'],
    { mode: 'any' }
  );
  if (!guard.ok) return withPrivateHeaders(guard.response);

  const localArmoryAvailable = existsSync(LOCAL_ARMORY_ATLAS_PATH);
  const stats = await readPlatformKbStats(guard.adminClient);

  if (stats.errorMessage) {
    console.warn('[api/curator/odin-platform-kb] GET warning:', stats.errorMessage);
    return jsonKb(
      {
        ok: false,
        schema0020Applied: true,
        localArmoryAvailable,
        error: 'Unable to load Platform KB statistics right now.',
      },
      500
    );
  }

  return jsonKb({
    ok: true,
    schema0020Applied: stats.schema0020Applied,
    totalChunks: stats.totalChunks,
    byScope: stats.byScope,
    docSlugs: stats.docSlugs,
    latestVersionTag: stats.latestVersionTag,
    localArmoryAvailable,
  });
}

export async function POST(request: NextRequest) {
  const guard = await requireStaffCapability(
    ['system:gpu_finops', 'system:migrations'],
    { mode: 'any' }
  );
  if (!guard.ok) return withPrivateHeaders(guard.response);

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return withPrivateHeaders(parsedBody.response);

  const body = parsedBody.data;
  const localArmoryAvailable = existsSync(LOCAL_ARMORY_ATLAS_PATH);
  let rawPackInput: unknown = null;
  let syncSource: 'local_armory' | 'upload' = 'upload';

  if (body.syncFromLocalArmory === true) {
    syncSource = 'local_armory';
    if (!localArmoryAvailable) {
      return jsonKb(
        {
          ok: false,
          schema0020Applied: true,
          localArmoryAvailable: false,
          error:
            'Local Armory atlas file was not found on this server runtime. Upload the compiled `.odin-kb.json` atlas pack directly instead.',
        },
        400
      );
    }
    try {
      const fileText = readFileSync(LOCAL_ARMORY_ATLAS_PATH, 'utf8');
      if (Buffer.byteLength(fileText, 'utf8') > MAX_PACK_BYTES) {
        return jsonKb(
          {
            ok: false,
            schema0020Applied: true,
            localArmoryAvailable,
            error: 'Local Armory atlas exceeds the 2 MB size cap.',
          },
          400
        );
      }
      rawPackInput = JSON.parse(fileText) as unknown;
    } catch (err) {
      console.warn(
        '[api/curator/odin-platform-kb] local armory read error:',
        err instanceof Error ? err.message : 'read error'
      );
      return jsonKb(
        {
          ok: false,
          schema0020Applied: true,
          localArmoryAvailable,
          error: 'Unable to read or parse the local Armory `.odin-kb.json` file.',
        },
        400
      );
    }
  } else if (body.packJson !== undefined) {
    if (typeof body.packJson === 'string') {
      if (Buffer.byteLength(body.packJson, 'utf8') > MAX_PACK_BYTES) {
        return jsonKb(
          {
            ok: false,
            schema0020Applied: true,
            localArmoryAvailable,
            error: 'Uploaded `.odin-kb.json` pack exceeds the 2 MB size cap.',
          },
          400
        );
      }
      try {
        rawPackInput = JSON.parse(body.packJson) as unknown;
      } catch (err) {
        console.warn(
          '[api/curator/odin-platform-kb] uploaded JSON parse error:',
          err instanceof Error ? err.message : 'parse error'
        );
        return jsonKb(
          {
            ok: false,
            schema0020Applied: true,
            localArmoryAvailable,
            error: 'Uploaded `packJson` is not valid JSON.',
          },
          400
        );
      }
    } else {
      rawPackInput = body.packJson;
    }
  } else {
    return jsonKb(
      {
        ok: false,
        schema0020Applied: true,
        localArmoryAvailable,
        error: 'Provide `packJson` or set `syncFromLocalArmory: true`.',
      },
      400
    );
  }

  const validation = validateAndSanitizeOdinPlatformKbAtlas(rawPackInput);
  if (!validation.passed || !validation.pack) {
    return jsonKb(
      {
        ok: false,
        schema0020Applied: true,
        localArmoryAvailable,
        error: `Atlas validation failed: ${validation.errors.slice(0, 5).join(' ')}`,
      },
      400
    );
  }

  const pack = validation.pack;
  const adminClient = guard.adminClient;
  const { data: existingData, error: existingErr } = await adminClient
    .from('odin_platform_kb_chunks')
    .select('id, doc_slug, chunk_index, sha256_hash')
    .limit(1000);

  if (existingErr) {
    if (isMissingSchemaError(existingErr)) {
      return jsonKb({
        ok: true,
        schema0020Applied: false,
        localArmoryAvailable,
        message: 'Apply migration 0020 before syncing Platform KB chunks.',
      });
    }
    console.warn('[api/curator/odin-platform-kb] existing lookup warning:', existingErr.message);
    return jsonKb(
      {
        ok: false,
        schema0020Applied: true,
        localArmoryAvailable,
        error: 'Unable to inspect existing Platform KB chunks right now.',
      },
      500
    );
  }

  const existingByKey = new Map<string, { id: string; sha256Hash: string }>();
  const existingBySlug = new Map<string, Array<{ id: string; chunkIndex: number }>>();
  for (const row of Array.isArray(existingData) ? existingData : []) {
    if (
      !isRecord(row) ||
      typeof row.id !== 'string' ||
      typeof row.doc_slug !== 'string' ||
      typeof row.chunk_index !== 'number'
    ) {
      continue;
    }
    const key = `${row.doc_slug}::${row.chunk_index}`;
    existingByKey.set(key, {
      id: row.id,
      sha256Hash: typeof row.sha256_hash === 'string' ? row.sha256_hash.toLowerCase() : '',
    });
    const list = existingBySlug.get(row.doc_slug) ?? [];
    list.push({ id: row.id, chunkIndex: row.chunk_index });
    existingBySlug.set(row.doc_slug, list);
  }

  let inserted = 0;
  let updated = 0;
  let skippedUnchanged = 0;
  const incomingBySlug = new Map<string, Set<number>>();
  const chunksToUpsert: typeof pack.chunks = [];

  for (const chunk of pack.chunks) {
    const slugIndices = incomingBySlug.get(chunk.docSlug) ?? new Set<number>();
    slugIndices.add(chunk.chunkIndex);
    incomingBySlug.set(chunk.docSlug, slugIndices);

    const key = `${chunk.docSlug}::${chunk.chunkIndex}`;
    const existing = existingByKey.get(key);
    if (existing && existing.sha256Hash === chunk.sha256Hash.toLowerCase()) {
      skippedUnchanged += 1;
      continue;
    }
    if (existing) {
      updated += 1;
    } else {
      inserted += 1;
    }
    chunksToUpsert.push(chunk);
  }

  const embeddingKey = resolveOptionalEmbeddingKey(request);
  let embedded = 0;
  const nowIso = new Date().toISOString();

  for (let i = 0; i < chunksToUpsert.length; i += EMBED_BATCH_SIZE) {
    const batch = chunksToUpsert.slice(i, i + EMBED_BATCH_SIZE);
    const embeddingResults = await Promise.all(
      batch.map((chunk) =>
        embeddingKey
          ? generateOdinEmbedding768(
              `${chunk.docTitle} — ${chunk.sectionTitle}\n${chunk.contentMarkdown}`,
              embeddingKey
            )
          : Promise.resolve(null)
      )
    );

    const upsertRows = batch.map((chunk, idx) => {
      const vecLiteral = formatPgVector(embeddingResults[idx] ?? null);
      if (vecLiteral) embedded += 1;
      const row: Record<string, unknown> = {
        doc_slug: chunk.docSlug,
        chunk_index: chunk.chunkIndex,
        doc_title: chunk.docTitle,
        section_title: chunk.sectionTitle,
        audience_scope: chunk.audienceScope,
        route_patterns: chunk.routePatterns,
        cue_anchors: chunk.cueAnchors,
        content_markdown: chunk.contentMarkdown,
        app_version_tag: chunk.appVersionTag,
        sha256_hash: chunk.sha256Hash,
        updated_at: nowIso,
      };
      if (vecLiteral) {
        row.embedding = vecLiteral;
      }
      return row;
    });

    const { error: upsertErr } = await adminClient
      .from('odin_platform_kb_chunks')
      .upsert(upsertRows, { onConflict: 'doc_slug,chunk_index' });

    if (upsertErr) {
      if (isMissingSchemaError(upsertErr)) {
        return jsonKb({
          ok: true,
          schema0020Applied: false,
          localArmoryAvailable,
          message: 'Apply migration 0020 before syncing Platform KB chunks.',
        });
      }
      console.warn('[api/curator/odin-platform-kb] upsert warning:', upsertErr.message);
      return jsonKb(
        {
          ok: false,
          schema0020Applied: true,
          localArmoryAvailable,
          error: 'Failed while upserting Platform KB chunks.',
        },
        500
      );
    }
  }

  let pruned = 0;
  const idsToPrune: string[] = [];
  for (const [docSlug, validIndices] of incomingBySlug.entries()) {
    const existingRows = existingBySlug.get(docSlug) ?? [];
    for (const existingRow of existingRows) {
      if (!validIndices.has(existingRow.chunkIndex)) {
        idsToPrune.push(existingRow.id);
      }
    }
  }

  if (idsToPrune.length > 0) {
    const { error: pruneErr } = await adminClient
      .from('odin_platform_kb_chunks')
      .delete()
      .in('id', idsToPrune);
    if (pruneErr) {
      console.warn('[api/curator/odin-platform-kb] prune warning:', pruneErr.message);
    } else {
      pruned = idsToPrune.length;
    }
  }

  const syncSummary = {
    inserted,
    updated,
    skippedUnchanged,
    pruned,
    embedded,
  };

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: hasCapability(guard.session, 'system:gpu_finops')
        ? 'system:gpu_finops'
        : 'system:migrations',
      action: 'odin_platform_kb.sync',
      targetType: 'odin_platform_kb_chunks',
      targetId: pack.appVersionTag,
      metadata: {
        syncSummary,
        source: syncSource,
        totalIncoming: pack.chunks.length,
        docSlugsCount: incomingBySlug.size,
      },
    },
    adminClient
  );

  const stats = await readPlatformKbStats(adminClient);

  return jsonKb({
    ok: true,
    schema0020Applied: stats.schema0020Applied,
    totalChunks: stats.totalChunks,
    byScope: stats.byScope,
    docSlugs: stats.docSlugs,
    latestVersionTag: stats.latestVersionTag,
    localArmoryAvailable,
    syncSummary,
  });
}
