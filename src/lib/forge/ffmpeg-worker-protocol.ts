/**
 * Server-only Cloud Run FFmpeg worker HMAC-SHA256 signing, verification,
 * scoped Gemini clip-proxy tokens, and public-HTTPS SSRF origin guards.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  calculateEpisodeAssembleSparkCost,
  extractMasterSha256Entries,
  mapLookIdToWorkerLut,
  mapRoomToneIdToWorkerPreset,
  MIGRATION_0014_SQL,
  resolveWorkerLookMapping,
  shouldEnableWorkerGrain,
  upsertMasterSha256InNotes,
  type AssembleAspectRatio,
  type AssembleJobStatus,
  type AssembleResolution,
  type AssembleWorkerEpisodePayload,
  type AssembleWorkerShotPayload,
  type EpisodeRenderJobSummary,
  type LockedMasterSha256Entry,
  type WorkerAudioPolicy,
  type WorkerImpactFlashPayload,
  type WorkerLookMapping,
  type WorkerLutPreset,
  type WorkerRoomTonePreset,
  type WorkerSilenceWindowPayload,
  type WorkerSpotFoleyCuePayload,
} from '@/lib/forge/ffmpeg-worker-pricing';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/ffmpeg-worker-protocol.ts is server-only and must never be imported into client components.'
  );
}

export {
  calculateEpisodeAssembleSparkCost,
  extractMasterSha256Entries,
  mapLookIdToWorkerLut,
  mapRoomToneIdToWorkerPreset,
  MIGRATION_0014_SQL,
  resolveWorkerLookMapping,
  shouldEnableWorkerGrain,
  upsertMasterSha256InNotes,
  type AssembleAspectRatio,
  type AssembleJobStatus,
  type AssembleResolution,
  type AssembleWorkerEpisodePayload,
  type AssembleWorkerShotPayload,
  type EpisodeRenderJobSummary,
  type LockedMasterSha256Entry,
  type WorkerAudioPolicy,
  type WorkerImpactFlashPayload,
  type WorkerLookMapping,
  type WorkerLutPreset,
  type WorkerRoomTonePreset,
  type WorkerSilenceWindowPayload,
  type WorkerSpotFoleyCuePayload,
};

export const FFMPEG_JOB_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const UUID_TOKEN_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_SIG_RE = /^[0-9a-f]{64}$/i;

function timingSafeHexMatch(expectedHex: string, candidateHex: string | null | undefined): boolean {
  if (!candidateHex || typeof candidateHex !== 'string') {
    return false;
  }
  const cleanCandidate = candidateHex.trim().toLowerCase();
  if (!HEX_SIG_RE.test(cleanCandidate) || !HEX_SIG_RE.test(expectedHex)) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const candidateBuf = Buffer.from(cleanCandidate, 'hex');
  if (expectedBuf.byteLength !== candidateBuf.byteLength) {
    return false;
  }
  return timingSafeEqual(expectedBuf, candidateBuf);
}

export function isBlockedHostnameOrIp(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  // Decimal or hex IP obfuscation checks
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  // IPv4-mapped IPv6
  if (host.startsWith('::ffff:')) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  return false;
}

export function signFfmpegWorkerPayload(
  payloadOrJobId: string,
  secret: string,
  timestampSec?: number
): { timestamp: string; signature: string } {
  const ts =
    typeof timestampSec === 'number' && Number.isFinite(timestampSec)
      ? Math.trunc(timestampSec)
      : Math.floor(Date.now() / 1000);
  const timestamp = String(ts);
  const signature = createHmac('sha256', secret.trim())
    .update(`${timestamp}.${payloadOrJobId}`, 'utf8')
    .digest('hex');
  return { timestamp, signature };
}

export function verifyFfmpegWorkerSignature(
  payloadOrJobId: string,
  timestampHdr: string | null | undefined,
  sigHdr: string | null | undefined,
  secret: string,
  toleranceSec = 300,
  nowSec?: number
): boolean {
  const trimmedSecret = secret.trim();
  const trimmedTs = typeof timestampHdr === 'string' ? timestampHdr.trim() : '';
  if (!trimmedSecret || !/^\d+$/.test(trimmedTs)) {
    return false;
  }
  const ts = Number.parseInt(trimmedTs, 10);
  if (!Number.isFinite(ts) || ts <= 0) {
    return false;
  }
  const currentSec =
    typeof nowSec === 'number' && Number.isFinite(nowSec)
      ? Math.trunc(nowSec)
      : Math.floor(Date.now() / 1000);
  if (Math.abs(currentSec - ts) > Math.max(0, toleranceSec)) {
    return false;
  }
  const expectedHex = createHmac('sha256', trimmedSecret)
    .update(`${trimmedTs}.${payloadOrJobId}`, 'utf8')
    .digest('hex');
  return timingSafeHexMatch(expectedHex, sigHdr);
}

export function signScopedClipProxyToken(
  params: { takeId: string; jobId: string; expiresAtSec: number },
  secret: string
): string {
  const msg = `ff-clip-proxy-v1:${params.takeId.trim().toLowerCase()}:${params.jobId.trim()}:${Math.trunc(params.expiresAtSec)}`;
  return createHmac('sha256', secret.trim()).update(msg, 'utf8').digest('hex');
}

export function verifyScopedClipProxyToken(
  params: { takeId: string; jobId: string; expiresAtSec: number; sig: string | null | undefined },
  secret: string,
  nowSec?: number
): boolean {
  const trimmedSecret = secret.trim();
  const takeId = params.takeId.trim().toLowerCase();
  const jobId = params.jobId.trim();
  const exp = Math.trunc(params.expiresAtSec);
  if (
    !trimmedSecret ||
    !UUID_TOKEN_RE.test(takeId) ||
    !FFMPEG_JOB_ID_RE.test(jobId) ||
    !Number.isFinite(exp) ||
    exp <= 0
  ) {
    return false;
  }
  const currentSec =
    typeof nowSec === 'number' && Number.isFinite(nowSec)
      ? Math.trunc(nowSec)
      : Math.floor(Date.now() / 1000);
  if (currentSec > exp) {
    return false;
  }
  const expectedHex = signScopedClipProxyToken({ takeId, jobId, expiresAtSec: exp }, trimmedSecret);
  return timingSafeHexMatch(expectedHex, params.sig);
}

export interface FallbackRenderHoldPayload {
  jobId: string;
  userId: string;
  holdId: string;
  creditsHeld: number;
  expiresAtSec: number;
}

export function signFallbackRenderHoldToken(
  params: FallbackRenderHoldPayload,
  secret: string
): string {
  const bodyObj = {
    j: params.jobId.trim(),
    u: params.userId.trim().toLowerCase(),
    h: params.holdId.trim().toLowerCase(),
    c: Math.max(0, Math.trunc(params.creditsHeld)),
    e: Math.trunc(params.expiresAtSec),
  };
  const payloadB64 = Buffer.from(JSON.stringify(bodyObj), 'utf8').toString('base64url');
  const sigHex = createHmac('sha256', secret.trim())
    .update(`ff-render-hold-v1:${payloadB64}`, 'utf8')
    .digest('hex');
  return `${payloadB64}.${sigHex}`;
}

export function verifyFallbackRenderHoldToken(
  token: string | null | undefined,
  expectedJobId: string,
  expectedUserId: string,
  secret: string,
  nowSec?: number
): FallbackRenderHoldPayload | null {
  if (!token || typeof token !== 'string' || !secret.trim()) {
    return null;
  }
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigHex] = parts;
  if (!payloadB64 || !sigHex) return null;

  const expectedSig = createHmac('sha256', secret.trim())
    .update(`ff-render-hold-v1:${payloadB64}`, 'utf8')
    .digest('hex');
  if (!timingSafeHexMatch(expectedSig, sigHex)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      j?: unknown;
      u?: unknown;
      h?: unknown;
      c?: unknown;
      e?: unknown;
    };
    const jobId = typeof parsed.j === 'string' ? parsed.j.trim() : '';
    const userId = typeof parsed.u === 'string' ? parsed.u.trim().toLowerCase() : '';
    const holdId = typeof parsed.h === 'string' ? parsed.h.trim().toLowerCase() : '';
    const creditsHeld = typeof parsed.c === 'number' ? Math.trunc(parsed.c) : -1;
    const expiresAtSec = typeof parsed.e === 'number' ? Math.trunc(parsed.e) : 0;

    const currentSec =
      typeof nowSec === 'number' && Number.isFinite(nowSec)
        ? Math.trunc(nowSec)
        : Math.floor(Date.now() / 1000);

    if (
      jobId !== expectedJobId.trim() ||
      userId !== expectedUserId.trim().toLowerCase() ||
      !UUID_TOKEN_RE.test(holdId) ||
      creditsHeld < 0 ||
      expiresAtSec <= currentSec
    ) {
      return null;
    }

    return { jobId, userId, holdId, creditsHeld, expiresAtSec };
  } catch (err) {
    console.warn('[ffmpeg-worker-protocol] invalid fallback render token payload:', err);
    return null;
  }
}

export function resolvePublicHttpsBaseUrl(
  envSiteUrl?: string | null,
  vercelProdUrl?: string | null
): string | null {
  const candidates = [envSiteUrl, vercelProdUrl];
  for (const raw of candidates) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:') continue;
      if (parsed.username || parsed.password) continue;
      if (isBlockedHostnameOrIp(parsed.hostname)) continue;
      return parsed.origin;
    } catch (err) {
      console.warn('[ffmpeg-worker-protocol] invalid public HTTPS base URL candidate:', err);
      continue;
    }
  }
  return null;
}

export function resolveFfmpegWorkerConfig(): {
  configured: boolean;
  workerUrl: string | null;
  workerSecret: string | null;
} {
  const rawUrl = process.env.FFMPEG_WORKER_URL?.trim() ?? '';
  const rawSecret = process.env.FFMPEG_WORKER_SECRET?.trim() ?? '';
  if (!rawUrl || rawSecret.length < 16) {
    return { configured: false, workerUrl: null, workerSecret: null };
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return { configured: false, workerUrl: null, workerSecret: null };
    }
    if (isBlockedHostnameOrIp(parsed.hostname)) {
      return { configured: false, workerUrl: null, workerSecret: null };
    }
    return {
      configured: true,
      workerUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
      workerSecret: rawSecret,
    };
  } catch (err) {
    console.warn('[ffmpeg-worker-protocol] invalid worker endpoint configuration:', err);
    return { configured: false, workerUrl: null, workerSecret: null };
  }
}
