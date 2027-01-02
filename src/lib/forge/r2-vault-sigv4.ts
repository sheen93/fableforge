import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  isAllowedR2VaultAssetContentType,
  isAllowedR2VideoContentType,
  R2_VAULT_DEFAULT_GET_TTL_SECONDS,
  R2_VAULT_DEFAULT_PUT_TTL_SECONDS,
  R2_VAULT_MAX_VIDEO_BYTES,
} from '@/lib/forge/r2-vault-contract';
import { validateAllowedMediaDownloadUrl } from '@/lib/forge/byok-crypto';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/r2-vault-sigv4.ts is server-only and must never be imported into client components.'
  );
}

const R2_REGION = 'auto';
const R2_SERVICE = 's3';
const DEFAULT_R2_BUCKET_NAME = 'fableforge-odin-vault';
const MAX_SIGNING_KEY_CACHE_SIZE = 16;
const MAX_PRESIGN_EXPIRES_SECONDS = 604_800; // 7 days (SigV4 maximum)
const DELETE_CHUNK_SIZE = 1_000;
const REQUEST_TIMEOUT_MS = 60_000;
const HEAD_TIMEOUT_MS = 15_000;

const UUID_LOWER_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TAKE_R2_KEY_RE =
  /^takes\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[a-zA-Z0-9_-]{8,80}\.(?:mp4|webm)$/;
const DRIVING_CLIP_R2_KEY_RE =
  /^driving-clips\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[a-zA-Z0-9_-]{6,80}\.(?:mp4|webm)$/;
const MASK_R2_KEY_RE =
  /^masks\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[a-zA-Z0-9_-]{6,80}\.png$/;
const STEM_R2_KEY_RE =
  /^stems\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[a-zA-Z0-9_-]{6,80}\.wav$/;
const MOTION_RIG_SHARED_KEY_RE =
  /^motion-rigs\/[a-z0-9_-]{3,80}\.mp4$/;
const MOTION_RIG_OWNED_KEY_RE =
  /^motion-rigs\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[a-zA-Z0-9_-]{6,80}\.mp4$/;
const ACCOUNT_ID_RE = /^[a-fA-F0-9]{16,64}$|^[a-zA-Z0-9-]{8,64}$/;
const BUCKET_NAME_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export interface R2VaultConfig {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface R2PresignGetOptions {
  responseContentDisposition?: string;
  now?: Date;
  config?: R2VaultConfig | null;
}

export interface R2PresignPutParams {
  objectKey: string;
  contentType?: string;
  expiresSeconds?: number;
  now?: Date;
  config?: R2VaultConfig | null;
}

export interface R2PutObjectParams {
  objectKey: string;
  body: Uint8Array | Buffer;
  contentType?: string;
  contentLength?: number;
  sha256Hex?: string;
  config?: R2VaultConfig | null;
}

export interface R2PutObjectResult {
  ok: boolean;
  status: number;
  etag: string | null;
  sha256Hex: string;
  sizeBytes: number;
  error?: string;
}

export interface R2HeadObjectResult {
  ok: boolean;
  exists: boolean;
  status: number;
  contentLength: number | null;
  contentType: string | null;
  etag: string | null;
  exceedsMaxSize: boolean;
  error?: string;
}

export interface R2MultiDeleteXmlBatch {
  xml: string;
  bodyBuffer: Buffer;
  contentMd5Base64: string;
  sha256Hex: string;
  keys: string[];
}

export interface R2DeleteObjectsResult {
  ok: boolean;
  deletedCount: number;
  deletedKeys: string[];
  failedKeys: string[];
  error?: string;
}

const signingKeyCache = new Map<string, Buffer>();

export function resolveR2VaultConfig(
  overrideConfig?: R2VaultConfig | null
): R2VaultConfig | null {
  if (overrideConfig !== undefined) {
    if (!overrideConfig) return null;
    const accountId = overrideConfig.accountId.trim();
    const bucketName = overrideConfig.bucketName.trim().toLowerCase();
    const accessKeyId = overrideConfig.accessKeyId.trim();
    const secretAccessKey = overrideConfig.secretAccessKey.trim();
    if (
      !accountId ||
      !ACCOUNT_ID_RE.test(accountId) ||
      !BUCKET_NAME_RE.test(bucketName) ||
      !accessKeyId ||
      !secretAccessKey
    ) {
      return null;
    }
    return { accountId, bucketName, accessKeyId, secretAccessKey };
  }

  const accountId = (
    process.env.R2_VAULT_ACCOUNT_ID ??
    process.env.R2_ACCOUNT_ID ??
    ''
  ).trim();
  const bucketName = (
    process.env.R2_VAULT_BUCKET_NAME ?? DEFAULT_R2_BUCKET_NAME
  )
    .trim()
    .toLowerCase();
  const accessKeyId = (process.env.R2_VAULT_ACCESS_KEY_ID ?? '').trim();
  const secretAccessKey = (process.env.R2_VAULT_SECRET_ACCESS_KEY ?? '').trim();

  if (
    !accountId ||
    !ACCOUNT_ID_RE.test(accountId) ||
    !BUCKET_NAME_RE.test(bucketName) ||
    !accessKeyId ||
    !secretAccessKey
  ) {
    return null;
  }

  return { accountId, bucketName, accessKeyId, secretAccessKey };
}

export function isR2VaultConfigured(
  overrideConfig?: R2VaultConfig | null
): boolean {
  return resolveR2VaultConfig(overrideConfig) !== null;
}

function getR2Host(config: R2VaultConfig): string {
  return `${config.accountId}.r2.cloudflarestorage.com`;
}

export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeCanonicalPath(rawPath: string): string {
  const trimmed = rawPath.replace(/^\/+/, '');
  if (!trimmed) return '';
  return trimmed
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function formatAmzDates(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString();
  // YYYY-MM-DDTHH:mm:ss.sssZ -> YYYYMMDDTHHMMSSZ
  const dateStamp = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}`;
  const timeStamp = `${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}`;
  return {
    dateStamp,
    amzDate: `${dateStamp}T${timeStamp}Z`,
  };
}

function sha256HexOf(input: string | Uint8Array | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

function hmacSha256(key: string | Buffer, message: string): Buffer {
  return createHmac('sha256', key).update(message, 'utf8').digest();
}

function deriveSigningKey(secretAccessKey: string, dateStamp: string): Buffer {
  const cacheKey = sha256HexOf(
    `${secretAccessKey}:${dateStamp}:${R2_REGION}:${R2_SERVICE}`
  );
  const cached = signingKeyCache.get(cacheKey);
  if (cached) return cached;

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, R2_REGION);
  const kService = hmacSha256(kRegion, R2_SERVICE);
  const kSigning = hmacSha256(kService, 'aws4_request');

  if (signingKeyCache.size >= MAX_SIGNING_KEY_CACHE_SIZE) {
    const oldestKey = signingKeyCache.keys().next().value;
    if (oldestKey !== undefined) {
      signingKeyCache.delete(oldestKey);
    }
  }
  signingKeyCache.set(cacheKey, kSigning);
  return kSigning;
}

function buildCanonicalQueryString(
  entries: ReadonlyArray<readonly [string, string]>
): string {
  return entries
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

function clampExpiresSeconds(raw: number, fallback: number): number {
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(MAX_PRESIGN_EXPIRES_SECONDS, Math.max(1, Math.floor(raw)));
}

function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function assertSafeObjectKeyPath(rawKey: string): string {
  const key = rawKey.trim();
  if (
    !key ||
    key.startsWith('/') ||
    key.includes('..') ||
    key.includes('\\') ||
    key.includes('//') ||
    /[\u0000-\u001f\u007f]/.test(key)
  ) {
    throw new Error('Invalid R2 object key path.');
  }
  return key;
}

/**
 * Generates canonical revisioned object key:
 * `takes/{seriesId}/{shotId}/{takeToken}-{revToken}.mp4`
 */
export function buildCanonicalTakeR2Key(params: {
  seriesId: string;
  shotId: string;
  takeId: string;
  revisionToken?: string | null;
  extension?: 'mp4' | 'webm';
}): string {
  const seriesId = params.seriesId.trim().toLowerCase();
  const shotId = params.shotId.trim().toLowerCase();
  if (!UUID_LOWER_RE.test(seriesId) || !UUID_LOWER_RE.test(shotId)) {
    throw new Error('Canonical R2 take key requires valid seriesId and shotId UUIDs.');
  }

  const rawTake = params.takeId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 48);
  const takeToken = rawTake.length >= 4 ? rawTake : `take${randomBytes(4).toString('hex')}`;

  const rawRev = (params.revisionToken ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 24);
  const revToken = rawRev.length >= 4 ? rawRev : randomBytes(4).toString('hex');

  const ext: 'mp4' | 'webm' = params.extension === 'webm' ? 'webm' : 'mp4';
  const stem = `${takeToken}-${revToken}`.slice(0, 80);
  const objectKey = `takes/${seriesId}/${shotId}/${stem}.${ext}`;
  if (!isValidOwnedTakeR2Key(objectKey, seriesId, shotId)) {
    throw new Error('Generated R2 take key failed strict ownership validation.');
  }
  return objectKey;
}

export type ScopedVaultAssetPrefix = 'driving-clips' | 'masks' | 'stems';

export function buildScopedVaultAssetR2Key(params: {
  prefix: ScopedVaultAssetPrefix;
  seriesId: string;
  shotId: string;
  token?: string | null;
  extension: 'mp4' | 'webm' | 'png' | 'wav';
}): string {
  const seriesId = params.seriesId.trim().toLowerCase();
  const shotId = params.shotId.trim().toLowerCase();
  if (!UUID_LOWER_RE.test(seriesId) || !UUID_LOWER_RE.test(shotId)) {
    throw new Error('Scoped R2 asset key requires valid seriesId and shotId UUIDs.');
  }

  const expectedExt =
    params.prefix === 'masks'
      ? 'png'
      : params.prefix === 'stems'
        ? 'wav'
        : params.extension === 'webm'
          ? 'webm'
          : 'mp4';

  const rawToken = (params.token ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 48);
  const safeToken = rawToken.length >= 6 ? rawToken : `${params.prefix.replace('-', '')}-${randomBytes(6).toString('hex')}`;
  const objectKey = `${params.prefix}/${seriesId}/${shotId}/${safeToken}.${expectedExt}`;
  if (!isValidOwnedVaultAssetR2Key(objectKey, seriesId, shotId)) {
    throw new Error('Generated scoped R2 asset key failed validation.');
  }
  return objectKey;
}

export function isValidOwnedVaultAssetR2Key(
  key: string | null | undefined,
  seriesId: string,
  shotId?: string | null
): boolean {
  if (typeof key !== 'string') return false;
  const trimmedKey = key.trim();
  if (!trimmedKey || trimmedKey !== key) return false;
  if (
    trimmedKey.includes('..') ||
    trimmedKey.includes('\\') ||
    trimmedKey.includes('//') ||
    /[\u0000-\u001f\u007f]/.test(trimmedKey)
  ) {
    return false;
  }

  const expectedSeries = seriesId.trim().toLowerCase();
  if (!UUID_LOWER_RE.test(expectedSeries)) return false;

  if (MOTION_RIG_SHARED_KEY_RE.test(trimmedKey)) {
    return true;
  }
  const ownedRigMatch = MOTION_RIG_OWNED_KEY_RE.exec(trimmedKey);
  if (ownedRigMatch) {
    return ownedRigMatch[1] === expectedSeries;
  }

  const match =
    TAKE_R2_KEY_RE.exec(trimmedKey) ??
    DRIVING_CLIP_R2_KEY_RE.exec(trimmedKey) ??
    MASK_R2_KEY_RE.exec(trimmedKey) ??
    STEM_R2_KEY_RE.exec(trimmedKey);

  if (!match) return false;
  if (match[1] !== expectedSeries) return false;

  if (shotId !== undefined && shotId !== null && shotId.trim() !== '') {
    const expectedShot = shotId.trim().toLowerCase();
    if (!UUID_LOWER_RE.test(expectedShot)) return false;
    if (match[2] !== expectedShot) return false;
  }

  return true;
}

export function isValidPrivateVaultObjectKey(key: string | null | undefined): boolean {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed || trimmed !== key) return false;
  if (
    trimmed.startsWith('/') ||
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes('//') ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return false;
  }
  return (
    TAKE_R2_KEY_RE.test(trimmed) ||
    DRIVING_CLIP_R2_KEY_RE.test(trimmed) ||
    MASK_R2_KEY_RE.test(trimmed) ||
    STEM_R2_KEY_RE.test(trimmed) ||
    MOTION_RIG_SHARED_KEY_RE.test(trimmed) ||
    MOTION_RIG_OWNED_KEY_RE.test(trimmed)
  );
}

/**
 * Resolves either a private R2 Shot Vault object key (`takes/...`, `driving-clips/...`,
 * `masks/...`, `motion-rigs/...`, `stems/...`) into a short-lived presigned HTTPS GET URL,
 * or validates a public HTTPS URL against Heimdall's SSRF allowlist.
 * Never logs signed URLs.
 */
export function resolveVaultOrHttpsAssetUrl(
  urlOrR2Key: string | null | undefined,
  ttlSeconds = 1800,
  options?: R2PresignGetOptions
): string | null {
  if (typeof urlOrR2Key !== 'string') return null;
  const trimmed = urlOrR2Key.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    const validated = validateAllowedMediaDownloadUrl(trimmed, {
      allowedR2AccountId: options?.config?.accountId ?? null,
    });
    return validated ? validated.toString() : null;
  }

  if (!isValidPrivateVaultObjectKey(trimmed)) {
    return null;
  }
  if (!isR2VaultConfigured(options?.config)) {
    return null;
  }

  try {
    return signR2VaultGetUrl(trimmed, clampExpiresSeconds(ttlSeconds, 1800), options);
  } catch (err) {
    void err;
    return null;
  }
}

/**
 * Strict ownership & traversal validator for R2 take object keys.
 */
export function isValidOwnedTakeR2Key(
  key: string | null | undefined,
  seriesId: string,
  shotId?: string | null
): boolean {
  if (typeof key !== 'string') return false;
  const trimmedKey = key.trim();
  if (!trimmedKey || trimmedKey !== key) return false;
  if (
    trimmedKey.includes('..') ||
    trimmedKey.includes('\\') ||
    trimmedKey.includes('//') ||
    /[\u0000-\u001f\u007f]/.test(trimmedKey)
  ) {
    return false;
  }

  const expectedSeries = seriesId.trim().toLowerCase();
  if (!UUID_LOWER_RE.test(expectedSeries)) return false;

  const match = TAKE_R2_KEY_RE.exec(trimmedKey);
  if (!match) return false;
  if (match[1] !== expectedSeries) return false;

  if (shotId !== undefined && shotId !== null && shotId.trim() !== '') {
    const expectedShot = shotId.trim().toLowerCase();
    if (!UUID_LOWER_RE.test(expectedShot)) return false;
    if (match[2] !== expectedShot) return false;
  }

  return true;
}

function buildPresignedUrl(params: {
  method: 'GET' | 'PUT';
  objectKey: string;
  expiresSeconds: number;
  extraQueryParams?: ReadonlyArray<readonly [string, string]>;
  extraSignedHeaders?: Record<string, string>;
  now?: Date;
  config?: R2VaultConfig | null;
}): string {
  const config = resolveR2VaultConfig(params.config);
  if (!config) {
    throw new Error('R2 Shot Vault is not configured on this environment.');
  }
  const safeKey = assertSafeObjectKeyPath(params.objectKey);
  const host = getR2Host(config);
  const canonicalUri = `/${encodeRfc3986(config.bucketName)}/${encodeCanonicalPath(safeKey)}`;
  const { amzDate, dateStamp } = formatAmzDates(params.now ?? new Date());
  const credentialScope = `${dateStamp}/${R2_REGION}/${R2_SERVICE}/aws4_request`;

  const signedHeaderMap = new Map<string, string>();
  signedHeaderMap.set('host', host);
  for (const [rawName, rawValue] of Object.entries(params.extraSignedHeaders ?? {})) {
    const headerName = rawName.trim().toLowerCase();
    const headerValue = rawValue.trim().replace(/\s+/g, ' ');
    if (!headerName || !headerValue) continue;
    if (/[\r\n\u0000]/.test(headerName) || /[\r\n\u0000]/.test(headerValue)) {
      throw new Error('Invalid header value for R2 presigned request.');
    }
    signedHeaderMap.set(headerName, headerValue);
  }

  const sortedHeaderNames = Array.from(signedHeaderMap.keys()).sort();
  const signedHeaders = sortedHeaderNames.join(';');
  const canonicalHeaders = sortedHeaderNames
    .map((name) => `${name}:${signedHeaderMap.get(name) ?? ''}\n`)
    .join('');

  const queryParams: Array<readonly [string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${config.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(params.expiresSeconds)],
    ['X-Amz-SignedHeaders', signedHeaders],
    ...(params.extraQueryParams ?? []),
  ];

  const canonicalQuery = buildCanonicalQueryString(queryParams);
  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256HexOf(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(config.secretAccessKey, dateStamp);
  const signature = createHmac('sha256', signingKey)
    .update(stringToSign, 'utf8')
    .digest('hex');

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export function signR2VaultGetUrl(
  objectKey: string,
  expiresSeconds = R2_VAULT_DEFAULT_GET_TTL_SECONDS,
  options?: R2PresignGetOptions
): string {
  const extraQueryParams: Array<readonly [string, string]> = [];
  const rawDisposition = options?.responseContentDisposition?.trim();
  if (rawDisposition && !/[\r\n\u0000]/.test(rawDisposition)) {
    extraQueryParams.push([
      'response-content-disposition',
      rawDisposition.slice(0, 240),
    ]);
  }

  return buildPresignedUrl({
    method: 'GET',
    objectKey,
    expiresSeconds: clampExpiresSeconds(
      expiresSeconds,
      R2_VAULT_DEFAULT_GET_TTL_SECONDS
    ),
    extraQueryParams,
    now: options?.now,
    config: options?.config,
  });
}

export function signR2VaultPutUrl(params: R2PresignPutParams): string {
  const contentType = (params.contentType ?? 'video/mp4').split(';')[0]?.trim().toLowerCase() ?? 'video/mp4';
  if (!isAllowedR2VideoContentType(contentType) && !isAllowedR2VaultAssetContentType(contentType)) {
    throw new Error('Unsupported MIME type for R2 Shot Vault upload.');
  }

  return buildPresignedUrl({
    method: 'PUT',
    objectKey: params.objectKey,
    expiresSeconds: clampExpiresSeconds(
      params.expiresSeconds ?? R2_VAULT_DEFAULT_PUT_TTL_SECONDS,
      R2_VAULT_DEFAULT_PUT_TTL_SECONDS
    ),
    extraSignedHeaders: {
      'content-type': contentType,
    },
    now: params.now,
    config: params.config,
  });
}

function buildSignedRequestHeaders(params: {
  method: 'PUT' | 'HEAD' | 'DELETE' | 'POST';
  canonicalUri: string;
  canonicalQuery: string;
  payloadHash: string;
  headers: Record<string, string>;
  now?: Date;
  config: R2VaultConfig;
}): Record<string, string> {
  const host = getR2Host(params.config);
  const { amzDate, dateStamp } = formatAmzDates(params.now ?? new Date());
  const credentialScope = `${dateStamp}/${R2_REGION}/${R2_SERVICE}/aws4_request`;

  const normalizedHeaders = new Map<string, string>();
  normalizedHeaders.set('host', host);
  normalizedHeaders.set('x-amz-content-sha256', params.payloadHash);
  normalizedHeaders.set('x-amz-date', amzDate);

  for (const [k, v] of Object.entries(params.headers)) {
    normalizedHeaders.set(k.trim().toLowerCase(), v.trim());
  }

  const sortedNames = Array.from(normalizedHeaders.keys()).sort();
  const canonicalHeaders = sortedNames
    .map((name) => `${name}:${normalizedHeaders.get(name) ?? ''}\n`)
    .join('');
  const signedHeaders = sortedNames.join(';');

  const canonicalRequest = [
    params.method,
    params.canonicalUri,
    params.canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    params.payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256HexOf(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(params.config.secretAccessKey, dateStamp);
  const signature = createHmac('sha256', signingKey)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': params.payloadHash,
    'x-amz-date': amzDate,
  };
  for (const [k, v] of Object.entries(params.headers)) {
    outHeaders[k] = v.trim();
  }
  return outHeaders;
}

export async function putR2VaultObject(
  params: R2PutObjectParams
): Promise<R2PutObjectResult> {
  const config = resolveR2VaultConfig(params.config);
  const bodyBuffer = Buffer.isBuffer(params.body)
    ? params.body
    : Buffer.from(params.body.buffer, params.body.byteOffset, params.body.byteLength);
  const sizeBytes = bodyBuffer.byteLength;
  const computedSha256 = (params.sha256Hex?.trim().toLowerCase() || sha256HexOf(bodyBuffer));

  if (!config) {
    return {
      ok: false,
      status: 503,
      etag: null,
      sha256Hex: computedSha256,
      sizeBytes,
      error: 'R2 Shot Vault is not configured on this environment.',
    };
  }

  if (sizeBytes < 1 || sizeBytes > R2_VAULT_MAX_VIDEO_BYTES) {
    return {
      ok: false,
      status: 400,
      etag: null,
      sha256Hex: computedSha256,
      sizeBytes,
      error: 'Video object size must be between 1 byte and 150 MB.',
    };
  }

  if (
    params.contentLength !== undefined &&
    params.contentLength !== sizeBytes
  ) {
    return {
      ok: false,
      status: 400,
      etag: null,
      sha256Hex: computedSha256,
      sizeBytes,
      error: 'Declared content length does not match video byte length.',
    };
  }

  const contentType = (params.contentType ?? 'video/mp4').trim().toLowerCase();
  if (!isAllowedR2VideoContentType(contentType)) {
    return {
      ok: false,
      status: 400,
      etag: null,
      sha256Hex: computedSha256,
      sizeBytes,
      error: 'Unsupported video content type.',
    };
  }

  let safeKey: string;
  try {
    safeKey = assertSafeObjectKeyPath(params.objectKey);
  } catch (err) {
    return {
      ok: false,
      status: 400,
      etag: null,
      sha256Hex: computedSha256,
      sizeBytes,
      error: err instanceof Error ? err.message : 'Invalid R2 object key.',
    };
  }

  const host = getR2Host(config);
  const canonicalUri = `/${encodeRfc3986(config.bucketName)}/${encodeCanonicalPath(safeKey)}`;
  const signedHeaders = buildSignedRequestHeaders({
    method: 'PUT',
    canonicalUri,
    canonicalQuery: '',
    payloadHash: computedSha256,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(sizeBytes),
    },
    config,
  });

  try {
    const response = await fetch(`https://${host}${canonicalUri}`, {
      method: 'PUT',
      headers: signedHeaders,
      body: new Uint8Array(bodyBuffer),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        etag: null,
        sha256Hex: computedSha256,
        sizeBytes,
        error: `R2 upload failed with HTTP ${response.status}.`,
      };
    }

    const etag = response.headers.get('etag')?.replace(/"/g, '').trim() || null;
    return {
      ok: true,
      status: response.status,
      etag,
      sha256Hex: computedSha256,
      sizeBytes,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      etag: null,
      sha256Hex: computedSha256,
      sizeBytes,
      error: err instanceof Error ? err.message : 'R2 upload request failed.',
    };
  }
}

export async function headR2VaultObject(
  objectKey: string,
  overrideConfig?: R2VaultConfig | null
): Promise<R2HeadObjectResult> {
  const config = resolveR2VaultConfig(overrideConfig);
  if (!config) {
    return {
      ok: false,
      exists: false,
      status: 503,
      contentLength: null,
      contentType: null,
      etag: null,
      exceedsMaxSize: false,
      error: 'R2 Shot Vault is not configured on this environment.',
    };
  }

  let safeKey: string;
  try {
    safeKey = assertSafeObjectKeyPath(objectKey);
  } catch (err) {
    return {
      ok: false,
      exists: false,
      status: 400,
      contentLength: null,
      contentType: null,
      etag: null,
      exceedsMaxSize: false,
      error: err instanceof Error ? err.message : 'Invalid R2 object key.',
    };
  }

  const host = getR2Host(config);
  const canonicalUri = `/${encodeRfc3986(config.bucketName)}/${encodeCanonicalPath(safeKey)}`;
  const signedHeaders = buildSignedRequestHeaders({
    method: 'HEAD',
    canonicalUri,
    canonicalQuery: '',
    payloadHash: sha256HexOf(''),
    headers: {},
    config,
  });

  try {
    const response = await fetch(`https://${host}${canonicalUri}`, {
      method: 'HEAD',
      headers: signedHeaders,
      redirect: 'error',
      signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
    });

    if (response.status === 404) {
      return {
        ok: true,
        exists: false,
        status: 404,
        contentLength: null,
        contentType: null,
        etag: null,
        exceedsMaxSize: false,
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        exists: false,
        status: response.status,
        contentLength: null,
        contentType: null,
        etag: null,
        exceedsMaxSize: false,
        error: `R2 HEAD failed with HTTP ${response.status}.`,
      };
    }

    const rawLength = response.headers.get('content-length')?.trim() ?? '';
    const parsedLength = /^\d+$/.test(rawLength) ? Number(rawLength) : null;
    const exceedsMaxSize =
      parsedLength !== null && parsedLength > R2_VAULT_MAX_VIDEO_BYTES;
    const contentType = response.headers.get('content-type')?.trim() || null;
    const etag = response.headers.get('etag')?.replace(/"/g, '').trim() || null;

    return {
      ok: !exceedsMaxSize,
      exists: true,
      status: response.status,
      contentLength: parsedLength,
      contentType,
      etag,
      exceedsMaxSize,
      ...(exceedsMaxSize ? { error: 'Uploaded video exceeds the 150 MB limit.' } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      exists: false,
      status: 502,
      contentLength: null,
      contentType: null,
      etag: null,
      exceedsMaxSize: false,
      error: err instanceof Error ? err.message : 'R2 HEAD request failed.',
    };
  }
}

export function chunkR2DeleteKeys(
  objectKeys: ReadonlyArray<string>,
  chunkSize = DELETE_CHUNK_SIZE
): string[][] {
  const safeSize = Math.max(1, Math.min(DELETE_CHUNK_SIZE, Math.floor(chunkSize)));
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const raw of objectKeys) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    deduped.push(clean);
  }

  const chunks: string[][] = [];
  for (let i = 0; i < deduped.length; i += safeSize) {
    chunks.push(deduped.slice(i, i + safeSize));
  }
  return chunks;
}

export function buildS3MultiObjectDeleteXml(
  objectKeys: ReadonlyArray<string>
): R2MultiDeleteXmlBatch {
  const keys = objectKeys
    .map((raw) => raw.trim())
    .filter((k) => k.length > 0);
  const objectsXml = keys
    .map((key) => `<Object><Key>${escapeXmlText(key)}</Key></Object>`)
    .join('');
  const xml = `<Delete><Quiet>true</Quiet>${objectsXml}</Delete>`;
  const bodyBuffer = Buffer.from(xml, 'utf8');
  const contentMd5Base64 = createHash('md5').update(bodyBuffer).digest('base64');
  const sha256Hex = sha256HexOf(bodyBuffer);

  return {
    xml,
    bodyBuffer,
    contentMd5Base64,
    sha256Hex,
    keys,
  };
}

function parseDeleteErrorsFromXml(xmlText: string): string[] {
  const failed: string[] = [];
  const errorBlockRe = /<Error>[\s\S]*?<Key>([\s\S]*?)<\/Key>[\s\S]*?<\/Error>/g;
  let match = errorBlockRe.exec(xmlText);
  while (match !== null) {
    const rawKey = match[1]
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
      .trim();
    if (rawKey) failed.push(rawKey);
    match = errorBlockRe.exec(xmlText);
  }
  return failed;
}

export async function deleteR2VaultObjects(
  objectKeys: ReadonlyArray<string>,
  overrideConfig?: R2VaultConfig | null
): Promise<R2DeleteObjectsResult> {
  const safeKeys: string[] = [];
  for (const rawKey of objectKeys) {
    const clean = typeof rawKey === 'string' ? rawKey.trim() : '';
    if (!clean) continue;
    try {
      safeKeys.push(assertSafeObjectKeyPath(clean));
    } catch (err) {
      console.warn('[r2-vault-sigv4] skipping unsafe delete key:', err);
    }
  }

  const chunks = chunkR2DeleteKeys(safeKeys, DELETE_CHUNK_SIZE);
  if (chunks.length === 0) {
    return {
      ok: true,
      deletedCount: 0,
      deletedKeys: [],
      failedKeys: [],
    };
  }

  const config = resolveR2VaultConfig(overrideConfig);
  if (!config) {
    return {
      ok: false,
      deletedCount: 0,
      deletedKeys: [],
      failedKeys: chunks.flat(),
      error: 'R2 Shot Vault is not configured on this environment.',
    };
  }

  const host = getR2Host(config);
  const allFlat = chunks.flat();

  if (allFlat.length === 1) {
    const singleKey = allFlat[0];
    const canonicalUri = `/${encodeRfc3986(config.bucketName)}/${encodeCanonicalPath(singleKey)}`;
    const signedHeaders = buildSignedRequestHeaders({
      method: 'DELETE',
      canonicalUri,
      canonicalQuery: '',
      payloadHash: sha256HexOf(''),
      headers: {},
      config,
    });
    try {
      const response = await fetch(`https://${host}${canonicalUri}`, {
        method: 'DELETE',
        headers: signedHeaders,
        redirect: 'error',
        signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
      });
      if (response.ok || response.status === 204 || response.status === 404) {
        return {
          ok: true,
          deletedCount: 1,
          deletedKeys: [singleKey],
          failedKeys: [],
        };
      }
      return {
        ok: false,
        deletedCount: 0,
        deletedKeys: [],
        failedKeys: [singleKey],
        error: `R2 DELETE failed with HTTP ${response.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        deletedCount: 0,
        deletedKeys: [],
        failedKeys: [singleKey],
        error: err instanceof Error ? err.message : 'R2 DELETE failed.',
      };
    }
  }

  const deletedKeys: string[] = [];
  const failedKeys: string[] = [];
  let lastError: string | undefined;

  for (const chunk of chunks) {
    const batch = buildS3MultiObjectDeleteXml(chunk);
    const canonicalUri = `/${encodeRfc3986(config.bucketName)}`;
    const canonicalQuery = buildCanonicalQueryString([['delete', '']]);
    const signedHeaders = buildSignedRequestHeaders({
      method: 'POST',
      canonicalUri,
      canonicalQuery,
      payloadHash: batch.sha256Hex,
      headers: {
        'Content-Type': 'application/xml',
        'Content-MD5': batch.contentMd5Base64,
        'Content-Length': String(batch.bodyBuffer.byteLength),
      },
      config,
    });

    try {
      const response = await fetch(`https://${host}${canonicalUri}?delete=`, {
        method: 'POST',
        headers: signedHeaders,
        body: new Uint8Array(batch.bodyBuffer),
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (!response.ok) {
        failedKeys.push(...batch.keys);
        lastError = `R2 multi-object delete failed with HTTP ${response.status}.`;
        continue;
      }

      const xmlText = await response.text();
      const partialFailures = parseDeleteErrorsFromXml(xmlText);
      const failedSet = new Set(partialFailures);
      for (const key of batch.keys) {
        if (failedSet.has(key)) {
          failedKeys.push(key);
        } else {
          deletedKeys.push(key);
        }
      }
      if (partialFailures.length > 0) {
        lastError = `R2 multi-object delete reported ${partialFailures.length} failed key(s).`;
      }
    } catch (err) {
      failedKeys.push(...batch.keys);
      lastError =
        err instanceof Error ? err.message : 'R2 multi-object delete request failed.';
    }
  }

  return {
    ok: failedKeys.length === 0,
    deletedCount: deletedKeys.length,
    deletedKeys,
    failedKeys,
    ...(lastError ? { error: lastError } : {}),
  };
}
