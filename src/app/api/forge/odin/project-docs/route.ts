import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import {
  isValidGeminiApiKeyFormat,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import { quarantineAndSanitizeUntrustedText } from '@/lib/forge/odin-directory-guardrails';
import { generateOdinEmbedding768 } from '@/lib/forge/odin-foundry-cartridge';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import { resolveManagedEngineKey } from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  OdinProjectDocKind,
  OdinProjectDocsApiResponse,
  OdinProjectKnowledgeDocRecord,
} from '@/lib/types/phase21-odin-counsel.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_DOCS_PER_SERIES = 15;
const MAX_TITLE_CHARS = 120;
const MAX_CONTENT_CHARS = 32_000;

const VALID_DOC_KINDS = new Set<OdinProjectDocKind>([
  'lore_bible',
  'style_mandate',
  'episode_outline',
  'client_oathring_rules',
  'production_notes',
]);

const PRIVATE_ODIN_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

function withPrivateHeaders(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
}

function jsonDocs(
  payload: OdinProjectDocsApiResponse,
  status = 200
): NextResponse<OdinProjectDocsApiResponse> {
  return NextResponse.json<OdinProjectDocsApiResponse>(payload, {
    status,
    headers: PRIVATE_ODIN_HEADERS,
  });
}

function formatPgVector(vec: number[] | null): string | null {
  if (!vec || vec.length !== 768) return null;
  return `[${vec.map((n) => (Number.isFinite(n) ? n.toFixed(6) : '0')).join(',')}]`;
}

function computeProjectDocHash(
  docKind: OdinProjectDocKind,
  title: string,
  contentMarkdown: string
): string {
  return createHash('sha256')
    .update(`${docKind}::${title.trim().toLowerCase()}::${contentMarkdown.trim()}`, 'utf8')
    .digest('hex');
}

function resolveOptionalEmbeddingKey(request: NextRequest): string | null {
  const headerKey =
    request.headers.get('x-ff-byok-key')?.trim() ||
    request.headers.get('x-byok-api-key')?.trim() ||
    '';
  const headerProvider = normalizeGeminiByokProviderAlias(
    request.headers.get('x-ff-byok-provider')?.trim() ?? ''
  );
  if (
    headerKey &&
    (!headerProvider || headerProvider === 'gemini_veo') &&
    isValidGeminiApiKeyFormat(headerKey)
  ) {
    return headerKey;
  }
  const managed = resolveManagedEngineKey('odin_counsel');
  return managed.configured && managed.apiKey ? managed.apiKey : null;
}

function normalizeDocRow(
  raw: unknown,
  expectedUserId: string,
  expectedSeriesId: string
): OdinProjectKnowledgeDocRecord | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.id !== 'string' ||
    typeof raw.user_id !== 'string' ||
    typeof raw.series_id !== 'string'
  ) {
    return null;
  }
  if (raw.user_id !== expectedUserId || raw.series_id !== expectedSeriesId) {
    return null;
  }
  const kindRaw = trimText(raw.doc_kind, 40) as OdinProjectDocKind;
  const now = new Date().toISOString();
  return {
    id: raw.id,
    series_id: raw.series_id,
    user_id: raw.user_id,
    doc_kind: VALID_DOC_KINDS.has(kindRaw) ? kindRaw : 'lore_bible',
    title: trimText(raw.title, MAX_TITLE_CHARS) || 'Untitled Doc',
    content_markdown: trimText(raw.content_markdown, MAX_CONTENT_CHARS),
    is_pinned: Boolean(raw.is_pinned),
    sha256_hash: trimText(raw.sha256_hash, 128),
    created_at: typeof raw.created_at === 'string' ? raw.created_at : now,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : now,
  };
}

async function listScopedProjectDocs(
  db: SupabaseClient,
  userId: string,
  seriesId: string
): Promise<{
  docs: OdinProjectKnowledgeDocRecord[];
  schema0020Applied: boolean;
  errorMessage?: string;
}> {
  const { data, error } = await db
    .from('odin_project_knowledge_docs')
    .select(
      'id, series_id, user_id, doc_kind, title, content_markdown, is_pinned, sha256_hash, created_at, updated_at'
    )
    .eq('user_id', userId)
    .eq('series_id', seriesId)
    .order('is_pinned', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(MAX_DOCS_PER_SERIES);

  if (error) {
    if (isMissingSchemaError(error)) {
      return { docs: [], schema0020Applied: false };
    }
    return {
      docs: [],
      schema0020Applied: true,
      errorMessage: error.message,
    };
  }

  const docs = (Array.isArray(data) ? data : [])
    .map((row) => normalizeDocRow(row, userId, seriesId))
    .filter((doc): doc is OdinProjectKnowledgeDocRecord => doc !== null);

  return { docs, schema0020Applied: true };
}

function sanitizeDocFields(rawTitle: unknown, rawContent: unknown): {
  ok: true;
  title: string;
  contentMarkdown: string;
} | {
  ok: false;
  error: string;
} {
  const rawTitleStr = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  const rawContentStr = typeof rawContent === 'string' ? rawContent.trim() : '';

  if (!rawTitleStr || rawTitleStr.length > MAX_TITLE_CHARS) {
    return {
      ok: false,
      error: `Title must be between 1 and ${MAX_TITLE_CHARS} characters.`,
    };
  }
  if (!rawContentStr || rawContentStr.length > MAX_CONTENT_CHARS) {
    return {
      ok: false,
      error: `Document content must be between 1 and ${MAX_CONTENT_CHARS.toLocaleString('en-US')} characters.`,
    };
  }

  const titleCheck = quarantineAndSanitizeUntrustedText(rawTitleStr, {
    stripUrls: true,
  });
  if (!titleCheck.passed || !titleCheck.sanitizedText.trim()) {
    return {
      ok: false,
      error: 'Title failed safety quarantine. Remove prompt-injection or script content.',
    };
  }

  const contentCheck = quarantineAndSanitizeUntrustedText(rawContentStr, {
    stripUrls: false,
  });
  if (!contentCheck.passed || !contentCheck.sanitizedText.trim()) {
    return {
      ok: false,
      error: 'Document content failed safety quarantine. Remove prompt-injection or script content.',
    };
  }

  return {
    ok: true,
    title: titleCheck.sanitizedText.trim().slice(0, MAX_TITLE_CHARS),
    contentMarkdown: contentCheck.sanitizedText.trim().slice(0, MAX_CONTENT_CHARS),
  };
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return withPrivateHeaders(authPrecheck.response);

  const seriesId = (
    request.nextUrl.searchParams.get('seriesId') ??
    request.nextUrl.searchParams.get('series_id') ??
    ''
  ).trim();
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return withPrivateHeaders(auth.response);

  const readDb = createAdminClient() ?? auth.supabase;
  const listRes = await listScopedProjectDocs(readDb, authPrecheck.user.id, seriesId);

  if (!listRes.schema0020Applied) {
    return jsonDocs({
      ok: true,
      docs: [],
      schema0020Applied: false,
      persistedToServer: false,
    });
  }

  if (listRes.errorMessage) {
    console.warn('[api/forge/odin/project-docs] GET warning:', listRes.errorMessage);
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Unable to load project vault documents right now.',
      },
      500
    );
  }

  return jsonDocs({
    ok: true,
    docs: listRes.docs,
    schema0020Applied: true,
    persistedToServer: true,
  });
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return withPrivateHeaders(authPrecheck.response);

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return withPrivateHeaders(parsedBody.response);

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body, request.nextUrl.searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return withPrivateHeaders(auth.response);

  const rawDocKind = trimText(body.doc_kind ?? body.docKind, 40) as OdinProjectDocKind;
  if (!VALID_DOC_KINDS.has(rawDocKind)) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error:
          'doc_kind must be lore_bible, style_mandate, episode_outline, client_oathring_rules, or production_notes.',
      },
      400
    );
  }

  const fieldCheck = sanitizeDocFields(
    body.title,
    body.content_markdown ?? body.contentMarkdown
  );
  if (!fieldCheck.ok) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: fieldCheck.error,
      },
      400
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Database service is temporarily unavailable.',
      },
      503
    );
  }

  const userId = authPrecheck.user.id;
  const { count, error: countErr } = await admin
    .from('odin_project_knowledge_docs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('series_id', seriesId);

  if (countErr) {
    if (isMissingSchemaError(countErr)) {
      return jsonDocs({
        ok: true,
        docs: [],
        schema0020Applied: false,
        persistedToServer: false,
        message: 'Apply migration 0020 to persist project vault documents on the server.',
      });
    }
    console.warn('[api/forge/odin/project-docs] POST count warning:', countErr.message);
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Unable to check project vault capacity right now.',
      },
      500
    );
  }

  if ((count ?? 0) >= MAX_DOCS_PER_SERIES) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: `Project vault limit reached (${MAX_DOCS_PER_SERIES} documents per series). Delete or edit an existing document first.`,
      },
      400
    );
  }

  const isPinned =
    typeof body.is_pinned === 'boolean'
      ? body.is_pinned
      : typeof body.isPinned === 'boolean'
        ? body.isPinned
        : true;
  const sha256Hash = computeProjectDocHash(
    rawDocKind,
    fieldCheck.title,
    fieldCheck.contentMarkdown
  );
  const embeddingKey = resolveOptionalEmbeddingKey(request);
  const embeddingVec = embeddingKey
    ? await generateOdinEmbedding768(
        `${fieldCheck.title}\n${fieldCheck.contentMarkdown.slice(0, 2000)}`,
        embeddingKey
      )
    : null;
  const embeddingLiteral = formatPgVector(embeddingVec);

  const insertPayload: Record<string, unknown> = {
    series_id: seriesId,
    user_id: userId,
    doc_kind: rawDocKind,
    title: fieldCheck.title,
    content_markdown: fieldCheck.contentMarkdown,
    is_pinned: isPinned,
    sha256_hash: sha256Hash,
    updated_at: new Date().toISOString(),
  };
  if (embeddingLiteral) {
    insertPayload.embedding = embeddingLiteral;
  }

  const { data: insertedRow, error: insertErr } = await admin
    .from('odin_project_knowledge_docs')
    .insert(insertPayload)
    .select(
      'id, series_id, user_id, doc_kind, title, content_markdown, is_pinned, sha256_hash, created_at, updated_at'
    )
    .single();

  if (insertErr) {
    if (isMissingSchemaError(insertErr)) {
      return jsonDocs({
        ok: true,
        docs: [],
        schema0020Applied: false,
        persistedToServer: false,
        message: 'Apply migration 0020 to persist project vault documents on the server.',
      });
    }
    if (insertErr.code === '23505') {
      return jsonDocs(
        {
          ok: false,
          docs: [],
          schema0020Applied: true,
          error: 'An identical document already exists in this project vault.',
        },
        409
      );
    }
    console.warn('[api/forge/odin/project-docs] POST insert warning:', insertErr.message);
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Unable to save project vault document right now.',
      },
      500
    );
  }

  const doc = normalizeDocRow(insertedRow, userId, seriesId);
  const refreshed = await listScopedProjectDocs(admin, userId, seriesId);

  return jsonDocs(
    {
      ok: true,
      doc,
      docs: refreshed.docs,
      schema0020Applied: true,
      persistedToServer: true,
    },
    201
  );
}

export async function PATCH(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return withPrivateHeaders(authPrecheck.response);

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return withPrivateHeaders(parsedBody.response);

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body, request.nextUrl.searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return withPrivateHeaders(auth.response);

  const docId = trimText(body.id ?? body.docId ?? body.doc_id, 64);
  if (!UUID_RE.test(docId)) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'A valid document UUID is required.',
      },
      400
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Database service is temporarily unavailable.',
      },
      503
    );
  }

  const userId = authPrecheck.user.id;
  const { data: existingRaw, error: fetchErr } = await admin
    .from('odin_project_knowledge_docs')
    .select(
      'id, series_id, user_id, doc_kind, title, content_markdown, is_pinned, sha256_hash, created_at, updated_at'
    )
    .eq('id', docId)
    .eq('user_id', userId)
    .eq('series_id', seriesId)
    .maybeSingle();

  if (fetchErr) {
    if (isMissingSchemaError(fetchErr)) {
      return jsonDocs({
        ok: true,
        docs: [],
        schema0020Applied: false,
        persistedToServer: false,
      });
    }
    console.warn('[api/forge/odin/project-docs] PATCH lookup warning:', fetchErr.message);
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Unable to load project vault document right now.',
      },
      500
    );
  }

  const existing = normalizeDocRow(existingRaw, userId, seriesId);
  if (!existing) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Project vault document not found.',
      },
      404
    );
  }

  let nextDocKind = existing.doc_kind;
  if (body.doc_kind !== undefined || body.docKind !== undefined) {
    const candidateKind = trimText(body.doc_kind ?? body.docKind, 40) as OdinProjectDocKind;
    if (!VALID_DOC_KINDS.has(candidateKind)) {
      return jsonDocs(
        {
          ok: false,
          docs: [],
          schema0020Applied: true,
          error:
            'doc_kind must be lore_bible, style_mandate, episode_outline, client_oathring_rules, or production_notes.',
        },
        400
      );
    }
    nextDocKind = candidateKind;
  }

  const candidateTitle = body.title !== undefined ? body.title : existing.title;
  const candidateContent =
    body.content_markdown !== undefined
      ? body.content_markdown
      : body.contentMarkdown !== undefined
        ? body.contentMarkdown
        : existing.content_markdown;

  const fieldCheck = sanitizeDocFields(candidateTitle, candidateContent);
  if (!fieldCheck.ok) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: fieldCheck.error,
      },
      400
    );
  }

  const nextPinned =
    typeof body.is_pinned === 'boolean'
      ? body.is_pinned
      : typeof body.isPinned === 'boolean'
        ? body.isPinned
        : existing.is_pinned;

  const textChanged =
    fieldCheck.title !== existing.title ||
    fieldCheck.contentMarkdown !== existing.content_markdown;
  const sha256Hash = computeProjectDocHash(
    nextDocKind,
    fieldCheck.title,
    fieldCheck.contentMarkdown
  );

  const updatePayload: Record<string, unknown> = {
    doc_kind: nextDocKind,
    title: fieldCheck.title,
    content_markdown: fieldCheck.contentMarkdown,
    is_pinned: nextPinned,
    sha256_hash: sha256Hash,
    updated_at: new Date().toISOString(),
  };

  if (textChanged) {
    const embeddingKey = resolveOptionalEmbeddingKey(request);
    const embeddingVec = embeddingKey
      ? await generateOdinEmbedding768(
          `${fieldCheck.title}\n${fieldCheck.contentMarkdown.slice(0, 2000)}`,
          embeddingKey
        )
      : null;
    const embeddingLiteral = formatPgVector(embeddingVec);
    if (embeddingLiteral) {
      updatePayload.embedding = embeddingLiteral;
    }
  }

  const { data: updatedRaw, error: updateErr } = await admin
    .from('odin_project_knowledge_docs')
    .update(updatePayload)
    .eq('id', docId)
    .eq('user_id', userId)
    .eq('series_id', seriesId)
    .select(
      'id, series_id, user_id, doc_kind, title, content_markdown, is_pinned, sha256_hash, created_at, updated_at'
    )
    .single();

  if (updateErr) {
    if (isMissingSchemaError(updateErr)) {
      return jsonDocs({
        ok: true,
        docs: [],
        schema0020Applied: false,
        persistedToServer: false,
      });
    }
    if (updateErr.code === '23505') {
      return jsonDocs(
        {
          ok: false,
          docs: [],
          schema0020Applied: true,
          error: 'An identical document already exists in this project vault.',
        },
        409
      );
    }
    console.warn('[api/forge/odin/project-docs] PATCH update warning:', updateErr.message);
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Unable to update project vault document right now.',
      },
      500
    );
  }

  const doc = normalizeDocRow(updatedRaw, userId, seriesId);
  const refreshed = await listScopedProjectDocs(admin, userId, seriesId);

  return jsonDocs({
    ok: true,
    doc,
    docs: refreshed.docs,
    schema0020Applied: true,
    persistedToServer: true,
  });
}

export async function DELETE(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return withPrivateHeaders(authPrecheck.response);

  const parsedBody = await parseJsonBodyObject(request, true);
  if (!parsedBody.ok) return withPrivateHeaders(parsedBody.response);

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body, request.nextUrl.searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return withPrivateHeaders(auth.response);

  const docId = trimText(
    request.nextUrl.searchParams.get('docId') ??
      request.nextUrl.searchParams.get('id') ??
      body.id ??
      body.docId ??
      body.doc_id,
    64
  );
  if (!UUID_RE.test(docId)) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'A valid document UUID is required.',
      },
      400
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Database service is temporarily unavailable.',
      },
      503
    );
  }

  const userId = authPrecheck.user.id;
  const { error: deleteErr } = await admin
    .from('odin_project_knowledge_docs')
    .delete()
    .eq('id', docId)
    .eq('user_id', userId)
    .eq('series_id', seriesId);

  if (deleteErr) {
    if (isMissingSchemaError(deleteErr)) {
      return jsonDocs({
        ok: true,
        docs: [],
        schema0020Applied: false,
        persistedToServer: false,
      });
    }
    console.warn('[api/forge/odin/project-docs] DELETE warning:', deleteErr.message);
    return jsonDocs(
      {
        ok: false,
        docs: [],
        schema0020Applied: true,
        error: 'Unable to delete project vault document right now.',
      },
      500
    );
  }

  const refreshed = await listScopedProjectDocs(admin, userId, seriesId);

  return jsonDocs({
    ok: true,
    docs: refreshed.docs,
    schema0020Applied: refreshed.schema0020Applied,
    persistedToServer: refreshed.schema0020Applied,
  });
}
