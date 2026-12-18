import type { SupabaseClient, User } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { detectComfyApiNodeBindings } from '@/lib/forge/comfy-bridge-protocol';
import {
  isRecord,
  optionalText,
  parseJsonBodyObject,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type {
  ComfyNodeBindings,
  ComfyWorkflowKind,
  ComfyWorkflowTemplate,
} from '@/lib/types/phase7-comfy-xray.types';

const VALID_WORKFLOW_KINDS = new Set<ComfyWorkflowKind>([
  'txt2img_keyframe',
  'img2vid_motion',
  'custom_api_graph',
]);

const MAX_REQUEST_BYTES = 512 * 1024;
const MAX_GRAPH_BYTES = 400 * 1024;
const MAX_WORKFLOWS_PER_USER = 50;

type AuthResult =
  | { ok: true; supabase: SupabaseClient; user: User }
  | { ok: false; response: NextResponse };

async function requireAuthenticatedUser(): Promise<AuthResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      ),
    };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: 'Authentication required.' },
          { status: 401 }
        ),
      };
    }

    return { ok: true, supabase, user };
  } catch (err) {
    console.warn('[api/maker/comfy-workflows] auth check failed:', err);
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      ),
    };
  }
}

function sanitizeNodeBindings(
  rawBindings: unknown,
  apiGraph: Record<string, unknown>,
  detected: ComfyNodeBindings
): ComfyNodeBindings {
  if (!isRecord(rawBindings)) {
    return detected;
  }

  const pickNodeId = (candidate: unknown, fallback: string | null): string | null => {
    if (candidate === null) return null;
    if (typeof candidate !== 'string') return fallback;
    const trimmed = candidate.trim().slice(0, 64);
    if (!trimmed) return null;
    return Object.prototype.hasOwnProperty.call(apiGraph, trimmed) ? trimmed : fallback;
  };

  return {
    positiveNodeId: pickNodeId(rawBindings.positiveNodeId, detected.positiveNodeId),
    negativeNodeId: pickNodeId(rawBindings.negativeNodeId, detected.negativeNodeId),
    samplerNodeId: pickNodeId(rawBindings.samplerNodeId, detected.samplerNodeId),
    latentNodeId: pickNodeId(rawBindings.latentNodeId, detected.latentNodeId),
    checkpointNodeId: pickNodeId(rawBindings.checkpointNodeId, detected.checkpointNodeId),
    saveNodeId: pickNodeId(rawBindings.saveNodeId, detected.saveNodeId),
    isUiOnlyGraph: detected.isUiOnlyGraph,
  };
}

function normalizeWorkflowRow(raw: unknown): ComfyWorkflowTemplate | null {
  if (!isRecord(raw)) return null;
  const id = trimText(raw.id, 64);
  const name = trimText(raw.name, 120);
  if (!id || !name) return null;

  const rawKind = trimText(raw.workflow_kind, 40) as ComfyWorkflowKind;
  const workflowKind: ComfyWorkflowKind = VALID_WORKFLOW_KINDS.has(rawKind)
    ? rawKind
    : 'custom_api_graph';

  const apiGraphJson = isRecord(raw.api_graph_json) ? raw.api_graph_json : {};
  const detected = detectComfyApiNodeBindings(apiGraphJson);
  const nodeBindings = sanitizeNodeBindings(raw.node_bindings, apiGraphJson, detected);
  const now = new Date().toISOString();

  return {
    id,
    name,
    workflow_kind: workflowKind,
    description: trimText(raw.description, 1000),
    api_graph_json: apiGraphJson,
    node_bindings: nodeBindings,
    preferred_checkpoint: optionalText(raw.preferred_checkpoint, 200),
    gpu_label: optionalText(raw.gpu_label, 120),
    created_at: trimText(raw.created_at, 64) || now,
    updated_at: trimText(raw.updated_at, 64) || now,
  };
}

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from('maker_comfy_workflows')
    .select('*')
    .eq('user_id', auth.user.id)
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        workflows: [] as ComfyWorkflowTemplate[],
        schema0007Applied: false,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(error, 'Unable to load ComfyUI workflows.') },
      { status: 400 }
    );
  }

  const workflows = (data ?? [])
    .map((row) => normalizeWorkflowRow(row))
    .filter((wf): wf is ComfyWorkflowTemplate => wf !== null);

  return NextResponse.json({
    workflows,
    schema0007Applied: true,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const rawContentLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(rawContentLength) && rawContentLength > MAX_REQUEST_BYTES) {
    return NextResponse.json(
      { error: 'Workflow payload exceeds the 512 KB size limit.' },
      { status: 413 }
    );
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch (err) {
    console.warn('[api/maker/comfy-workflows POST] failed reading request body:', err);
    return NextResponse.json(
      { error: 'Unable to read request body.' },
      { status: 400 }
    );
  }

  if (new TextEncoder().encode(rawText).length > MAX_REQUEST_BYTES) {
    return NextResponse.json(
      { error: 'Workflow payload exceeds the 512 KB size limit.' },
      { status: 413 }
    );
  }

  if (!rawText.trim()) {
    return NextResponse.json(
      { error: 'JSON request body is required.' },
      { status: 400 }
    );
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawText);
  } catch (err) {
    console.warn('[api/maker/comfy-workflows POST] invalid JSON:', err);
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  if (!isRecord(parsedUnknown)) {
    return NextResponse.json(
      { error: 'Request body must be a JSON object.' },
      { status: 400 }
    );
  }

  const body = parsedUnknown;
  const name = trimText(body.name, 120);
  if (!name) {
    return NextResponse.json(
      { error: 'Workflow name is required.' },
      { status: 400 }
    );
  }

  const rawKindInput = trimText(body.workflow_kind ?? body.workflowKind, 40);
  const workflowKind: ComfyWorkflowKind = rawKindInput
    ? (rawKindInput as ComfyWorkflowKind)
    : 'txt2img_keyframe';

  if (!VALID_WORKFLOW_KINDS.has(workflowKind)) {
    return NextResponse.json(
      {
        error:
          'workflow_kind must be one of txt2img_keyframe, img2vid_motion, or custom_api_graph.',
      },
      { status: 400 }
    );
  }

  const description = trimText(body.description, 1000);
  const rawApiGraph = body.api_graph_json ?? body.apiGraphJson;
  if (!isRecord(rawApiGraph)) {
    return NextResponse.json(
      { error: 'api_graph_json must be a ComfyUI API workflow JSON object.' },
      { status: 400 }
    );
  }

  const graphBytes = new TextEncoder().encode(JSON.stringify(rawApiGraph)).length;
  if (graphBytes > MAX_GRAPH_BYTES) {
    return NextResponse.json(
      { error: 'api_graph_json exceeds the 400 KB limit.' },
      { status: 400 }
    );
  }

  const detectedBindings = detectComfyApiNodeBindings(rawApiGraph);
  if (detectedBindings.isUiOnlyGraph || Boolean(detectedBindings.error)) {
    return NextResponse.json(
      {
        error:
          detectedBindings.error ??
          'Invalid ComfyUI API workflow graph. Export via Save (API Format) in ComfyUI.',
        nodeBindings: detectedBindings,
      },
      { status: 400 }
    );
  }

  const nodeBindings = sanitizeNodeBindings(
    body.node_bindings ?? body.nodeBindings,
    rawApiGraph,
    detectedBindings
  );

  const preferredCheckpoint = optionalText(
    body.preferred_checkpoint ?? body.preferredCheckpoint,
    200
  );
  const gpuLabel = optionalText(body.gpu_label ?? body.gpuLabel, 120);

  const rawId = trimText(body.id, 64);
  const validUuidId = UUID_RE.test(rawId) ? rawId : null;
  const now = new Date().toISOString();

  const syntheticWorkflow: ComfyWorkflowTemplate = {
    id: validUuidId ?? `local-wf-${crypto.randomUUID()}`,
    name,
    workflow_kind: workflowKind,
    description,
    api_graph_json: rawApiGraph,
    node_bindings: nodeBindings,
    preferred_checkpoint: preferredCheckpoint,
    gpu_label: gpuLabel,
    created_at: now,
    updated_at: now,
  };

  let existingOwned = false;
  if (validUuidId) {
    const { data: existingRow, error: lookupErr } = await auth.supabase
      .from('maker_comfy_workflows')
      .select('id')
      .eq('id', validUuidId)
      .eq('user_id', auth.user.id)
      .maybeSingle();

    if (lookupErr) {
      if (isMissingSchemaError(lookupErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0007Required: true,
          workflow: syntheticWorkflow,
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(lookupErr, 'Unable to verify existing workflow.') },
        { status: 400 }
      );
    }

    existingOwned = Boolean(existingRow);
  }

  if (existingOwned && validUuidId) {
    const { data: updatedRow, error: updateErr } = await auth.supabase
      .from('maker_comfy_workflows')
      .update({
        name,
        workflow_kind: workflowKind,
        description,
        api_graph_json: rawApiGraph,
        node_bindings: nodeBindings,
        preferred_checkpoint: preferredCheckpoint,
        gpu_label: gpuLabel,
        updated_at: now,
      })
      .eq('id', validUuidId)
      .eq('user_id', auth.user.id)
      .select('*')
      .single();

    if (updateErr) {
      if (isMissingSchemaError(updateErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0007Required: true,
          workflow: syntheticWorkflow,
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(updateErr, 'Unable to update workflow.') },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      migration0007Required: false,
      workflow: normalizeWorkflowRow(updatedRow) ?? syntheticWorkflow,
    });
  }

  const { count, error: countErr } = await auth.supabase
    .from('maker_comfy_workflows')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', auth.user.id);

  if (countErr) {
    if (isMissingSchemaError(countErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0007Required: true,
        workflow: syntheticWorkflow,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(countErr, 'Unable to inspect saved workflows.') },
      { status: 400 }
    );
  }

  if (typeof count === 'number' && count >= MAX_WORKFLOWS_PER_USER) {
    return NextResponse.json(
      {
        error: `Saved workflow limit (${MAX_WORKFLOWS_PER_USER}) reached. Delete an older workflow before saving a new one.`,
      },
      { status: 400 }
    );
  }

  const insertPayload = {
    ...(validUuidId ? { id: validUuidId } : {}),
    user_id: auth.user.id,
    name,
    workflow_kind: workflowKind,
    description,
    api_graph_json: rawApiGraph,
    node_bindings: nodeBindings,
    preferred_checkpoint: preferredCheckpoint,
    gpu_label: gpuLabel,
    updated_at: now,
  };

  const { data: insertedRow, error: insertErr } = await auth.supabase
    .from('maker_comfy_workflows')
    .insert(insertPayload)
    .select('*')
    .single();

  if (insertErr) {
    if (isMissingSchemaError(insertErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0007Required: true,
        workflow: syntheticWorkflow,
      });
    }
    if (insertErr.code === '23505') {
      return NextResponse.json(
        { error: 'A workflow with that ID already exists under another account.' },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(insertErr, 'Unable to save ComfyUI workflow.') },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0007Required: false,
      workflow: normalizeWorkflowRow(insertedRow) ?? syntheticWorkflow,
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const parsedBody = await parseJsonBodyObject(request, true);
  if (!parsedBody.ok) return parsedBody.response;

  const id = (
    request.nextUrl.searchParams.get('id') ??
    trimText(parsedBody.data.id, 64)
  ).trim();

  if (!id) {
    return NextResponse.json(
      { error: 'Workflow id query parameter is required.' },
      { status: 400 }
    );
  }

  if (!UUID_RE.test(id)) {
    const { error: probeErr } = await auth.supabase
      .from('maker_comfy_workflows')
      .select('id')
      .limit(1);

    if (probeErr && isMissingSchemaError(probeErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0007Required: true,
        deletedId: id,
      });
    }

    return NextResponse.json(
      { error: 'A valid workflow id UUID is required.' },
      { status: 400 }
    );
  }

  const { data: deletedRows, error: deleteErr } = await auth.supabase
    .from('maker_comfy_workflows')
    .delete()
    .eq('id', id)
    .eq('user_id', auth.user.id)
    .select('id');

  if (deleteErr) {
    if (isMissingSchemaError(deleteErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0007Required: true,
        deletedId: id,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(deleteErr, 'Unable to delete ComfyUI workflow.') },
      { status: 400 }
    );
  }

  if (!deletedRows || deletedRows.length === 0) {
    return NextResponse.json(
      { error: 'Workflow not found or you do not have permission to delete it.' },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0007Required: false,
    deletedId: id,
  });
}
