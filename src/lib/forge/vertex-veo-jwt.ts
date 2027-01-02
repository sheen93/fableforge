/**
 * Server-only, zero-SDK Google Cloud Vertex AI Veo 3.1 Lite JWT & REST adapter.
 * Uses native `node:crypto` RS256 signing + `fetch` against allowlisted Google endpoints.
 */
import { createHash, createSign } from 'node:crypto';
import { redactSecrets, validateAllowedMediaDownloadUrl, validateAllowedUpstreamUrl } from '@/lib/forge/byok-crypto';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import type { AspectRatio } from '@/lib/types/database.types';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/vertex-veo-jwt.ts is server-only and must never be imported into client components.'
  );
}

const VERTEX_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const VERTEX_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const VERTEX_VEO_LITE_MODEL = 'veo-3.1-lite-generate-001';
const TOKEN_CACHE_TTL_MS = 50 * 60 * 1000; // 50 minutes (tokens expire at 60m)
const TOKEN_CACHE_MAX_SIZE = 32;
const MAX_SA_JSON_CHARS = 32_768;
const MAX_FRAME_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_DOWNLOAD_BYTES = 157_286_400; // 150 MB

const LOCATION_RE = /^[a-z0-9-]+$/;
const PROJECT_ID_RE = /^[a-z][a-z0-9-]{2,62}$/i;
const OPERATION_NAME_RE = /^projects\/[a-z0-9-]+\/locations\/[a-z0-9-]+\/publishers\/google\/models\/[a-z0-9._-]+\/operations\/[a-z0-9._-]+$/i;

export interface ParsedGcpServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  location: string;
}

export interface VertexAccessTokenResult {
  ok: true;
  accessToken: string;
  expiresAtMs: number;
  cacheHit: boolean;
}

export interface VertexAccessTokenError {
  ok: false;
  status: number;
  error: string;
}

export interface VertexVeoSubmitParams {
  sa: ParsedGcpServiceAccount;
  prompt: string;
  aspectRatio: AspectRatio | '16:9' | '9:16';
  resolution?: '720p' | '1080p' | string;
  durationSeconds: number;
  generateAudio: boolean;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
}

export type VertexVeoSubmitResult =
  | {
      ok: true;
      operationName: string;
      normalizedDurationSeconds: 4 | 6 | 8;
      normalizedResolution: '720p' | '1080p';
      normalizedAspectRatio: '16:9' | '9:16';
      estimatedCostUsd: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export type VertexVeoPollResult =
  | {
      kind: 'running';
    }
  | {
      kind: 'succeeded';
      bytesBase64Encoded: string | null;
      mimeType: string;
      gcsUri: string | null;
      httpsUrl: string | null;
    }
  | {
      kind: 'failed';
      error: string;
      status?: number;
    };

interface CachedAccessToken {
  accessToken: string;
  expiresAtMs: number;
}

const accessTokenCache = new Map<string, CachedAccessToken>();

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractSafeErrorMessage(rawText: string, secrets: string[]): string {
  const trimmed = rawText.trim();
  if (!trimmed) return 'Vertex AI request failed.';
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (isPlainRecord(parsed)) {
      const errObj = isPlainRecord(parsed.error) ? parsed.error : null;
      const msg =
        (errObj && typeof errObj.message === 'string' ? errObj.message : null) ??
        (typeof parsed.error_description === 'string' ? parsed.error_description : null) ??
        (typeof parsed.message === 'string' ? parsed.message : null) ??
        (typeof parsed.error === 'string' ? parsed.error : null);
      if (msg) {
        return redactSecrets(msg, secrets).slice(0, 320);
      }
    }
  } catch (err) {
    void err;
  }
  return redactSecrets(trimmed, secrets).slice(0, 320);
}

export function parseGcpServiceAccountJson(
  rawJson: string,
  locationOverride?: string
): ParsedGcpServiceAccount {
  if (typeof rawJson !== 'string') {
    throw new Error('GCP Service Account JSON must be a string.');
  }
  const trimmed = rawJson.trim();
  if (!trimmed.startsWith('{') || trimmed.length > MAX_SA_JSON_CHARS) {
    throw new Error('Invalid GCP Service Account JSON payload.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch (err) {
    void err;
    throw new Error('GCP Service Account JSON could not be parsed.');
  }

  if (!isPlainRecord(parsed)) {
    throw new Error('GCP Service Account JSON must be a JSON object.');
  }

  const projectId =
    typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
  const clientEmail =
    typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const rawPrivateKey =
    typeof parsed.private_key === 'string' ? parsed.private_key : '';
  const privateKey = rawPrivateKey.replace(/\\n/g, '\n').trim();

  if (!projectId || !PROJECT_ID_RE.test(projectId)) {
    throw new Error('Service Account JSON is missing a valid project_id.');
  }
  if (!clientEmail || !clientEmail.includes('@') || /\s/.test(clientEmail)) {
    throw new Error('Service Account JSON is missing a valid client_email.');
  }
  if (
    !privateKey.includes('-----BEGIN') ||
    !privateKey.includes('PRIVATE KEY-----') ||
    !privateKey.includes('-----END')
  ) {
    throw new Error('Service Account JSON is missing a valid PEM private_key.');
  }

  const jsonLocation =
    typeof parsed.location === 'string' ? parsed.location.trim().toLowerCase() : '';
  const requestedLocation = (locationOverride ?? '').trim().toLowerCase();
  const location = requestedLocation || jsonLocation || 'us-central1';
  if (!LOCATION_RE.test(location)) {
    throw new Error('Vertex AI location must contain only lowercase letters, numbers, and hyphens.');
  }

  return {
    projectId,
    clientEmail,
    privateKey,
    location,
  };
}

export function signVertexServiceAccountJwtAssertion(params: {
  clientEmail: string;
  privateKey: string;
  nowSec?: number;
}): string {
  const nowSec =
    typeof params.nowSec === 'number' && Number.isFinite(params.nowSec)
      ? Math.floor(params.nowSec)
      : Math.floor(Date.now() / 1000);

  const header = { alg: 'RS256', typ: 'JWT' };
  const claimSet = {
    iss: params.clientEmail.trim(),
    scope: VERTEX_SCOPE,
    aud: VERTEX_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  };

  const encodedHeader = toBase64Url(JSON.stringify(header));
  const encodedClaims = toBase64Url(JSON.stringify(claimSet));
  const signingInput = `${encodedHeader}.${encodedClaims}`;

  const normalizedKey = params.privateKey.replace(/\\n/g, '\n').trim();
  const signer = createSign('RSA-SHA256');
  signer.update(signingInput, 'utf8');
  signer.end();
  const signature = signer.sign(normalizedKey);

  return `${signingInput}.${toBase64Url(signature)}`;
}

function buildTokenCacheKey(sa: ParsedGcpServiceAccount): string {
  return createHash('sha256')
    .update(`${sa.clientEmail}:${sa.projectId}`, 'utf8')
    .digest('hex');
}

export async function exchangeVertexAccessToken(
  sa: ParsedGcpServiceAccount
): Promise<VertexAccessTokenResult | VertexAccessTokenError> {
  const cacheKey = buildTokenCacheKey(sa);
  const nowMs = Date.now();
  const cached = accessTokenCache.get(cacheKey);
  if (cached && nowMs < cached.expiresAtMs - 30_000) {
    return {
      ok: true,
      accessToken: cached.accessToken,
      expiresAtMs: cached.expiresAtMs,
      cacheHit: true,
    };
  }

  let assertion: string;
  try {
    assertion = signVertexServiceAccountJwtAssertion({
      clientEmail: sa.clientEmail,
      privateKey: sa.privateKey,
    });
  } catch (err) {
    return {
      ok: false,
      status: 400,
      error: redactSecrets(
        err instanceof Error ? err.message : 'Unable to sign Vertex RS256 assertion.',
        [sa.privateKey]
      ),
    };
  }

  const tokenUrl = validateAllowedUpstreamUrl(VERTEX_TOKEN_URL);
  if (!tokenUrl) {
    return {
      ok: false,
      status: 400,
      error: 'OAuth token endpoint failed allowlist verification.',
    };
  }

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  }).toString();

  let response: Response;
  try {
    response = await fetch(tokenUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: redactSecrets(
        err instanceof Error ? err.message : 'Unable to reach Google OAuth token endpoint.',
        [sa.privateKey, assertion]
      ),
    };
  }

  if (!response.ok) {
    const rawErr = await response.text().catch(() => '');
    return {
      ok: false,
      status: response.status === 400 || response.status === 401 || response.status === 403 ? response.status : 502,
      error: extractSafeErrorMessage(rawErr, [sa.privateKey, assertion]),
    };
  }

  let json: unknown;
  try {
    json = (await response.json()) as unknown;
  } catch (err) {
    void err;
    return {
      ok: false,
      status: 502,
      error: 'Google OAuth token response was unreadable.',
    };
  }

  const token =
    isPlainRecord(json) && typeof json.access_token === 'string'
      ? json.access_token.trim()
      : '';
  if (!token) {
    return {
      ok: false,
      status: 502,
      error: 'Google OAuth response did not include an access token.',
    };
  }

  const expiresInSec =
    isPlainRecord(json) && typeof json.expires_in === 'number' && Number.isFinite(json.expires_in)
      ? Math.max(300, Math.min(3600, Math.floor(json.expires_in)))
      : 3600;
  const expiresAtMs = nowMs + Math.min(TOKEN_CACHE_TTL_MS, Math.max(60_000, expiresInSec * 1000 - 300_000));

  if (accessTokenCache.size >= TOKEN_CACHE_MAX_SIZE && !accessTokenCache.has(cacheKey)) {
    const oldestKey = accessTokenCache.keys().next().value;
    if (oldestKey !== undefined) {
      accessTokenCache.delete(oldestKey);
    }
  }
  accessTokenCache.set(cacheKey, { accessToken: token, expiresAtMs });

  return {
    ok: true,
    accessToken: token,
    expiresAtMs,
    cacheHit: false,
  };
}

function normalizeVertexDurationSeconds(raw: number): 4 | 6 | 8 {
  if (!Number.isFinite(raw) || raw <= 5) return 4;
  if (raw >= 7) return 8;
  return 6;
}

function normalizeVertexResolution(raw?: string): '720p' | '1080p' {
  return raw === '1080p' ? '1080p' : '720p';
}

function normalizeVertexAspectRatio(raw: AspectRatio | '16:9' | '9:16'): '16:9' | '9:16' {
  return raw === '9:16' ? '9:16' : '16:9';
}

function isSafePublicHttpsImageUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      isBlockedHostnameOrIp(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab][0-9a-f]?:/i.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch (err) {
    void err;
    return null;
  }
}

async function fetchFrameAsVertexInlineImage(
  rawUrl: string | null | undefined
): Promise<{ bytesBase64Encoded: string; mimeType: string } | null> {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const parsedUrl = isSafePublicHttpsImageUrl(trimmed);
  if (!parsedUrl) return null;

  try {
    const response = await fetch(parsedUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;

    const rawMime = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    const mimeType =
      rawMime === 'image/png' || rawMime === 'image/jpeg' || rawMime === 'image/webp'
        ? rawMime
        : 'image/png';

    const contentLength = Number(response.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_FRAME_IMAGE_BYTES) {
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
          if (total > MAX_FRAME_IMAGE_BYTES) {
            await reader.cancel();
            return null;
          }
          chunks.push(Buffer.from(value));
        }
      }
    } finally {
      reader.releaseLock();
    }

    if (total < 32) return null;
    return {
      bytesBase64Encoded: Buffer.concat(chunks, total).toString('base64'),
      mimeType,
    };
  } catch (err) {
    console.warn(
      '[vertex-veo-jwt] skipping unreachable frame reference:',
      err instanceof Error ? err.message : 'fetch error'
    );
    return null;
  }
}

export async function submitVertexVeoLitePrediction(
  params: VertexVeoSubmitParams
): Promise<VertexVeoSubmitResult> {
  const { sa } = params;
  if (!LOCATION_RE.test(sa.location)) {
    return { ok: false, status: 400, error: 'Invalid Vertex AI location identifier.' };
  }

  const endpointRaw = `https://${sa.location}-aiplatform.googleapis.com/v1/projects/${encodeURIComponent(sa.projectId)}/locations/${encodeURIComponent(sa.location)}/publishers/google/models/${VERTEX_VEO_LITE_MODEL}:predictLongRunning`;
  const endpoint = validateAllowedUpstreamUrl(endpointRaw);
  if (!endpoint) {
    return { ok: false, status: 400, error: 'Vertex AI endpoint failed allowlist verification.' };
  }

  const tokenRes = await exchangeVertexAccessToken(sa);
  if (!tokenRes.ok) {
    return { ok: false, status: tokenRes.status, error: tokenRes.error };
  }

  const durationSeconds = normalizeVertexDurationSeconds(params.durationSeconds);
  const resolution = normalizeVertexResolution(params.resolution);
  const aspectRatio = normalizeVertexAspectRatio(params.aspectRatio);

  const [firstFrame, lastFrame] = await Promise.all([
    fetchFrameAsVertexInlineImage(params.firstFrameUrl),
    fetchFrameAsVertexInlineImage(params.lastFrameUrl),
  ]);

  const instanceObj: Record<string, unknown> = {
    prompt: params.prompt.trim().slice(0, 4000),
  };
  if (firstFrame) {
    instanceObj.image = firstFrame;
  }
  if (lastFrame) {
    instanceObj.lastFrame = lastFrame;
  }

  const payload = {
    instances: [instanceObj],
    parameters: {
      aspectRatio,
      resolution,
      durationSeconds,
      sampleCount: 1,
      generateAudio: Boolean(params.generateAudio),
    },
  };

  let response: Response;
  try {
    response = await fetch(endpoint.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenRes.accessToken}`,
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: redactSecrets(
        err instanceof Error ? err.message : 'Unable to reach Vertex AI Veo endpoint.',
        [tokenRes.accessToken, sa.privateKey]
      ),
    };
  }

  if (!response.ok) {
    const rawErr = await response.text().catch(() => '');
    const status =
      response.status === 400 ||
      response.status === 401 ||
      response.status === 403 ||
      response.status === 404 ||
      response.status === 429
        ? response.status
        : 502;
    return {
      ok: false,
      status,
      error: extractSafeErrorMessage(rawErr, [tokenRes.accessToken, sa.privateKey]),
    };
  }

  let json: unknown;
  try {
    json = (await response.json()) as unknown;
  } catch (err) {
    void err;
    return {
      ok: false,
      status: 502,
      error: 'Vertex AI accepted the render request but returned unreadable JSON.',
    };
  }

  const operationName =
    isPlainRecord(json) && typeof json.name === 'string' ? json.name.trim() : '';
  if (!operationName) {
    return {
      ok: false,
      status: 502,
      error: 'Vertex AI did not return a trackable operation name.',
    };
  }

  const ratePerSec = params.generateAudio
    ? resolution === '1080p'
      ? 0.08
      : 0.05
    : resolution === '1080p'
      ? 0.05
      : 0.03;

  return {
    ok: true,
    operationName,
    normalizedDurationSeconds: durationSeconds,
    normalizedResolution: resolution,
    normalizedAspectRatio: aspectRatio,
    estimatedCostUsd: Number((ratePerSec * durationSeconds).toFixed(3)),
  };
}

function gcsUriToHttpsUrl(gcsUri: string): string | null {
  const trimmed = gcsUri.trim();
  const match = /^gs:\/\/([a-z0-9._-]+)\/(.+)$/i.exec(trimmed);
  if (!match) return null;
  const bucket = match[1];
  const encodedPath = match[2]
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `https://storage.googleapis.com/${bucket}/${encodedPath}`;
}

async function readCappedBuffer(response: Response, maxBytes: number): Promise<Buffer | null> {
  const rawLen = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(rawLen) && rawLen > maxBytes) return null;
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
        if (total > maxBytes) {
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

export async function pollVertexVeoLiteOperation(params: {
  sa: ParsedGcpServiceAccount;
  operationName: string;
}): Promise<VertexVeoPollResult> {
  const { sa } = params;
  const opName = params.operationName.trim();
  if (!opName || opName.includes('..') || !OPERATION_NAME_RE.test(opName)) {
    return {
      kind: 'failed',
      status: 400,
      error: 'Invalid Vertex AI operation identifier.',
    };
  }

  const endpointRaw = `https://${sa.location}-aiplatform.googleapis.com/v1/projects/${encodeURIComponent(sa.projectId)}/locations/${encodeURIComponent(sa.location)}/publishers/google/models/${VERTEX_VEO_LITE_MODEL}:fetchPredictOperation`;
  const endpoint = validateAllowedUpstreamUrl(endpointRaw);
  if (!endpoint) {
    return {
      kind: 'failed',
      status: 400,
      error: 'Vertex AI poll endpoint failed allowlist verification.',
    };
  }

  const tokenRes = await exchangeVertexAccessToken(sa);
  if (!tokenRes.ok) {
    return {
      kind: 'failed',
      status: tokenRes.status,
      error: tokenRes.error,
    };
  }

  let response: Response;
  try {
    response = await fetch(endpoint.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenRes.accessToken}`,
      },
      body: JSON.stringify({ operationName: opName }),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    console.warn(
      '[vertex-veo-jwt] poll network error:',
      redactSecrets(err instanceof Error ? err.message : 'network error', [tokenRes.accessToken, sa.privateKey])
    );
    return { kind: 'running' };
  }

  if (!response.ok) {
    const rawErr = await response.text().catch(() => '');
    return {
      kind: 'failed',
      status: response.status,
      error: extractSafeErrorMessage(rawErr, [tokenRes.accessToken, sa.privateKey]),
    };
  }

  let json: unknown;
  try {
    json = (await response.json()) as unknown;
  } catch (err) {
    void err;
    return { kind: 'running' };
  }

  if (!isPlainRecord(json)) {
    return { kind: 'running' };
  }

  if (json.done !== true) {
    return { kind: 'running' };
  }

  if (isPlainRecord(json.error)) {
    const msg =
      typeof json.error.message === 'string'
        ? json.error.message
        : 'Vertex AI Veo render failed.';
    return {
      kind: 'failed',
      error: redactSecrets(msg, [tokenRes.accessToken, sa.privateKey]).slice(0, 360),
    };
  }

  const responseObj = isPlainRecord(json.response) ? json.response : null;
  const videos =
    responseObj && Array.isArray(responseObj.videos)
      ? responseObj.videos
      : responseObj && Array.isArray(responseObj.predictions)
        ? responseObj.predictions
        : [];
  const firstVideo = isPlainRecord(videos[0]) ? videos[0] : null;
  if (!firstVideo) {
    return {
      kind: 'failed',
      error: 'Vertex AI operation completed without returning a video output.',
    };
  }

  const mimeType =
    typeof firstVideo.mimeType === 'string' && firstVideo.mimeType.trim().startsWith('video/')
      ? firstVideo.mimeType.split(';')[0]!.trim().toLowerCase()
      : 'video/mp4';

  const inlineB64 =
    typeof firstVideo.bytesBase64Encoded === 'string' && firstVideo.bytesBase64Encoded.trim()
      ? firstVideo.bytesBase64Encoded.trim()
      : null;
  if (inlineB64) {
    return {
      kind: 'succeeded',
      bytesBase64Encoded: inlineB64,
      mimeType,
      gcsUri: null,
      httpsUrl: null,
    };
  }

  const rawGcsUri =
    typeof firstVideo.gcsUri === 'string' && firstVideo.gcsUri.trim()
      ? firstVideo.gcsUri.trim()
      : null;
  const rawUri =
    typeof firstVideo.uri === 'string' && firstVideo.uri.trim()
      ? firstVideo.uri.trim()
      : null;

  const candidateHttps =
    (rawGcsUri ? gcsUriToHttpsUrl(rawGcsUri) : null) ?? rawUri;
  if (!candidateHttps) {
    return {
      kind: 'failed',
      error: 'Vertex AI completed without inline video bytes or a downloadable storage URI.',
    };
  }

  const validatedUrl = validateAllowedMediaDownloadUrl(candidateHttps);
  if (!validatedUrl) {
    return {
      kind: 'failed',
      error: 'Vertex AI output video URI failed Heimdall allowlist verification.',
    };
  }

  try {
    const dlRes = await fetch(validatedUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${tokenRes.accessToken}`,
      },
      signal: AbortSignal.timeout(25_000),
    });
    if (dlRes.ok) {
      const buf = await readCappedBuffer(dlRes, MAX_VIDEO_DOWNLOAD_BYTES);
      if (buf) {
        return {
          kind: 'succeeded',
          bytesBase64Encoded: buf.toString('base64'),
          mimeType:
            dlRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() || mimeType,
          gcsUri: rawGcsUri,
          httpsUrl: validatedUrl.toString(),
        };
      }
    }
  } catch (err) {
    console.warn(
      '[vertex-veo-jwt] GCS video fetch fallback warning:',
      redactSecrets(err instanceof Error ? err.message : 'download error', [tokenRes.accessToken, sa.privateKey])
    );
  }

  return {
    kind: 'succeeded',
    bytesBase64Encoded: null,
    mimeType,
    gcsUri: rawGcsUri,
    httpsUrl: validatedUrl.toString(),
  };
}
