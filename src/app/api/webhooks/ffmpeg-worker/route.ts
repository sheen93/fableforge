import { NextRequest, NextResponse } from 'next/server';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import {
  FFMPEG_JOB_ID_RE,
  isBlockedHostnameOrIp,
  resolveFfmpegWorkerConfig,
  verifyFfmpegWorkerSignature,
  type AssembleJobStatus,
} from '@/lib/forge/ffmpeg-worker-protocol';
import { isRecord } from '@/lib/forge/ownership';
import {
  releaseSparkHoldRpc,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_STATUSES = new Set<AssembleJobStatus>([
  'queued',
  'processing',
  'succeeded',
  'failed',
]);
const SHA256_RE = /^[0-9a-f]{64}$/i;
const ENV_NAME_SCRUB_RE =
  /\b(?:FFMPEG_WORKER_URL|FFMPEG_WORKER_SECRET|BIFROST_[A-Z0-9_]+|SUPABASE_[A-Z0-9_]+)\b/g;

function sanitizeWorkerError(raw: string, workerSecret: string): string {
  return redactSecrets(raw, [workerSecret])
    .replace(ENV_NAME_SCRUB_RE, '[redacted]')
    .trim()
    .slice(0, 360);
}

function sanitizeDownloadUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (isBlockedHostnameOrIp(parsed.hostname)) return null;
    return parsed.toString();
  } catch (err) {
    console.warn('[api/webhooks/ffmpeg-worker] invalid download URL:', err);
    return null;
  }
}

function normalizeSha256(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  return SHA256_RE.test(clean) ? clean : null;
}

function normalizeNonNegativeNumber(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export async function POST(request: NextRequest) {
  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch (err) {
    console.warn('[api/webhooks/ffmpeg-worker] unable to read request body:', err);
    return NextResponse.json(
      { ok: false, error: 'Unable to read webhook request body.' },
      { status: 400 }
    );
  }

  const tsHdr = request.headers.get('x-ff-timestamp');
  const sigHdr = request.headers.get('x-ff-signature');

  const workerConfig = resolveFfmpegWorkerConfig();
  if (!workerConfig.workerSecret) {
    return NextResponse.json(
      { ok: false, error: 'Webhook verification is not configured.' },
      { status: 503 }
    );
  }

  const isValid = verifyFfmpegWorkerSignature(
    rawBody,
    tsHdr,
    sigHdr,
    workerConfig.workerSecret
  );
  if (!isValid) {
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook signature.' },
      { status: 401 }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody) as unknown;
  } catch (err) {
    console.warn('[api/webhooks/ffmpeg-worker] invalid JSON payload:', err);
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
  if (!FFMPEG_JOB_ID_RE.test(jobId)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid render job identifier.' },
      { status: 400 }
    );
  }

  const rawStatus =
    typeof parsed.status === 'string' ? parsed.status.trim().toLowerCase() : '';
  if (!VALID_STATUSES.has(rawStatus as AssembleJobStatus)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid render job status.' },
      { status: 400 }
    );
  }
  const incomingStatus = rawStatus as AssembleJobStatus;

  const stage =
    typeof parsed.stage === 'string' && parsed.stage.trim()
      ? parsed.stage.trim().slice(0, 80)
      : null;
  const rawProgress = Number(parsed.progressPct ?? parsed.progress_pct);
  const progressPct =
    incomingStatus === 'succeeded'
      ? 100
      : Number.isFinite(rawProgress)
        ? Math.max(0, Math.min(100, Math.round(rawProgress)))
        : null;
  const downloadUrl = sanitizeDownloadUrl(parsed.downloadUrl ?? parsed.download_url);
  const masterSha256 = normalizeSha256(
    parsed.sha256 ?? parsed.masterSha256 ?? parsed.master_sha256
  );
  const durationRaw = normalizeNonNegativeNumber(
    parsed.durationSeconds ?? parsed.duration_seconds
  );
  const durationSeconds = durationRaw !== null ? Number(durationRaw.toFixed(2)) : null;
  const fileSizeRaw = normalizeNonNegativeNumber(
    parsed.fileSizeBytes ?? parsed.file_size_bytes
  );
  const fileSizeBytes = fileSizeRaw !== null ? Math.trunc(fileSizeRaw) : null;
  const expiresAt =
    typeof (parsed.expiresAt ?? parsed.expires_at) === 'string' &&
    String(parsed.expiresAt ?? parsed.expires_at).trim()
      ? String(parsed.expiresAt ?? parsed.expires_at).trim().slice(0, 64)
      : null;
  const rawErrorMsg =
    typeof (parsed.errorMessage ?? parsed.error_message ?? parsed.error) === 'string'
      ? String(parsed.errorMessage ?? parsed.error_message ?? parsed.error)
      : '';
  const errorMessage = rawErrorMsg.trim()
    ? sanitizeWorkerError(rawErrorMsg, workerConfig.workerSecret)
    : null;

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: 'Database service unavailable.' },
      { status: 503 }
    );
  }

  const { data: existingRow, error: lookupErr } = await admin
    .from('forge_episode_renders')
    .select('id, job_id, spark_hold_id, status')
    .eq('job_id', jobId)
    .maybeSingle();

  if (lookupErr) {
    if (isMissingSchemaError(lookupErr)) {
      return NextResponse.json({ ok: true, schema0014Applied: false });
    }
    console.warn('[api/webhooks/ffmpeg-worker] render lookup failed:', lookupErr.message);
    return NextResponse.json(
      { ok: false, error: 'Failed to look up render job.' },
      { status: 500 }
    );
  }

  if (!existingRow || !isRecord(existingRow)) {
    return NextResponse.json({ ok: true });
  }

  const currentStatus =
    typeof existingRow.status === 'string' ? existingRow.status.trim().toLowerCase() : '';
  const holdId =
    typeof existingRow.spark_hold_id === 'string' && existingRow.spark_hold_id.trim()
      ? existingRow.spark_hold_id.trim()
      : null;

  // Prevent out-of-order or conflicting callbacks from mutating a terminal state
  const isAlreadyTerminal = currentStatus === 'succeeded' || currentStatus === 'failed';

  if (!isAlreadyTerminal) {
    const updatePatch: Record<string, unknown> = {
      status: incomingStatus,
      updated_at: new Date().toISOString(),
    };
    if (stage !== null) updatePatch.stage = stage;
    if (progressPct !== null) updatePatch.progress_pct = progressPct;
    if (downloadUrl !== null) updatePatch.download_url = downloadUrl;
    if (masterSha256 !== null) updatePatch.master_sha256 = masterSha256;
    if (durationSeconds !== null) updatePatch.duration_seconds = durationSeconds;
    if (fileSizeBytes !== null) updatePatch.file_size_bytes = fileSizeBytes;
    if (expiresAt !== null) updatePatch.expires_at = expiresAt;
    if (errorMessage !== null) updatePatch.error_message = errorMessage;

    const { error: updateErr } = await admin
      .from('forge_episode_renders')
      .update(updatePatch)
      .eq('job_id', jobId);

    if (updateErr && !isMissingSchemaError(updateErr)) {
      console.warn('[api/webhooks/ffmpeg-worker] render update failed:', updateErr.message);
      return NextResponse.json(
        { ok: false, error: 'Failed to persist render job update.' },
        { status: 500 }
      );
    }
  }

  if (holdId && incomingStatus === 'succeeded' && currentStatus !== 'failed') {
    await settleSparkHoldRpc(holdId, null, admin);
  } else if (holdId && incomingStatus === 'failed' && currentStatus !== 'succeeded') {
    await releaseSparkHoldRpc(holdId, 'ffmpeg_worker_failed', admin);
  }

  return NextResponse.json({ ok: true });
}
