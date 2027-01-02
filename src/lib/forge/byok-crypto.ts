import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
} from 'node:crypto';
import { isIP } from 'node:net';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/byok-crypto.ts is server-only and must never be imported into client components.'
  );
}

export const ALLOWED_UPSTREAM_HOSTS = new Set<string>([
  'generativelanguage.googleapis.com',
  'oauth2.googleapis.com',
  'storage.googleapis.com',
  'api.runware.ai',
  'api.groq.com',
  'queue.fal.run',
  'fal.run',
  'v3.fal.media',
  'v3b.fal.media',
  'fal.media',
  'ark.ap-southeast.bytepluses.com',
  'ark.cn-beijing.volces.com',
  'platform.higgsfield.ai',
  'api.higgsfield.ai',
  'api.dev.runwayml.com',
  'api.lumalabs.ai',
  'api.klingai.com',
  'openrouter.ai',
  'api.openai.com',
]);

const VERTEX_AI_HOST_RE = /^[a-z0-9-]+-aiplatform\.googleapis\.com$/;
const R2_VAULT_HOST_RE = /^[a-z0-9-]{8,64}\.r2\.cloudflarestorage\.com$/i;

const CIPHERTEXT_PREFIX = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEX_RE = /^[0-9a-f]+$/i;

let cachedSecretSource: string | null = null;
let cachedDerivedKey: Buffer | null = null;

interface ResolvedEncryptionSource {
  mode: 'explicit' | 'service_role_fallback';
  value: string;
}

function resolveEncryptionSource(): ResolvedEncryptionSource | null {
  const explicitSecret = process.env.BYOK_ENCRYPTION_SECRET?.trim() ?? '';
  if (explicitSecret.length > 0) {
    return explicitSecret.length >= 32
      ? { mode: 'explicit', value: explicitSecret }
      : null;
  }

  const explicitKey = process.env.BYOK_ENCRYPTION_KEY?.trim() ?? '';
  if (explicitKey.length > 0) {
    return explicitKey.length >= 32
      ? { mode: 'explicit', value: explicitKey }
      : null;
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  if (serviceRoleKey.length > 0) {
    return { mode: 'service_role_fallback', value: serviceRoleKey };
  }

  return null;
}

export function isCloudEncryptionConfigured(): boolean {
  return resolveEncryptionSource() !== null;
}

function getDerivedEncryptionKey(): Buffer {
  const source = resolveEncryptionSource();
  if (!source) {
    throw new Error(
      'BYOK_ENCRYPTION_SECRET (or BYOK_ENCRYPTION_KEY) must be at least 32 characters, or SUPABASE_SERVICE_ROLE_KEY must be set for cloud key encryption.'
    );
  }
  const cacheTag = `${source.mode}:${source.value}`;
  if (cachedSecretSource === cacheTag && cachedDerivedKey) {
    return cachedDerivedKey;
  }
  const key =
    source.mode === 'explicit'
      ? scryptSync(
          source.value,
          createHash('sha256').update('fableforge:byok:v1').digest(),
          32
        )
      : createHash('sha256')
          .update(`fableforge-byok-vault-v1:${source.value}`)
          .digest();
  cachedSecretSource = cacheTag;
  cachedDerivedKey = key;
  return key;
}

export function encryptByokKey(plaintext: string): string {
  const clean = typeof plaintext === 'string' ? plaintext.trim() : '';
  if (!clean) {
    throw new Error('Cannot encrypt an empty API key.');
  }

  const key = getDerivedEncryptionKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${CIPHERTEXT_PREFIX}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptByokKey(ciphertext: string): string {
  const raw = typeof ciphertext === 'string' ? ciphertext.trim() : '';
  const parts = raw.split(':');
  if (parts.length !== 4 || parts[0] !== CIPHERTEXT_PREFIX) {
    throw new Error('Invalid encrypted BYOK key envelope.');
  }

  const [, ivHex, tagHex, cipherHex] = parts;
  if (
    ivHex.length !== IV_BYTES * 2 ||
    tagHex.length !== TAG_BYTES * 2 ||
    cipherHex.length === 0 ||
    cipherHex.length % 2 !== 0 ||
    !HEX_RE.test(ivHex) ||
    !HEX_RE.test(tagHex) ||
    !HEX_RE.test(cipherHex)
  ) {
    throw new Error('Malformed encrypted BYOK key components.');
  }

  const key = getDerivedEncryptionKey();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

  try {
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    const result = decrypted.toString('utf8').trim();
    if (!result) {
      throw new Error('Decrypted key payload was empty.');
    }
    return result;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'decryption failed';
    throw new Error(`Unable to decrypt BYOK key (${detail}).`);
  }
}

export function validateAllowedUpstreamUrl(rawUrl: string): URL | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  if (parsed.port && parsed.port !== '443') {
    return null;
  }

  const rawHost = parsed.hostname.toLowerCase();
  const unbracketedHost = rawHost.replace(/^\[|\]$/g, '');
  if (!unbracketedHost || isIP(unbracketedHost) !== 0) {
    return null;
  }

  // Reject integer/hex IPv4 aliases and non-public suffixes before checking allowlist.
  if (
    /^\d+$/.test(unbracketedHost) ||
    /^0x[0-9a-f]+$/i.test(unbracketedHost) ||
    unbracketedHost === 'localhost' ||
    unbracketedHost.endsWith('.local') ||
    unbracketedHost.endsWith('.internal')
  ) {
    return null;
  }

  if (!ALLOWED_UPSTREAM_HOSTS.has(rawHost) && !VERTEX_AI_HOST_RE.test(rawHost)) {
    return null;
  }

  return parsed;
}

/**
 * Heimdall HTTPS-443 media download SSRF allowlist for video/image/audio asset fetches.
 */
export function validateAllowedMediaDownloadUrl(
  rawUrl: string,
  options?: { allowedR2AccountId?: string | null }
): URL | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 4096 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (err) {
    void err;
    return null;
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return null;
  }
  if (parsed.port && parsed.port !== '443') {
    return null;
  }

  const rawHost = parsed.hostname.toLowerCase();
  const unbracketedHost = rawHost.replace(/^\[|\]$/g, '');
  if (!unbracketedHost || isIP(unbracketedHost) !== 0) {
    return null;
  }
  if (
    /^\d+$/.test(unbracketedHost) ||
    /^0x[0-9a-f]+$/i.test(unbracketedHost) ||
    unbracketedHost === 'localhost' ||
    unbracketedHost.endsWith('.local') ||
    unbracketedHost.endsWith('.internal') ||
    unbracketedHost.endsWith('.')
  ) {
    return null;
  }

  const configuredAccountId = (
    options?.allowedR2AccountId ??
    process.env.R2_VAULT_ACCOUNT_ID ??
    process.env.R2_ACCOUNT_ID ??
    ''
  )
    .trim()
    .toLowerCase();
  const expectedR2Host = configuredAccountId
    ? `${configuredAccountId}.r2.cloudflarestorage.com`
    : '';

  const isAllowed =
    rawHost === 'generativelanguage.googleapis.com' ||
    VERTEX_AI_HOST_RE.test(rawHost) ||
    rawHost === 'storage.googleapis.com' ||
    rawHost === 'runware.ai' ||
    rawHost.endsWith('.runware.ai') ||
    rawHost === 'fal.media' ||
    rawHost.endsWith('.fal.media') ||
    rawHost === 'higgsfield.ai' ||
    rawHost.endsWith('.higgsfield.ai') ||
    (expectedR2Host ? rawHost === expectedR2Host : R2_VAULT_HOST_RE.test(rawHost));

  return isAllowed ? parsed : null;
}

export function redactSecrets(
  text: string,
  extraSecrets?: Array<string | null | undefined>
): string {
  if (typeof text !== 'string' || text.length === 0) {
    return '';
  }

  let redacted = text;

  if (Array.isArray(extraSecrets)) {
    const uniqueSecrets = Array.from(
      new Set(
        extraSecrets
          .filter((item): item is string => typeof item === 'string' && item.trim().length >= 4)
          .map((item) => item.trim())
      )
    ).sort((a, b) => b.length - a.length);

    for (const secret of uniqueSecrets) {
      redacted = redacted.split(secret).join('[REDACTED]');
      const encoded = encodeURIComponent(secret);
      if (encoded !== secret) {
        redacted = redacted.split(encoded).join('[REDACTED]');
      }
    }
  }

  redacted = redacted
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
      '[REDACTED_PRIVATE_KEY]'
    )
    .replace(/"private_key"\s*:\s*"[^"]+"/gi, '"private_key":"[REDACTED_PRIVATE_KEY]"')
    .replace(/AQ\.[0-9A-Za-z\-_.]{10,}/g, '[REDACTED_KEY]')
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]')
    .replace(/\bgsk_[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]')
    .replace(/sk-(?:proj-|live-|test-|or-v1-)?[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]')
    .replace(/\b(?:sk|rk)_(?:test|live)_[0-9A-Za-z_]{6,}/g, '[REDACTED_KEY]')
    .replace(/\bwhsec_[0-9A-Za-z_]{6,}/g, '[REDACTED_KEY]')
    .replace(/\b(?:fal|hf|rw|key)_[0-9A-Za-z\-_]{8,}/gi, '[REDACTED_KEY]')
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9A-Za-z\-_]{8,}/gi,
      '[REDACTED_KEY]'
    )
    .replace(/(\bBearer\s+)[A-Za-z0-9\-._~+/=:]+/gi, '$1[REDACTED]')
    .replace(/(\bBasic\s+)[A-Za-z0-9\-._~+/=:]+/gi, '$1[REDACTED]')
    .replace(/(\bKey\s+)[A-Za-z0-9\-._~+/=:]+/gi, '$1[REDACTED]')
    .replace(/((?:x-goog-api-key|x-api-key|api-key)\s*[:=]\s*)[A-Za-z0-9\-._~+/=:]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:key|api_key|token|secret)=)[^&\s]+/gi, '$1[REDACTED]');

  return redacted;
}

export function buildKeyHint(apiKey: string): string {
  const clean = apiKey.trim();
  if (!clean) return '••••';
  if (clean.startsWith('{')) {
    try {
      const parsed = JSON.parse(clean) as {
        client_email?: unknown;
        project_id?: unknown;
      };
      const projectId =
        typeof parsed.project_id === 'string' && parsed.project_id.trim()
          ? parsed.project_id.trim().slice(0, 24)
          : '';
      const email =
        typeof parsed.client_email === 'string' && parsed.client_email.includes('@')
          ? parsed.client_email.trim()
          : '';
      if (email) {
        const [localPart, domain] = email.split('@');
        const maskedLocal =
          localPart.length > 4 ? `${localPart.slice(0, 3)}••` : '••';
        return projectId ? `${projectId} (${maskedLocal}@${domain})` : `${maskedLocal}@${domain}`;
      }
      if (projectId) return `gcp:${projectId}`;
    } catch (err) {
      void err;
    }
    return 'GCP SA ••••';
  }
  if (clean.length <= 6) {
    return `••••${clean.slice(-2)}`;
  }
  if (clean.length <= 12) {
    return `${clean.slice(0, 2)}••••${clean.slice(-3)}`;
  }
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}
