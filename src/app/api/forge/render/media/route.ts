import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  isValidGeminiApiKeyFormat,
  validateGeminiMediaDownloadUri,
} from '@/lib/forge/gemini-omni-protocol';
import {
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
} from '@/lib/forge/ownership';
import { isMissingSchemaError } from '@/lib/supabase/errors';

const SAFE_VIDEO_MIME_RE = /^video\/[a-z0-9.+-]+$/i;
const FORWARDED_ERROR_STATUSES = new Set<number>([400, 401, 403, 404, 410, 429]);

const MISSING_GEMINI_KEY_MESSAGE =
  'A valid Gemini API key ("AQ." or "AIza") is required to stream generated media.';

function normalizeMediaProvider(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (clean === 'gemini' || clean === 'veo') {
    return 'gemini_veo';
  }
  return clean;
}

function extractUpstreamErrorMessage(rawText: string, apiKey: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return 'Upstream Gemini media download returned an error.';
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (isRecord(parsed)) {
      const candidate =
        (isRecord(parsed.error) && typeof parsed.error.message === 'string'
          ? parsed.error.message
          : null) ??
        (typeof parsed.message === 'string' ? parsed.message : null) ??
        (typeof parsed.detail === 'string' ? parsed.detail : null) ??
        (typeof parsed.error === 'string' ? parsed.error : null);
      if (candidate) {
        return redactSecrets(candidate, [apiKey]).slice(0, 360);
      }
    }
  } catch (parseErr) {
    console.warn('[api/forge/render/media] non-JSON upstream error payload:', parseErr);
  }
  return redactSecrets(trimmed, [apiKey]).slice(0, 360);
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const rawUri =
    typeof body.mediaUri === 'string'
      ? body.mediaUri
      : typeof body.media_uri === 'string'
        ? body.media_uri
        : '';

  let validatedUri: string;
  try {
    validatedUri = validateGeminiMediaDownloadUri(rawUri);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid Gemini media URI.';
    return NextResponse.json({ error: message }, { status: 400 });
  }

  if (body.provider !== undefined && body.provider !== null) {
    if (typeof body.provider !== 'string') {
      return NextResponse.json({ error: 'provider must be a string.' }, { status: 400 });
    }
    const rawProvider = body.provider.trim();
    if (rawProvider && normalizeMediaProvider(rawProvider) !== 'gemini_veo') {
      return NextResponse.json(
        { error: 'Media proxy supports only Gemini Omni (gemini_veo) media URIs.' },
        { status: 400 }
      );
    }
  }

  let apiKey = '';
  const headerKey = request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const headerProvider = rawHeaderProvider
    ? normalizeMediaProvider(rawHeaderProvider)
    : '';

  if (headerKey && (!headerProvider || headerProvider === 'gemini_veo')) {
    apiKey = headerKey;
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
    apiKey = body.apiKey.trim();
  } else if (isCloudEncryptionConfigured()) {
    const { data, error } = await authPrecheck.supabase
      .from('maker_provider_connections')
      .select('encrypted_key_ciphertext, storage_mode, is_active')
      .eq('user_id', authPrecheck.user.id)
      .eq('provider', 'gemini_veo')
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .maybeSingle();

    if (error) {
      if (!isMissingSchemaError(error)) {
        console.warn('[api/forge/render/media] cloud key lookup warning:', error.message);
      }
    } else if (isRecord(data) && typeof data.encrypted_key_ciphertext === 'string') {
      try {
        apiKey = decryptByokKey(data.encrypted_key_ciphertext);
      } catch (err) {
        console.warn(
          '[api/forge/render/media] unable to decrypt stored BYOK key:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  if (!apiKey || !isValidGeminiApiKeyFormat(apiKey)) {
    return NextResponse.json({ error: MISSING_GEMINI_KEY_MESSAGE }, { status: 400 });
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(validatedUri, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
      headers: {
        'x-goog-api-key': apiKey,
      },
    });
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : 'Unable to reach Gemini media endpoint.',
      [apiKey]
    );
    return NextResponse.json(
      { error: `Media proxy request failed: ${safeMsg}` },
      { status: 502 }
    );
  }

  if (!upstreamRes.ok) {
    const rawErr = await upstreamRes.text();
    const safeErr = extractUpstreamErrorMessage(rawErr, apiKey);
    const responseStatus = FORWARDED_ERROR_STATUSES.has(upstreamRes.status)
      ? upstreamRes.status
      : 502;
    return NextResponse.json({ error: safeErr }, { status: responseStatus });
  }

  if (!upstreamRes.body) {
    return NextResponse.json(
      { error: 'Gemini media endpoint returned an empty response body.' },
      { status: 502 }
    );
  }

  const rawContentType =
    upstreamRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  const safeContentType =
    SAFE_VIDEO_MIME_RE.test(rawContentType) || rawContentType === 'application/octet-stream'
      ? rawContentType
      : 'video/mp4';

  return new NextResponse(upstreamRes.body, {
    status: 200,
    headers: {
      'Content-Type': safeContentType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
