/**
 * Runware async video inference callback webhook.
 * Strictly reads raw bytes and verifies token/HMAC auth via timingSafeEqual BEFORE JSON.parse().
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { redactSecrets, validateAllowedMediaDownloadUrl } from '@/lib/forge/byok-crypto';
import { isRecord, UUID_RE } from '@/lib/forge/ownership';
import { R2_VAULT_MAX_VIDEO_BYTES, isAllowedR2VideoContentType } from '@/lib/forge/r2-vault-contract';
import { archiveTakeBinaryToR2Vault } from '@/lib/forge/r2-vault-service';
import { isR2VaultConfigured } from '@/lib/forge/r2-vault-sigv4';
import {
  releaseSparkHoldRpc,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEX64_RE = /^[0-9a-f]{64}$/i;

function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = createHash('sha256').update(a, 'utf8').digest();
  const digestB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(digestA, digestB);
}

export function verifyRunwareWebhookAuth(
  authorizationOrTokenHeader: string | null | undefined,
  rawBody: string,
  secret: string
): boolean {
  if (
    typeof authorizationOrTokenHeader !== 'string' ||
    typeof rawBody !== 'string' ||
    typeof secret !== 'string'
  ) {
    return false;
  }
  const cleanSecret = secret.trim();
  const cleanHeader = authorizationOrTokenHeader.trim();
  if (!cleanSecret || !cleanHeader) {
    return false;
  }

  const shaMatch = /^sha256=([0-9a-f]{64})$/i.exec(cleanHeader);
  if (shaMatch && HEX64_RE.test(shaMatch[1])) {
    const expectedHex = createHmac('sha256', cleanSecret)
      .update(rawBody, 'utf8')
      .digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const candidateBuf = Buffer.from(shaMatch[1].toLowerCase(), 'hex');
    return (
      expectedBuf.byteLength === candidateBuf.byteLength &&
      timingSafeEqual(expectedBuf, candidateBuf)
    );
  }

  const token = cleanHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return false;
  }
  return timingSafeStringEqual(token, cleanSecret);
}

async function readCappedVideoBytes(response: Response): Promise<Buffer | null> {
  const rawLen = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(rawLen) && rawLen > R2_VAULT_MAX_VIDEO_BYTES) {
    return null;
  }
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        total += value.byteLength;
        if (total > R2_VAULT_MAX_VIDEO_BYTES) {
          await reader.cancel();
          return null;
        }
        chunks.push(Buffer.from(value));
      }
    }
  } finally {
    reader.releaseLock();
  }
  return total > 0 ? Buffer.concat(chunks, total) : null;
}

export async function POST(request: NextRequest) {
  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch (err) {
    console.warn('[api/webhooks/runware] unable to read raw body:', err);
    return NextResponse.json(
      { ok: false, error: 'Unable to read webhook request body.' },
      { status: 400 }
    );
  }

  const webhookSecret = (process.env.RUNWARE_WEBHOOK_SECRET ?? '').trim();

  const authHeader =
    request.headers.get('x-runware-signature') ??
    request.headers.get('x-runware-webhook-token') ??
    request.headers.get('authorization');

  const isAuthorized = verifyRunwareWebhookAuth(authHeader, rawBody, webhookSecret);
  if (!isAuthorized) {
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook authentication.' },
      { status: 401 }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody) as unknown;
  } catch (err) {
    console.warn('[api/webhooks/runware] invalid JSON payload:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook JSON payload.' },
      { status: 400 }
    );
  }

  const items: unknown[] = isRecord(parsed) && Array.isArray(parsed.data)
    ? parsed.data
    : isRecord(parsed) && Array.isArray(parsed.errors)
      ? parsed.errors
      : Array.isArray(parsed)
        ? parsed
        : isRecord(parsed)
          ? [parsed]
          : [];

  if (items.length === 0) {
    return NextResponse.json({ ok: true, processed: 0 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: 'Database service unavailable.' },
      { status: 503 }
    );
  }

  let processed = 0;
  const now = new Date().toISOString();

  for (const item of items.slice(0, 12)) {
    if (!isRecord(item)) continue;
    const taskUUID =
      typeof item.taskUUID === 'string' && item.taskUUID.trim()
        ? item.taskUUID.trim()
        : '';
    if (!taskUUID || !UUID_RE.test(taskUUID)) continue;

    const { data: takeRows, error: takeErr } = await admin
      .from('forge_shot_takes')
      .select('id, series_id, shot_card_id, spark_hold_id, billing_mode, status, provider_meta')
      .eq('provider_job_id', taskUUID)
      .limit(1);

    let takeRow: Record<string, unknown> | null = null;
    if (takeErr && isMissingColumnError(takeErr)) {
      const fallback = await admin
        .from('forge_shot_takes')
        .select('id, series_id, shot_card_id, spark_hold_id, billing_mode, status')
        .eq('provider_job_id', taskUUID)
        .limit(1);
      if (!fallback.error && Array.isArray(fallback.data) && isRecord(fallback.data[0])) {
        takeRow = fallback.data[0];
      }
    } else if (!takeErr && Array.isArray(takeRows) && isRecord(takeRows[0])) {
      takeRow = takeRows[0];
    } else if (takeErr && !isMissingSchemaError(takeErr)) {
      console.warn('[api/webhooks/runware] take lookup warning:', takeErr.message);
    }

    if (!takeRow) continue;

    const takeId = typeof takeRow.id === 'string' ? takeRow.id : '';
    const seriesId = typeof takeRow.series_id === 'string' ? takeRow.series_id : '';
    const shotCardId = typeof takeRow.shot_card_id === 'string' ? takeRow.shot_card_id : '';
    const sparkHoldId =
      typeof takeRow.spark_hold_id === 'string' && UUID_RE.test(takeRow.spark_hold_id)
        ? takeRow.spark_hold_id
        : '';

    const rawError =
      typeof item.error === 'string'
        ? item.error
        : typeof item.message === 'string' && item.status === 'error'
          ? item.message
          : '';
    const videoUrlRaw =
      typeof item.videoURL === 'string'
        ? item.videoURL.trim()
        : typeof item.videoUrl === 'string'
          ? item.videoUrl.trim()
          : '';

    if (rawError || item.status === 'error' || item.status === 'failed') {
      const safeErr = redactSecrets(rawError || 'Runware render failed.', [webhookSecret]).slice(
        0,
        360
      );
      await admin
        .from('forge_shot_takes')
        .update({
          status: 'failed',
          error_message: safeErr,
          updated_at: now,
        })
        .eq('id', takeId);
      if (sparkHoldId) {
        await releaseSparkHoldRpc(sparkHoldId, 'runware_webhook_failed', admin);
      }
      processed += 1;
      continue;
    }

    if (!videoUrlRaw) continue;

    const validatedUrl = validateAllowedMediaDownloadUrl(videoUrlRaw);
    if (!validatedUrl) {
      await admin
        .from('forge_shot_takes')
        .update({
          status: 'failed',
          error_message: 'Runware completed with a video URL outside the allowed media hosts.',
          updated_at: now,
        })
        .eq('id', takeId);
      if (sparkHoldId) {
        await releaseSparkHoldRpc(sparkHoldId, 'runware_invalid_media_url', admin);
      }
      processed += 1;
      continue;
    }

    const previewExpiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const actualCost =
      typeof item.cost === 'number' && Number.isFinite(item.cost) && item.cost >= 0
        ? Number(item.cost.toFixed(5))
        : null;

    let archived = false;
    if (isR2VaultConfigured() && seriesId && UUID_RE.test(seriesId) && shotCardId && UUID_RE.test(shotCardId)) {
      try {
        const dlRes = await fetch(validatedUrl.toString(), {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(30_000),
        });
        if (dlRes.ok) {
          const bytes = await readCappedVideoBytes(dlRes);
          if (bytes) {
            const rawMime = dlRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
            const contentType = isAllowedR2VideoContentType(rawMime) ? rawMime : 'video/mp4';
            const archiveRes = await archiveTakeBinaryToR2Vault({
              db: admin,
              supabaseAdmin: admin,
              userId: '',
              seriesId,
              shotId: shotCardId,
              takeId,
              mp4Bytes: bytes,
              contentType,
              autoPruneOtherTakes: false,
            });
            archived = archiveRes.ok;
          }
        }
      } catch (err) {
        console.warn(
          '[api/webhooks/runware] non-fatal R2 archive warning:',
          redactSecrets(err instanceof Error ? err.message : 'download error', [webhookSecret])
        );
      }
    }

    const baseUpdate = {
      status: 'succeeded',
      preview_video_url: validatedUrl.toString(),
      preview_expires_at: previewExpiresAt,
      error_message: null,
      updated_at: now,
      ...(actualCost !== null ? { estimated_cost_usd: actualCost } : {}),
    };

    const existingMeta = isRecord(takeRow.provider_meta) ? takeRow.provider_meta : {};
    const { error: updErr } = await admin
      .from('forge_shot_takes')
      .update({
        ...baseUpdate,
        provider_meta: {
          ...existingMeta,
          ...(actualCost !== null ? { runwareActualCostUsd: actualCost } : {}),
          ...(archived ? { ingestedViaWebhook: true } : {}),
        },
      })
      .eq('id', takeId);

    if (updErr && isMissingColumnError(updErr)) {
      await admin.from('forge_shot_takes').update(baseUpdate).eq('id', takeId);
    }

    if (sparkHoldId) {
      await settleSparkHoldRpc(sparkHoldId, takeId, admin);
    }

    processed += 1;
  }

  return NextResponse.json({ ok: true, processed });
}
