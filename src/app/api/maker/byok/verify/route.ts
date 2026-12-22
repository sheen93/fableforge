import { NextRequest, NextResponse } from 'next/server';
import {
  BIFROST_BYOK_PROVIDERS,
  isValidByokProviderSlug,
  isValidSeedanceEndpointId,
  sanitizeByokProviderConfig,
  validateBifrostKeyFormat,
} from '@/lib/forge/bifrost-engines';
import { verifyBifrostProviderKey } from '@/lib/forge/bifrost-server-adapters';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  getProviderLookupAliases,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import {
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
} from '@/lib/forge/ownership';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  BifrostKeyVerifyResult,
  ByokProviderConfig,
  ByokProviderSlug,
} from '@/lib/types/phase6-odin-bridge.types';

const VERIFY_RATE_LIMIT_WINDOW_MS = 60_000;
const VERIFY_RATE_LIMIT_MAX = 10;
const VERIFY_MAP_PRUNE_THRESHOLD = 1000;

const verifyTimestampsByUser = new Map<string, number[]>();

function checkVerifyRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const cutoff = now - VERIFY_RATE_LIMIT_WINDOW_MS;

  if (verifyTimestampsByUser.size > VERIFY_MAP_PRUNE_THRESHOLD) {
    for (const [key, stamps] of verifyTimestampsByUser.entries()) {
      const active = stamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        verifyTimestampsByUser.delete(key);
      } else {
        verifyTimestampsByUser.set(key, active);
      }
    }
  }

  const activeForUser = (verifyTimestampsByUser.get(userId) ?? []).filter(
    (ts) => ts > cutoff
  );

  if (activeForUser.length >= VERIFY_RATE_LIMIT_MAX) {
    const oldest = activeForUser[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldest + VERIFY_RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    verifyTimestampsByUser.set(userId, activeForUser);
    return { allowed: false, retryAfterSeconds };
  }

  activeForUser.push(now);
  verifyTimestampsByUser.set(userId, activeForUser);
  return { allowed: true, retryAfterSeconds: 0 };
}

function hasInvalidEndpointId(rawConfig: unknown): boolean {
  if (!isRecord(rawConfig)) return false;
  if (typeof rawConfig.endpointId !== 'string') return false;
  const trimmed = rawConfig.endpointId.trim();
  return trimmed.length > 0 && !isValidSeedanceEndpointId(trimmed);
}

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedRequest();
  if (!auth.ok) return auth.response;

  const rateLimit = checkVerifyRateLimit(auth.user.id);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: 'Too many key verification attempts. Wait a moment and retry.' },
      {
        status: 429,
        headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) },
      }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const normalizedProvider = normalizeGeminiByokProviderAlias(
    trimText(body.provider, 40)
  );
  if (!isValidByokProviderSlug(normalizedProvider)) {
    return NextResponse.json(
      {
        error: `provider must be one of ${BIFROST_BYOK_PROVIDERS.join(', ')}.`,
      },
      { status: 400 }
    );
  }
  const provider: ByokProviderSlug = normalizedProvider;

  const rawConfig = body.providerConfig ?? body.provider_config;
  if (hasInvalidEndpointId(rawConfig)) {
    return NextResponse.json(
      {
        error:
          'Invalid endpointId format. Use 3–96 alphanumeric, dot, underscore, or hyphen characters without slashes.',
      },
      { status: 400 }
    );
  }
  const requestProviderConfig = sanitizeByokProviderConfig(rawConfig);

  const inlineBodyKey =
    typeof body.rawKey === 'string' && body.rawKey.trim().length > 0
      ? body.rawKey.trim()
      : typeof body.apiKey === 'string' && body.apiKey.trim().length > 0
        ? body.apiKey.trim()
        : typeof body.raw_key === 'string' && body.raw_key.trim().length > 0
          ? body.raw_key.trim()
          : typeof body.api_key === 'string' && body.api_key.trim().length > 0
            ? body.api_key.trim()
            : '';

  const headerKey = request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const headerProvider = rawHeaderProvider
    ? normalizeGeminiByokProviderAlias(rawHeaderProvider)
    : '';
  const matchingHeaderKey =
    headerKey.length > 0 && (!headerProvider || headerProvider === provider)
      ? headerKey
      : '';

  let apiKey = inlineBodyKey || matchingHeaderKey;
  let storedProviderConfig: ByokProviderConfig = {};
  const useStoredCloudKey = Boolean(body.useStoredCloudKey ?? body.use_stored_cloud_key);

  if ((!apiKey || useStoredCloudKey) && !inlineBodyKey && !matchingHeaderKey) {
    if (isCloudEncryptionConfigured()) {
      const lookupAliases = [...getProviderLookupAliases(provider)];
      let cloudRow: Record<string, unknown> | null = null;

      const { data, error } = await auth.supabase
        .from('maker_provider_connections')
        .select('encrypted_key_ciphertext, provider_config, storage_mode, is_active, updated_at')
        .eq('user_id', auth.user.id)
        .in('provider', lookupAliases)
        .eq('storage_mode', 'encrypted_cloud')
        .eq('is_active', true)
        .order('updated_at', { ascending: false })
        .limit(1);

      if (error) {
        if (isMissingColumnError(error)) {
          const { data: fallbackData, error: fallbackError } = await auth.supabase
            .from('maker_provider_connections')
            .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
            .eq('user_id', auth.user.id)
            .in('provider', lookupAliases)
            .eq('storage_mode', 'encrypted_cloud')
            .eq('is_active', true)
            .order('updated_at', { ascending: false })
            .limit(1);

          if (!fallbackError && Array.isArray(fallbackData) && fallbackData.length > 0 && isRecord(fallbackData[0])) {
            cloudRow = fallbackData[0];
          } else if (fallbackError && !isMissingSchemaError(fallbackError)) {
            console.warn(
              '[api/maker/byok/verify] fallback cloud key lookup warning:',
              fallbackError.message
            );
          }
        } else if (!isMissingSchemaError(error)) {
          console.warn('[api/maker/byok/verify] cloud key lookup warning:', error.message);
        }
      } else if (Array.isArray(data) && data.length > 0 && isRecord(data[0])) {
        cloudRow = data[0];
      }

      if (cloudRow && typeof cloudRow.encrypted_key_ciphertext === 'string') {
        storedProviderConfig = sanitizeByokProviderConfig(cloudRow.provider_config);
        try {
          apiKey = decryptByokKey(cloudRow.encrypted_key_ciphertext);
        } catch (err) {
          console.warn(
            '[api/maker/byok/verify] unable to decrypt stored BYOK key:',
            redactSecrets(err instanceof Error ? err.message : 'decrypt error')
          );
        }
      }
    }
  }

  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          'Provide an API key to verify or save an active encrypted cloud key for this provider first.',
      },
      { status: 400 }
    );
  }

  const formatCheck = validateBifrostKeyFormat(provider, apiKey);
  if (!formatCheck.valid) {
    const invalidFormatResult: BifrostKeyVerifyResult = {
      ok: false,
      provider,
      status: 'invalid_key',
      latencyMs: 1,
      unlockedEngines: [],
      message: formatCheck.error ?? 'API key format is invalid.',
      verifiedAt: new Date().toISOString(),
    };
    return NextResponse.json(invalidFormatResult);
  }

  const effectiveProviderConfig: ByokProviderConfig = {
    ...storedProviderConfig,
    ...requestProviderConfig,
  };

  const result = await verifyBifrostProviderKey({
    provider,
    apiKey,
    providerConfig: effectiveProviderConfig,
  });

  const now = result.verifiedAt ?? new Date().toISOString();
  const lookupAliases = [...getProviderLookupAliases(provider)];
  const { error: updateError } = await auth.supabase
    .from('maker_provider_connections')
    .update({
      last_verified_at: now,
      last_health_status: result.status,
      last_latency_ms: result.latencyMs,
      updated_at: now,
    })
    .eq('user_id', auth.user.id)
    .in('provider', lookupAliases);

  if (updateError) {
    if (isMissingColumnError(updateError)) {
      const { error: fallbackUpdateError } = await auth.supabase
        .from('maker_provider_connections')
        .update({
          last_verified_at: now,
          updated_at: now,
        })
        .eq('user_id', auth.user.id)
        .in('provider', lookupAliases);

      if (fallbackUpdateError && !isMissingSchemaError(fallbackUpdateError)) {
        console.warn(
          '[api/maker/byok/verify] fallback health update warning:',
          fallbackUpdateError.message
        );
      }
    } else if (!isMissingSchemaError(updateError)) {
      console.warn(
        '[api/maker/byok/verify] health update warning:',
        updateError.message
      );
    }
  }

  return NextResponse.json(result);
}
