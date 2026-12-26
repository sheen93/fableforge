import { NextRequest, NextResponse } from 'next/server';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import {
  FFMPEG_JOB_ID_RE,
  isBlockedHostnameOrIp,
  resolveFfmpegWorkerConfig,
  signFfmpegWorkerPayload,
  verifyFallbackRenderHoldToken,
  type AssembleJobStatus,
  type AssembleResolution,
  type EpisodeRenderJobSummary,
  type WorkerLutPreset,
  type WorkerRoomTonePreset,
} from '@/lib/forge/ffmpeg-worker-protocol';
import {
  authorizeForgeSeriesAccess,
  isRecord,
  requireAuthenticatedRequest,
} from '@/lib/forge/ownership';
import {
  releaseSparkHoldRpc,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_JOB_STATUSES = new Set<AssembleJobStatus>([
  'queued',
  'processing',
  'succeeded',
  'failed',
]);
const SHA256_RE = /^[0-9a-f]{64}$/i;
const ENV_NAME_SCRUB_RE =
  /\b(?:FFMPEG_WORKER_URL|FFMPEG_WORKER_SECRET|BIFROST_[A-Z0-9_]+|SUPABASE_[A-Z0-9_]+)\b/g;

function sanitizeWorkerError(raw: string, workerSecret: string | null): string {
  const redacted = redactSecrets(raw, workerSecret ? [workerSecret] : undefined);
  return redacted.replace(ENV_NAME_SCRUB_RE, '[redacted]').trim().slice(0, 360);
}

function sanitizeSafeDownloadUrl(raw: unknown): string | null {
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
    console.warn('[api/forge/finish/status] invalid download URL from worker:', err);
    return null;
  }
}

function normalizeStatus(raw: unknown, fallback: AssembleJobStatus): AssembleJobStatus {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (VALID_JOB_STATUSES.has(clean as AssembleJobStatus)) {
      return clean as AssembleJobStatus;
    }
  }
  return fallback;
}

function normalizeNumberOrNull(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normalizeProgress(raw: unknown, fallback: number, status: AssembleJobStatus): number {
  if (status === 'succeeded') return 100;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeSha256(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  return SHA256_RE.test(clean) ? clean : null;
}

function mapDbRowToSummary(
  row: Record<string, unknown>,
  fallbackToken?: string | null
): EpisodeRenderJobSummary {
  const nowIso = new Date().toISOString();
  const status = normalizeStatus(row.status, 'queued');
  const resolution: AssembleResolution = row.resolution === '1080p' ? '1080p' : '720p';
  const durationNum = normalizeNumberOrNull(row.duration_seconds);
  const fileSizeNum = normalizeNumberOrNull(row.file_size_bytes);

  return {
    jobId: typeof row.job_id === 'string' ? row.job_id : '',
    seriesId: typeof row.series_id === 'string' ? row.series_id : '',
    episodeNumber:
      typeof row.episode_number === 'number' && Number.isFinite(row.episode_number)
        ? Math.trunc(row.episode_number)
        : 1,
    aspectRatio: typeof row.aspect_ratio === 'string' ? row.aspect_ratio : '16:9',
    resolution,
    lutPreset:
      (typeof row.lut_preset === 'string' ? row.lut_preset : 'none') as WorkerLutPreset,
    roomTonePreset:
      (typeof row.room_tone_preset === 'string'
        ? row.room_tone_preset
        : 'none') as WorkerRoomTonePreset,
    shotCount:
      typeof row.shot_count === 'number' && Number.isFinite(row.shot_count)
        ? Math.trunc(row.shot_count)
        : 0,
    sparkCreditsCharged:
      typeof row.spark_credits_charged === 'number' &&
      Number.isFinite(row.spark_credits_charged)
        ? Math.trunc(row.spark_credits_charged)
        : 0,
    status,
    stage: typeof row.stage === 'string' && row.stage.trim() ? row.stage.trim() : null,
    progressPct: normalizeProgress(row.progress_pct, 0, status),
    downloadUrl: sanitizeSafeDownloadUrl(row.download_url),
    masterSha256: normalizeSha256(row.master_sha256),
    durationSeconds: durationNum !== null ? Number(durationNum.toFixed(2)) : null,
    fileSizeBytes: fileSizeNum !== null ? Math.trunc(fileSizeNum) : null,
    errorMessage:
      typeof row.error_message === 'string' && row.error_message.trim()
        ? row.error_message.trim()
        : null,
    expiresAt:
      typeof row.expires_at === 'string' && row.expires_at.trim()
        ? row.expires_at.trim()
        : null,
    createdAt:
      typeof row.created_at === 'string' && row.created_at.trim()
        ? row.created_at.trim()
        : nowIso,
    updatedAt:
      typeof row.updated_at === 'string' && row.updated_at.trim()
        ? row.updated_at.trim()
        : nowIso,
    ...(fallbackToken ? { fallbackToken } : {}),
  };
}

function parseEpisodeNumber(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n >= 1 && n <= 999 ? n : null;
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const params = request.nextUrl.searchParams;
  const jobId = (params.get('jobId') ?? '').trim();
  const seriesId = (params.get('seriesId') ?? params.get('series_id') ?? '').trim();
  const episodeNumberRaw = (
    params.get('episodeNumber') ??
    params.get('episode_number') ??
    ''
  ).trim();
  const fallbackToken = (params.get('fallbackToken') ?? '').trim() || null;

  const workerConfig = resolveFfmpegWorkerConfig();
  const admin = createAdminClient();

  let dbRow: Record<string, unknown> | null = null;
  let schema0014Applied = true;
  let holdId: string | null = null;
  let summary: EpisodeRenderJobSummary | null = null;

  if (!jobId) {
    if (!seriesId) {
      return NextResponse.json(
        { error: 'Either jobId or seriesId and episodeNumber are required.' },
        { status: 400 }
      );
    }

    const auth = await authorizeForgeSeriesAccess(seriesId);
    if (!auth.ok) return auth.response;

    const episodeNumber = parseEpisodeNumber(episodeNumberRaw);
    if (episodeNumber === null) {
      return NextResponse.json(
        { error: 'episodeNumber must be a whole number between 1 and 999.' },
        { status: 400 }
      );
    }

    const readClient = admin ?? auth.supabase;
    const { data, error } = await readClient
      .from('forge_episode_renders')
      .select('*')
      .eq('user_id', auth.user.id)
      .eq('series_id', auth.series.id)
      .eq('episode_number', episodeNumber)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) {
        return NextResponse.json({
          ok: true,
          render: null,
          schema0014Applied: false,
          walletUpdated: false,
        });
      }
      console.warn('[api/forge/finish/status] latest render lookup failed:', error.message);
      return NextResponse.json(
        { error: 'Unable to read episode render status.' },
        { status: 500 }
      );
    }

    if (!data || !isRecord(data)) {
      return NextResponse.json({
        ok: true,
        render: null,
        schema0014Applied: true,
        walletUpdated: false,
      });
    }

    dbRow = data;
    holdId =
      typeof dbRow.spark_hold_id === 'string' && dbRow.spark_hold_id.trim()
        ? dbRow.spark_hold_id.trim()
        : null;
    summary = mapDbRowToSummary(dbRow, null);
  } else {
    if (!FFMPEG_JOB_ID_RE.test(jobId)) {
      return NextResponse.json(
        { error: 'Invalid render job identifier.' },
        { status: 400 }
      );
    }

    const readClient = admin ?? authPrecheck.supabase;
    const { data, error } = await readClient
      .from('forge_episode_renders')
      .select('*')
      .eq('job_id', jobId)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) {
        schema0014Applied = false;
      } else {
        console.warn('[api/forge/finish/status] render job lookup failed:', error.message);
        return NextResponse.json(
          { error: 'Unable to read episode render status.' },
          { status: 500 }
        );
      }
    } else if (data && isRecord(data)) {
      const ownerId = typeof data.user_id === 'string' ? data.user_id.trim() : '';
      if (ownerId !== authPrecheck.user.id) {
        return NextResponse.json(
          { error: 'You do not have permission to view this render job.' },
          { status: 403 }
        );
      }
      dbRow = data;
      holdId =
        typeof dbRow.spark_hold_id === 'string' && dbRow.spark_hold_id.trim()
          ? dbRow.spark_hold_id.trim()
          : null;
      summary = mapDbRowToSummary(dbRow, null);
    }

    if (!summary) {
      const verified =
        workerConfig.workerSecret && fallbackToken
          ? verifyFallbackRenderHoldToken(
              fallbackToken,
              jobId,
              authPrecheck.user.id,
              workerConfig.workerSecret
            )
          : null;

      if (!verified) {
        return NextResponse.json(
          { error: 'Render job not found or access token is invalid.' },
          { status: 403 }
        );
      }

      holdId = verified.holdId;
      const nowIso = new Date().toISOString();
      summary = {
        jobId: verified.jobId,
        seriesId,
        episodeNumber: parseEpisodeNumber(episodeNumberRaw) ?? 1,
        aspectRatio: '16:9',
        resolution: '720p',
        lutPreset: 'none',
        roomTonePreset: 'none',
        shotCount: 0,
        sparkCreditsCharged: verified.creditsHeld,
        status: 'queued',
        stage: 'queued',
        progressPct: 5,
        downloadUrl: null,
        masterSha256: null,
        durationSeconds: null,
        fileSizeBytes: null,
        errorMessage: null,
        expiresAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        fallbackToken,
      };
    }
  }

  let walletUpdated = false;
  const activeJobId = summary.jobId;

  if (
    (summary.status === 'queued' || summary.status === 'processing') &&
    workerConfig.configured &&
    workerConfig.workerUrl &&
    workerConfig.workerSecret
  ) {
    const { timestamp, signature } = signFfmpegWorkerPayload(
      activeJobId,
      workerConfig.workerSecret
    );

    try {
      const pollRes = await fetch(
        `${workerConfig.workerUrl}/v1/jobs/${encodeURIComponent(activeJobId)}`,
        {
          method: 'GET',
          headers: {
            'X-FF-Timestamp': timestamp,
            'X-FF-Signature': signature,
          },
          signal: AbortSignal.timeout(10_000),
          redirect: 'error',
        }
      );

      if (pollRes.ok) {
        const rawText = await pollRes.text();
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(rawText) as unknown;
        } catch (parseErr) {
          console.warn(
            '[api/forge/finish/status] invalid JSON from worker poll:',
            redactSecrets(parseErr instanceof Error ? parseErr.message : 'parse error', [
              workerConfig.workerSecret,
            ])
          );
        }

        if (isRecord(parsed)) {
          const nextStatus = normalizeStatus(parsed.status, summary.status);
          const nextStage =
            typeof parsed.stage === 'string' && parsed.stage.trim()
              ? parsed.stage.trim().slice(0, 80)
              : summary.stage;
          const nextProgress = normalizeProgress(
            parsed.progressPct ?? parsed.progress_pct,
            summary.progressPct,
            nextStatus
          );
          const nextDownloadUrl =
            sanitizeSafeDownloadUrl(parsed.downloadUrl ?? parsed.download_url) ??
            summary.downloadUrl;
          const nextSha256 =
            normalizeSha256(parsed.sha256 ?? parsed.masterSha256 ?? parsed.master_sha256) ??
            summary.masterSha256;
          const nextDurationRaw = normalizeNumberOrNull(
            parsed.durationSeconds ?? parsed.duration_seconds
          );
          const nextDuration =
            nextDurationRaw !== null
              ? Number(nextDurationRaw.toFixed(2))
              : summary.durationSeconds;
          const nextFileSizeRaw = normalizeNumberOrNull(
            parsed.fileSizeBytes ?? parsed.file_size_bytes
          );
          const nextFileSize =
            nextFileSizeRaw !== null ? Math.trunc(nextFileSizeRaw) : summary.fileSizeBytes;
          const nextExpiresAt =
            typeof (parsed.expiresAt ?? parsed.expires_at) === 'string' &&
            String(parsed.expiresAt ?? parsed.expires_at).trim()
              ? String(parsed.expiresAt ?? parsed.expires_at).trim().slice(0, 64)
              : summary.expiresAt;
          const rawErrMsg =
            typeof (parsed.errorMessage ?? parsed.error_message ?? parsed.error) === 'string'
              ? String(parsed.errorMessage ?? parsed.error_message ?? parsed.error)
              : '';
          const nextErrorMessage = rawErrMsg.trim()
            ? sanitizeWorkerError(rawErrMsg, workerConfig.workerSecret)
            : summary.errorMessage;
          const updatedAtIso = new Date().toISOString();

          summary = {
            ...summary,
            status: nextStatus,
            stage: nextStage,
            progressPct: nextProgress,
            downloadUrl: nextDownloadUrl,
            masterSha256: nextSha256,
            durationSeconds: nextDuration,
            fileSizeBytes: nextFileSize,
            expiresAt: nextExpiresAt,
            errorMessage: nextErrorMessage,
            updatedAt: updatedAtIso,
          };

          if (dbRow && schema0014Applied && admin) {
            const { error: updateErr } = await admin
              .from('forge_episode_renders')
              .update({
                status: nextStatus,
                stage: nextStage,
                progress_pct: nextProgress,
                download_url: nextDownloadUrl,
                master_sha256: nextSha256,
                duration_seconds: nextDuration,
                file_size_bytes: nextFileSize,
                expires_at: nextExpiresAt,
                error_message: nextErrorMessage,
                updated_at: updatedAtIso,
              })
              .eq('job_id', activeJobId);

            if (updateErr && !isMissingSchemaError(updateErr)) {
              console.warn(
                '[api/forge/finish/status] failed persisting worker status:',
                updateErr.message
              );
            }
          }
        }
      } else {
        console.warn(
          '[api/forge/finish/status] worker poll returned non-OK status:',
          pollRes.status
        );
      }
    } catch (err) {
      console.warn(
        '[api/forge/finish/status] worker live-poll warning:',
        redactSecrets(err instanceof Error ? err.message : 'network error', [
          workerConfig.workerSecret,
        ])
      );
    }
  }

  if (holdId && summary.status === 'succeeded') {
    const settleRes = await settleSparkHoldRpc(holdId, null, admin);
    walletUpdated = settleRes.ok && !settleRes.alreadySettled;
  } else if (holdId && summary.status === 'failed') {
    const releaseRes = await releaseSparkHoldRpc(holdId, 'ffmpeg_worker_failed', admin);
    walletUpdated =
      releaseRes.ok && !releaseRes.alreadyReleased && !releaseRes.alreadySettled;
  }

  return NextResponse.json({
    ok: true,
    render: summary,
    schema0014Applied,
    walletUpdated,
  });
}
