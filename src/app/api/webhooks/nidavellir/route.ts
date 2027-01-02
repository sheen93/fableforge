/**
 * Nidavellir self-hosted serverless GPU callback webhook.
 * Strictly reads raw bytes and verifies HMAC-SHA256 replay-windowed signature BEFORE JSON.parse().
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import { isRecord, UUID_RE } from '@/lib/forge/ownership';
import { headR2VaultObject, isValidPrivateVaultObjectKey } from '@/lib/forge/r2-vault-sigv4';
import {
  releaseSparkHoldRpc,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEX64_RE = /^[0-9a-f]{64}$/i;
const DEFAULT_MAX_SKEW_SEC = 300;

export interface VerifyNidavellirSignatureParams {
  rawBody: string;
  timestampHeader: string | null | undefined;
  signatureHeader: string | null | undefined;
  secret: string;
  nowSec?: number;
  maxSkewSec?: number;
}

export function verifyNidavellirWebhookSignature(
  params: VerifyNidavellirSignatureParams
): boolean {
  const { rawBody, timestampHeader, signatureHeader, secret } = params;
  if (
    typeof rawBody !== 'string' ||
    typeof timestampHeader !== 'string' ||
    typeof signatureHeader !== 'string' ||
    typeof secret !== 'string'
  ) {
    return false;
  }

  const trimmedSecret = secret.trim();
  const trimmedTs = timestampHeader.trim();
  const trimmedSig = signatureHeader.trim();
  if (!trimmedSecret || !trimmedTs || !trimmedSig) {
    return false;
  }
  if (!/^\d+$/.test(trimmedTs)) {
    return false;
  }

  const tsSec = Number(trimmedTs);
  if (!Number.isSafeInteger(tsSec) || tsSec <= 0) {
    return false;
  }

  const nowSec =
    typeof params.nowSec === 'number' && Number.isFinite(params.nowSec)
      ? Math.floor(params.nowSec)
      : Math.floor(Date.now() / 1000);
  const maxSkewSec =
    typeof params.maxSkewSec === 'number' && Number.isFinite(params.maxSkewSec)
      ? Math.max(1, Math.floor(params.maxSkewSec))
      : DEFAULT_MAX_SKEW_SEC;

  if (Math.abs(nowSec - tsSec) > maxSkewSec) {
    return false;
  }

  const match = /^sha256=([0-9a-f]{64})$/i.exec(trimmedSig);
  if (!match || !HEX64_RE.test(match[1])) {
    return false;
  }

  const expectedHex = createHmac('sha256', trimmedSecret)
    .update(`${trimmedTs}.${rawBody}`, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const candidateBuf = Buffer.from(match[1].toLowerCase(), 'hex');
  if (expectedBuf.byteLength !== candidateBuf.byteLength) {
    return false;
  }

  return timingSafeEqual(expectedBuf, candidateBuf);
}

export async function POST(request: NextRequest) {
  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch (err) {
    console.warn('[api/webhooks/nidavellir] unable to read raw body:', err);
    return NextResponse.json(
      { ok: false, error: 'Unable to read webhook request body.' },
      { status: 400 }
    );
  }

  const webhookSecret = (process.env.NIDAVELLIR_WEBHOOK_SECRET ?? '').trim();

  const timestampHeader =
    request.headers.get('x-nidavellir-timestamp') ??
    request.headers.get('x-ff-timestamp');
  const signatureHeader =
    request.headers.get('x-nidavellir-signature') ??
    request.headers.get('x-ff-signature');

  const validSignature = verifyNidavellirWebhookSignature({
    rawBody,
    timestampHeader,
    signatureHeader,
    secret: webhookSecret,
  });
  if (!validSignature) {
    return NextResponse.json(
      { ok: false, error: 'Invalid or stale webhook signature.' },
      { status: 401 }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody) as unknown;
  } catch (err) {
    console.warn('[api/webhooks/nidavellir] invalid JSON body:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook JSON payload.' },
      { status: 400 }
    );
  }

  if (!isRecord(parsed)) {
    return NextResponse.json(
      { ok: false, error: 'Webhook payload must be a JSON object.' },
      { status: 400 }
    );
  }

  const jobId = typeof parsed.jobId === 'string' ? parsed.jobId.trim() : '';
  const outputTakeId =
    typeof parsed.outputTakeId === 'string' ? parsed.outputTakeId.trim() : '';
  const status = typeof parsed.status === 'string' ? parsed.status.trim().toLowerCase() : '';
  const outputR2Key =
    typeof parsed.outputR2Key === 'string' ? parsed.outputR2Key.trim() : '';
  const actualCostRaw =
    typeof parsed.actualCostUsd === 'number'
      ? parsed.actualCostUsd
      : Number(parsed.actualCostUsd);
  const actualCostUsd =
    Number.isFinite(actualCostRaw) && actualCostRaw >= 0
      ? Number(actualCostRaw.toFixed(5))
      : null;
  const rawError =
    typeof parsed.errorMessage === 'string'
      ? parsed.errorMessage
      : typeof parsed.error === 'string'
        ? parsed.error
        : '';

  if (status !== 'completed' && status !== 'failed') {
    return NextResponse.json(
      { ok: false, error: 'Webhook status must be completed or failed.' },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: 'Database service unavailable.' },
      { status: 503 }
    );
  }

  let jobRow: Record<string, unknown> | null = null;
  if (jobId && UUID_RE.test(jobId)) {
    const { data, error } = await admin
      .from('nidavellir_render_jobs')
      .select('*')
      .eq('id', jobId)
      .maybeSingle();
    if (!error && isRecord(data)) {
      jobRow = data;
    } else if (error && !isMissingSchemaError(error) && !isMissingColumnError(error)) {
      console.warn('[api/webhooks/nidavellir] job lookup warning:', error.message);
    }
  }

  const resolvedTakeId =
    outputTakeId && UUID_RE.test(outputTakeId)
      ? outputTakeId
      : jobRow && typeof jobRow.output_take_id === 'string' && UUID_RE.test(jobRow.output_take_id)
        ? jobRow.output_take_id
        : '';
  const resolvedR2Key =
    outputR2Key ||
    (jobRow && typeof jobRow.output_r2_key === 'string' ? jobRow.output_r2_key.trim() : '');
  let sparkHoldId =
    jobRow && typeof jobRow.spark_hold_id === 'string' && UUID_RE.test(jobRow.spark_hold_id)
      ? jobRow.spark_hold_id
      : '';

  if (!sparkHoldId && resolvedTakeId) {
    const { data: takeProbe, error: probeErr } = await admin
      .from('forge_shot_takes')
      .select('spark_hold_id')
      .eq('id', resolvedTakeId)
      .maybeSingle();
    if (!probeErr && isRecord(takeProbe) && typeof takeProbe.spark_hold_id === 'string') {
      sparkHoldId = takeProbe.spark_hold_id;
    }
  }

  const now = new Date().toISOString();

  if (status === 'completed') {
    if (!resolvedR2Key || !isValidPrivateVaultObjectKey(resolvedR2Key)) {
      return NextResponse.json(
        { ok: false, error: 'Completed webhook is missing a valid output R2 object key.' },
        { status: 400 }
      );
    }

    const head = await headR2VaultObject(resolvedR2Key);
    if (!head.exists || !head.ok || (head.contentLength ?? 0) < 1) {
      return NextResponse.json(
        { ok: false, error: 'Completed output object was not found in the R2 Shot Vault.' },
        { status: 409 }
      );
    }

    if (resolvedTakeId) {
      const updatePayload = {
        status: 'succeeded',
        r2_object_key: resolvedR2Key,
        r2_size_bytes: head.contentLength,
        r2_synced_at: now,
        storage_status: 'r2_synced',
        error_message: null,
        updated_at: now,
      };
      const { error: takeErr } = await admin
        .from('forge_shot_takes')
        .update(updatePayload)
        .eq('id', resolvedTakeId);

      if (takeErr && isMissingColumnError(takeErr)) {
        const { error: fallbackTakeErr } = await admin
          .from('forge_shot_takes')
          .update({
            status: 'succeeded',
            error_message: null,
            updated_at: now,
          })
          .eq('id', resolvedTakeId);
        if (fallbackTakeErr && !isMissingSchemaError(fallbackTakeErr)) {
          console.warn('[api/webhooks/nidavellir] fallback take update warning:', fallbackTakeErr.message);
        }
      } else if (takeErr && !isMissingSchemaError(takeErr)) {
        console.warn('[api/webhooks/nidavellir] take update warning:', takeErr.message);
      }
    }

    if (jobRow && typeof jobRow.id === 'string') {
      const { error: jobErr } = await admin
        .from('nidavellir_render_jobs')
        .update({
          status: 'completed',
          output_r2_key: resolvedR2Key,
          ...(actualCostUsd !== null ? { actual_cost_usd: actualCostUsd } : {}),
          completed_at: now,
          updated_at: now,
        })
        .eq('id', jobRow.id);
      if (jobErr && !isMissingSchemaError(jobErr) && !isMissingColumnError(jobErr)) {
        console.warn('[api/webhooks/nidavellir] job update warning:', jobErr.message);
      }
    }

    if (sparkHoldId) {
      const settleRes = await settleSparkHoldRpc(
        sparkHoldId,
        resolvedTakeId || null,
        admin
      );
      if (!settleRes.ok) {
        console.warn('[api/webhooks/nidavellir] Spark settle warning:', settleRes.errorCode ?? 'unknown');
      }
    }

    return NextResponse.json({ ok: true, status: 'completed' });
  }

  // status === 'failed'
  const safeError = redactSecrets(rawError || 'Nidavellir GPU pass failed.', [webhookSecret]).slice(
    0,
    360
  );

  if (resolvedTakeId) {
    const { error: takeErr } = await admin
      .from('forge_shot_takes')
      .update({
        status: 'failed',
        error_message: safeError,
        updated_at: now,
      })
      .eq('id', resolvedTakeId);
    if (takeErr && !isMissingSchemaError(takeErr)) {
      console.warn('[api/webhooks/nidavellir] failed take update warning:', takeErr.message);
    }
  }

  if (jobRow && typeof jobRow.id === 'string') {
    const { error: jobErr } = await admin
      .from('nidavellir_render_jobs')
      .update({
        status: 'failed',
        error_message: safeError,
        ...(actualCostUsd !== null ? { actual_cost_usd: actualCostUsd } : {}),
        completed_at: now,
        updated_at: now,
      })
      .eq('id', jobRow.id);
    if (jobErr && !isMissingSchemaError(jobErr) && !isMissingColumnError(jobErr)) {
      console.warn('[api/webhooks/nidavellir] failed job update warning:', jobErr.message);
    }
  }

  if (sparkHoldId) {
    const releaseRes = await releaseSparkHoldRpc(
      sparkHoldId,
      'nidavellir_pass_failed',
      admin
    );
    if (!releaseRes.ok) {
      console.warn('[api/webhooks/nidavellir] Spark release warning:', releaseRes.errorCode ?? 'unknown');
    }
  }

  return NextResponse.json({ ok: true, status: 'failed' });
}
