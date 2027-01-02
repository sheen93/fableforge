import { NextRequest, NextResponse } from 'next/server';
import {
  BIFROST_BYOK_PROVIDERS,
  isValidByokProviderSlug,
  isValidSeedanceEndpointId,
  sanitizeByokProviderConfig,
  validateBifrostKeyFormat,
} from '@/lib/forge/bifrost-engines';
import {
  buildKeyHint,
  encryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  getProviderLookupAliases,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import {
  isRecord,
  optionalText,
  parseJsonBodyObject,
  trimText,
} from '@/lib/forge/ownership';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
  isMissingTableError,
} from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type {
  BifrostHealthStatus,
  ByokConnectionRecord,
  ByokProviderSlug,
  ByokStorageMode,
} from '@/lib/types/phase6-odin-bridge.types';

const VALID_STORAGE_MODES = new Set<ByokStorageMode>([
  'device_only',
  'encrypted_cloud',
]);

const VALID_HEALTH_STATUSES = new Set<BifrostHealthStatus>([
  'verified',
  'invalid_key',
  'quota_exceeded',
  'unreachable',
]);

const SAFE_CONNECTION_COLUMNS_0006 =
  'id, provider, storage_mode, key_hint, is_active, last_verified_at, updated_at';

const SAFE_CONNECTION_COLUMNS_0012 =
  'id, provider, storage_mode, key_hint, is_active, last_verified_at, updated_at, provider_config, last_health_status, last_latency_ms';

function normalizeByokProvider(raw: string): string {
  return normalizeGeminiByokProviderAlias(raw);
}

function normalizeHealthStatus(raw: unknown): BifrostHealthStatus | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase() as BifrostHealthStatus;
  return VALID_HEALTH_STATUSES.has(trimmed) ? trimmed : null;
}

function normalizeLatencyMs(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return null;
  return Math.round(raw);
}

function hasInvalidEndpointId(rawConfig: unknown): boolean {
  if (!isRecord(rawConfig)) return false;
  if (typeof rawConfig.endpointId !== 'string') return false;
  const trimmed = rawConfig.endpointId.trim();
  return trimmed.length > 0 && !isValidSeedanceEndpointId(trimmed);
}

function normalizeConnectionRow(raw: unknown): ByokConnectionRecord | null {
  if (!isRecord(raw)) return null;
  const normalizedSlug = normalizeByokProvider(trimText(raw.provider, 40));
  if (!isValidByokProviderSlug(normalizedSlug)) return null;
  const provider: ByokProviderSlug = normalizedSlug;

  const storageRaw = trimText(raw.storage_mode, 32) as ByokStorageMode;
  const storageMode: ByokStorageMode = VALID_STORAGE_MODES.has(storageRaw)
    ? storageRaw
    : 'device_only';

  const now = new Date().toISOString();
  const rawHint = trimText(raw.key_hint, 40);
  const safeHint =
    rawHint.length > 16 && !rawHint.includes('••••')
      ? buildKeyHint(rawHint)
      : redactSecrets(rawHint) || '••••';

  return {
    ...(typeof raw.id === 'string' && raw.id.trim() ? { id: raw.id.trim() } : {}),
    provider,
    storage_mode: storageMode,
    key_hint: safeHint,
    is_active: typeof raw.is_active === 'boolean' ? raw.is_active : true,
    last_verified_at: optionalText(raw.last_verified_at, 64),
    provider_config: sanitizeByokProviderConfig(raw.provider_config),
    last_health_status: normalizeHealthStatus(raw.last_health_status),
    last_latency_ms: normalizeLatencyMs(raw.last_latency_ms),
    updated_at: trimText(raw.updated_at, 64) || now,
  };
}

function deduplicateConnections(rows: ReadonlyArray<unknown>): ByokConnectionRecord[] {
  const connectionsRaw = rows
    .map((row) => normalizeConnectionRow(row))
    .filter((item): item is ByokConnectionRecord => item !== null);

  // Deduplicate normalized provider aliases keeping the newest updated_at row
  const dedupedByProvider = new Map<ByokProviderSlug, ByokConnectionRecord>();
  for (const conn of connectionsRaw) {
    const existing = dedupedByProvider.get(conn.provider);
    if (!existing || conn.updated_at > existing.updated_at) {
      dedupedByProvider.set(conn.provider, conn);
    }
  }
  return Array.from(dedupedByProvider.values());
}

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const cloudEncryptionAvailable = isCloudEncryptionConfigured();

  const { data, error } = await supabase
    .from('maker_provider_connections')
    .select(SAFE_CONNECTION_COLUMNS_0012)
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json({
        ok: true,
        connections: [] as ByokConnectionRecord[],
        cloudEncryptionAvailable,
        schema0006Applied: false,
        schema0012Applied: false,
      });
    }

    if (isMissingColumnError(error)) {
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('maker_provider_connections')
        .select(SAFE_CONNECTION_COLUMNS_0006)
        .eq('user_id', user.id)
        .order('updated_at', { ascending: false });

      if (fallbackError) {
        if (isMissingSchemaError(fallbackError)) {
          return NextResponse.json({
            ok: true,
            connections: [] as ByokConnectionRecord[],
            cloudEncryptionAvailable,
            schema0006Applied: false,
            schema0012Applied: false,
          });
        }
        return NextResponse.json(
          { error: getReadableSupabaseError(fallbackError, 'Unable to load BYOK connections.') },
          { status: 400 }
        );
      }

      return NextResponse.json({
        ok: true,
        connections: deduplicateConnections(fallbackData ?? []),
        cloudEncryptionAvailable,
        schema0006Applied: true,
        schema0012Applied: false,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(error, 'Unable to load BYOK connections.') },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    connections: deduplicateConnections(data ?? []),
    cloudEncryptionAvailable,
    schema0006Applied: true,
    schema0012Applied: true,
  });
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const normalizedProvider = normalizeByokProvider(trimText(body.provider, 40));
  if (!isValidByokProviderSlug(normalizedProvider)) {
    return NextResponse.json(
      {
        error: `provider must be one of ${BIFROST_BYOK_PROVIDERS.join(', ')}.`,
      },
      { status: 400 }
    );
  }
  const providerRaw: ByokProviderSlug = normalizedProvider;

  const storageRaw = trimText(
    body.storageMode ?? body.storage_mode ?? 'device_only',
    32
  ).toLowerCase() as ByokStorageMode;
  if (!VALID_STORAGE_MODES.has(storageRaw)) {
    return NextResponse.json(
      { error: 'storageMode must be device_only or encrypted_cloud.' },
      { status: 400 }
    );
  }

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
  const providerConfig = sanitizeByokProviderConfig(rawConfig);

  const rawApiKey =
    typeof body.apiKey === 'string'
      ? body.apiKey.trim()
      : typeof body.api_key === 'string'
        ? body.api_key.trim()
        : '';

  if (rawApiKey.length > 0) {
    const keyValidation = validateBifrostKeyFormat(providerRaw, rawApiKey);
    if (!keyValidation.valid) {
      return NextResponse.json(
        { error: keyValidation.error ?? 'Invalid API key format.' },
        { status: 400 }
      );
    }
  }

  const cloudAvailable = isCloudEncryptionConfigured();
  let encryptedCiphertext: string | null = null;
  let keyHint = '';

  if (storageRaw === 'encrypted_cloud') {
    if (!cloudAvailable) {
      return NextResponse.json(
        {
          error:
            'Encrypted cloud BYOK sync is disabled because neither a valid 32+ char encryption secret (BYOK_ENCRYPTION_SECRET / BYOK_ENCRYPTION_KEY) nor SUPABASE_SERVICE_ROLE_KEY is configured on this server. Select Device-Only storage instead.',
        },
        { status: 400 }
      );
    }

    if (rawApiKey.length === 0) {
      return NextResponse.json(
        { error: 'A valid API key is required for encrypted cloud storage.' },
        { status: 400 }
      );
    }

    try {
      encryptedCiphertext = encryptByokKey(rawApiKey);
    } catch (err) {
      console.error(
        '[api/maker/byok POST] encryption error:',
        redactSecrets(err instanceof Error ? err.message : 'encryption error', [rawApiKey])
      );
      return NextResponse.json(
        { error: 'Unable to encrypt API key on server.' },
        { status: 500 }
      );
    }
    keyHint = buildKeyHint(rawApiKey);
  } else {
    if (rawApiKey.length > 0) {
      keyHint = buildKeyHint(rawApiKey);
    } else {
      const providedHint = trimText(body.keyHint ?? body.key_hint, 64);
      if (!providedHint) {
        return NextResponse.json(
          { error: 'key_hint or apiKey is required for device_only metadata.' },
          { status: 400 }
        );
      }
      keyHint =
        providedHint.length > 16 && !providedHint.includes('••••')
          ? buildKeyHint(providedHint)
          : redactSecrets(providedHint).slice(0, 32);
    }
  }

  const isActive =
    typeof body.isActive === 'boolean'
      ? body.isActive
      : typeof body.is_active === 'boolean'
        ? body.is_active
        : true;

  const now = new Date().toISOString();
  const syntheticConnection: ByokConnectionRecord = {
    provider: providerRaw,
    storage_mode: storageRaw,
    key_hint: keyHint,
    is_active: isActive,
    last_verified_at: null,
    provider_config: providerConfig,
    last_health_status: null,
    last_latency_ms: null,
    updated_at: now,
  };

  const basePayload = {
    user_id: user.id,
    provider: providerRaw,
    storage_mode: storageRaw,
    key_hint: keyHint,
    encrypted_key_ciphertext: encryptedCiphertext,
    is_active: isActive,
    updated_at: now,
  };

  const { data: upsertedRow, error: upsertError } = await supabase
    .from('maker_provider_connections')
    .upsert(
      {
        ...basePayload,
        provider_config: providerConfig,
      },
      { onConflict: 'user_id,provider' }
    )
    .select(SAFE_CONNECTION_COLUMNS_0012)
    .single();

  if (upsertError) {
    if (upsertError.code === '23514') {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        fallbackMode: 'device_only',
        migrationRequired: true,
        migration0006Required: false,
        migration0012Required: true,
        migration0023Required: true,
        notice:
          'Saved in Device-Only mode. Apply database migration 0023 to enable encrypted cloud sync for this provider.',
        cloudEncryptionAvailable: cloudAvailable,
        connection: {
          ...syntheticConnection,
          storage_mode: 'device_only',
        },
      });
    }

    if (isMissingTableError(upsertError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        migration0012Required: true,
        cloudEncryptionAvailable: cloudAvailable,
        connection: syntheticConnection,
      });
    }

    if (isMissingColumnError(upsertError)) {
      const { data: retryRow, error: retryError } = await supabase
        .from('maker_provider_connections')
        .upsert(basePayload, { onConflict: 'user_id,provider' })
        .select(SAFE_CONNECTION_COLUMNS_0006)
        .single();

      if (retryError) {
        if (retryError.code === '23514') {
          return NextResponse.json({
            ok: true,
            persistedToServer: false,
            fallbackMode: 'device_only',
            migrationRequired: true,
            migration0006Required: false,
            migration0012Required: true,
            cloudEncryptionAvailable: cloudAvailable,
            connection: {
              ...syntheticConnection,
              storage_mode: 'device_only',
            },
          });
        }
        if (isMissingSchemaError(retryError)) {
          return NextResponse.json({
            ok: true,
            persistedToServer: false,
            migration0006Required: true,
            migration0012Required: true,
            cloudEncryptionAvailable: cloudAvailable,
            connection: syntheticConnection,
          });
        }
        return NextResponse.json(
          { error: getReadableSupabaseError(retryError, 'Unable to save BYOK provider connection.') },
          { status: 400 }
        );
      }

      const normalizedRetry = normalizeConnectionRow(retryRow) ?? syntheticConnection;
      return NextResponse.json({
        ok: true,
        persistedToServer: true,
        migration0006Required: false,
        migration0012Required: true,
        cloudEncryptionAvailable: cloudAvailable,
        connection: {
          ...normalizedRetry,
          provider_config: providerConfig,
        },
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(upsertError, 'Unable to save BYOK provider connection.') },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0006Required: false,
    migration0012Required: false,
    cloudEncryptionAvailable: cloudAvailable,
    connection: normalizeConnectionRow(upsertedRow) ?? syntheticConnection,
  });
}

export async function DELETE(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const parsedBody = await parseJsonBodyObject(request, true);
  if (!parsedBody.ok) return parsedBody.response;

  const searchParams = request.nextUrl.searchParams;
  const normalizedProvider = normalizeByokProvider(
    searchParams.get('provider') ?? trimText(parsedBody.data.provider, 40)
  );

  if (!isValidByokProviderSlug(normalizedProvider)) {
    return NextResponse.json(
      { error: `A valid BYOK provider (${BIFROST_BYOK_PROVIDERS.join(', ')}) is required.` },
      { status: 400 }
    );
  }
  const providerRaw: ByokProviderSlug = normalizedProvider;

  const { error: deleteError } = await supabase
    .from('maker_provider_connections')
    .delete()
    .eq('user_id', user.id)
    .in('provider', [...getProviderLookupAliases(providerRaw)]);

  if (deleteError) {
    if (isMissingTableError(deleteError) || isMissingSchemaError(deleteError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        deletedProvider: providerRaw,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(deleteError, 'Unable to delete BYOK connection.') },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0006Required: false,
    deletedProvider: providerRaw,
  });
}
