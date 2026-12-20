import { NextRequest, NextResponse } from 'next/server';
import {
  buildKeyHint,
  encryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import {
  isRecord,
  optionalText,
  parseJsonBodyObject,
  trimText,
} from '@/lib/forge/ownership';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type {
  ByokConnectionRecord,
  ByokProviderSlug,
  ByokStorageMode,
} from '@/lib/types/phase6-odin-bridge.types';

const VALID_BYOK_PROVIDERS = new Set<ByokProviderSlug>([
  'gemini_veo',
  'higgsfield',
  'fal_ai',
  'runway',
  'openrouter',
  'openai',
]);

const VALID_STORAGE_MODES = new Set<ByokStorageMode>([
  'device_only',
  'encrypted_cloud',
]);

const SAFE_CONNECTION_COLUMNS =
  'id, provider, storage_mode, key_hint, is_active, last_verified_at, updated_at';

function normalizeByokProvider(raw: string): string {
  return normalizeGeminiByokProviderAlias(raw);
}

function normalizeConnectionRow(raw: unknown): ByokConnectionRecord | null {
  if (!isRecord(raw)) return null;
  const provider = normalizeByokProvider(trimText(raw.provider, 40)) as ByokProviderSlug;
  if (!VALID_BYOK_PROVIDERS.has(provider)) return null;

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
    updated_at: trimText(raw.updated_at, 64) || now,
  };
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

  const { data, error } = await supabase
    .from('maker_provider_connections')
    .select(SAFE_CONNECTION_COLUMNS)
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        ok: true,
        connections: [] as ByokConnectionRecord[],
        cloudEncryptionAvailable: isCloudEncryptionConfigured(),
        schema0006Applied: false,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(error, 'Unable to load BYOK connections.') },
      { status: 400 }
    );
  }

  const connectionsRaw = (data ?? [])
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
  const connections = Array.from(dedupedByProvider.values());

  return NextResponse.json({
    ok: true,
    connections,
    cloudEncryptionAvailable: isCloudEncryptionConfigured(),
    schema0006Applied: true,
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
  const providerRaw = normalizeByokProvider(trimText(body.provider, 40)) as ByokProviderSlug;
  if (!VALID_BYOK_PROVIDERS.has(providerRaw)) {
    return NextResponse.json(
      {
        error:
          'provider must be one of gemini_veo, higgsfield, fal_ai, runway, openrouter, or openai.',
      },
      { status: 400 }
    );
  }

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

  const rawApiKey =
    typeof body.apiKey === 'string'
      ? body.apiKey.trim()
      : typeof body.api_key === 'string'
        ? body.api_key.trim()
        : '';

  if (
    providerRaw === 'gemini_veo' &&
    rawApiKey.length > 0 &&
    !isValidGeminiApiKeyFormat(rawApiKey)
  ) {
    return NextResponse.json(
      {
        error:
          'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza" (20–256 printable characters, no whitespace).',
      },
      { status: 400 }
    );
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

    if (rawApiKey.length < 8 || rawApiKey.length > 512) {
      return NextResponse.json(
        { error: 'A valid API key (8–512 characters) is required for encrypted cloud storage.' },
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
    updated_at: now,
  };

  const { data: upsertedRow, error: upsertError } = await supabase
    .from('maker_provider_connections')
    .upsert(
      {
        user_id: user.id,
        provider: providerRaw,
        storage_mode: storageRaw,
        key_hint: keyHint,
        encrypted_key_ciphertext: encryptedCiphertext,
        is_active: isActive,
        updated_at: now,
      },
      { onConflict: 'user_id,provider' }
    )
    .select(SAFE_CONNECTION_COLUMNS)
    .single();

  if (upsertError) {
    if (isMissingSchemaError(upsertError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        cloudEncryptionAvailable: cloudAvailable,
        connection: syntheticConnection,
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
  const providerRaw = normalizeByokProvider(
    searchParams.get('provider') ?? trimText(parsedBody.data.provider, 40)
  ) as ByokProviderSlug;

  if (!VALID_BYOK_PROVIDERS.has(providerRaw)) {
    return NextResponse.json(
      { error: 'A valid BYOK provider query parameter is required.' },
      { status: 400 }
    );
  }

  const { error: deleteError } = await supabase
    .from('maker_provider_connections')
    .delete()
    .eq('user_id', user.id)
    .in('provider', [...getProviderLookupAliases(providerRaw)]);

  if (deleteError) {
    if (isMissingSchemaError(deleteError)) {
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
