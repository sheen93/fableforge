import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  normalizeGeminiByokProviderAlias,
  parseGeminiOmniInteractionResponse,
  validateGeminiMediaDownloadUri,
  validateGeminiMediaProxyTarget,
} from '@/lib/forge/gemini-omni-protocol';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import {
  isR2VaultConfigured,
  isValidOwnedTakeR2Key,
  signR2VaultGetUrl,
} from '@/lib/forge/r2-vault-sigv4';
import { resolveManagedEngineKey } from '@/lib/forge/spark-credit-server';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';

const SAFE_VIDEO_MIME_RE = /^video\/[a-z0-9.+-]+$/i;
const FORWARDED_ERROR_STATUSES = new Set<number>([400, 401, 403, 404, 410, 429]);
const STREAM_CHUNK_BYTES = 64 * 1024;

const MISSING_GEMINI_KEY_MESSAGE =
  'A valid Gemini API key ("AQ." or "AIza") is required to stream generated media.';

function normalizeMediaProvider(raw: string): string {
  return normalizeGeminiByokProviderAlias(raw);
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

function buildSafeVideoHeaders(
  safeContentType: string,
  contentLength: string | null
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': safeContentType,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline; filename="fableforge-take.mp4"',
  };
  if (contentLength && /^\d+$/.test(contentLength)) {
    headers['Content-Length'] = contentLength;
  }
  return headers;
}

async function streamFileUriResponse(
  fileUrl: string,
  apiKey: string
): Promise<NextResponse> {
  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(fileUrl, {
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
    headers: buildSafeVideoHeaders(
      safeContentType,
      upstreamRes.headers.get('content-length')?.trim() ?? null
    ),
  });
}

function streamBufferAsVideo(videoBuffer: Buffer, safeMime: string): NextResponse {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < videoBuffer.byteLength; offset += STREAM_CHUNK_BYTES) {
        const end = Math.min(offset + STREAM_CHUNK_BYTES, videoBuffer.byteLength);
        controller.enqueue(videoBuffer.subarray(offset, end));
      }
      controller.close();
    },
  });

  return new NextResponse(stream, {
    status: 200,
    headers: buildSafeVideoHeaders(safeMime, String(videoBuffer.byteLength)),
  });
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const requestedTakeId = trimText(body.takeId ?? body.take_id, 64);
  const requestedSeriesId = extractSeriesId(body);

  // Sovereign R2 Shot Vault fast-path: zero Google API key needed for vaulted takes
  if (
    UUID_RE.test(requestedTakeId) &&
    UUID_RE.test(requestedSeriesId) &&
    isR2VaultConfigured()
  ) {
    const r2Auth = await authorizeForgeSeriesAccess(requestedSeriesId);
    if (!r2Auth.ok) return r2Auth.response;

    const { data: r2TakeRow, error: r2TakeErr } = await r2Auth.db
      .from('forge_shot_takes')
      .select('id, series_id, r2_object_key, storage_status')
      .eq('id', requestedTakeId)
      .eq('series_id', requestedSeriesId)
      .maybeSingle();

    if (r2TakeErr && !isMissingColumnError(r2TakeErr) && !isMissingSchemaError(r2TakeErr)) {
      console.warn('[api/forge/render/media] R2 metadata lookup warning:', r2TakeErr.message);
    }

    if (
      !r2TakeErr &&
      r2TakeRow &&
      isRecord(r2TakeRow) &&
      typeof r2TakeRow.r2_object_key === 'string' &&
      r2TakeRow.storage_status === 'r2_synced' &&
      isValidOwnedTakeR2Key(r2TakeRow.r2_object_key.trim(), requestedSeriesId)
    ) {
      try {
        const signedR2Url = signR2VaultGetUrl(r2TakeRow.r2_object_key.trim(), 900);
        const r2Res = await fetch(signedR2Url, {
          method: 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(45_000),
        });
        if (r2Res.ok && r2Res.body) {
          const rawCt =
            r2Res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
          const safeCt =
            SAFE_VIDEO_MIME_RE.test(rawCt) || rawCt === 'application/octet-stream'
              ? rawCt
              : 'video/mp4';
          return new NextResponse(r2Res.body, {
            status: 200,
            headers: buildSafeVideoHeaders(
              safeCt,
              r2Res.headers.get('content-length')?.trim() ?? null
            ),
          });
        }
        console.warn(
          '[api/forge/render/media] R2 stream fetch non-OK, falling back:',
          r2Res.status
        );
      } catch (r2Err) {
        console.warn(
          '[api/forge/render/media] R2 stream fetch error, falling back:',
          r2Err instanceof Error ? r2Err.message : 'R2 stream error'
        );
      }
    }
  }

  const rawUri =
    typeof body.mediaUri === 'string'
      ? body.mediaUri
      : typeof body.media_uri === 'string'
        ? body.media_uri
        : '';
  const rawInteractionId =
    typeof body.interactionId === 'string'
      ? body.interactionId
      : typeof body.interaction_id === 'string'
        ? body.interaction_id
        : '';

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
      .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
      .eq('user_id', authPrecheck.user.id)
      .in('provider', [...getProviderLookupAliases('gemini_veo')])
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);

    const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
    if (error) {
      if (!isMissingSchemaError(error)) {
        console.warn('[api/forge/render/media] cloud key lookup warning:', error.message);
      }
    } else if (isRecord(row) && typeof row.encrypted_key_ciphertext === 'string') {
      try {
        apiKey = decryptByokKey(row.encrypted_key_ciphertext);
      } catch (err) {
        console.warn(
          '[api/forge/render/media] unable to decrypt stored BYOK key:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  let target: { kind: 'file' | 'interaction'; url: string };

  if (apiKey) {
    if (!isValidGeminiApiKeyFormat(apiKey)) {
      return NextResponse.json({ error: MISSING_GEMINI_KEY_MESSAGE }, { status: 400 });
    }
    try {
      target = validateGeminiMediaProxyTarget({
        mediaUri: rawUri,
        interactionId: rawInteractionId,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid Gemini media URI.';
      return NextResponse.json({ error: message }, { status: 400 });
    }
  } else {
    // Take-Bound Managed Streaming Guard: require owned Spark Credits take with matching target
    const takeId = trimText(body.takeId ?? body.take_id, 64);
    const seriesId = extractSeriesId(body);
    if (!UUID_RE.test(takeId) || !UUID_RE.test(seriesId)) {
      return NextResponse.json({ error: MISSING_GEMINI_KEY_MESSAGE }, { status: 400 });
    }

    const auth = await authorizeForgeSeriesAccess(seriesId);
    if (!auth.ok) return auth.response;

    const { data: takeRow, error: takeErr } = await auth.db
      .from('forge_shot_takes')
      .select(
        'id, series_id, billing_mode, provider_job_id, preview_video_url, provider_status_url, dialect_payload'
      )
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (takeErr) {
      if (isMissingColumnError(takeErr) || isMissingSchemaError(takeErr)) {
        return NextResponse.json(
          { error: 'Managed streaming requires the latest Spark Credits schema.' },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(takeErr, 'Unable to verify take record.') },
        { status: 400 }
      );
    }

    if (!takeRow || !isRecord(takeRow)) {
      return NextResponse.json(
        { error: 'Take record not found in this series.' },
        { status: 404 }
      );
    }

    if (takeRow.billing_mode !== 'spark_credits') {
      return NextResponse.json(
        { error: 'Managed streaming is only available for Spark Credits takes.' },
        { status: 403 }
      );
    }

    const rowPreviewUri =
      typeof takeRow.preview_video_url === 'string'
        ? takeRow.preview_video_url.trim()
        : '';
    const rowStatusUri =
      typeof takeRow.provider_status_url === 'string'
        ? takeRow.provider_status_url.trim()
        : '';
    const rowJobId =
      typeof takeRow.provider_job_id === 'string'
        ? takeRow.provider_job_id.trim()
        : '';
    const dialectRecord = isRecord(takeRow.dialect_payload)
      ? takeRow.dialect_payload
      : null;
    const dialectInteractionId =
      dialectRecord && typeof dialectRecord.interactionId === 'string'
        ? dialectRecord.interactionId.trim()
        : '';

    const trimmedRawUri = rawUri.trim();
    if (
      trimmedRawUri &&
      trimmedRawUri !== rowPreviewUri &&
      trimmedRawUri !== rowStatusUri
    ) {
      return NextResponse.json(
        { error: 'Requested media target does not match this Spark Credits take.' },
        { status: 403 }
      );
    }

    const trimmedRawInteractionId = rawInteractionId.trim();
    if (
      trimmedRawInteractionId &&
      trimmedRawInteractionId !== rowJobId &&
      trimmedRawInteractionId !== dialectInteractionId
    ) {
      return NextResponse.json(
        { error: 'Requested interaction does not match this Spark Credits take.' },
        { status: 403 }
      );
    }

    try {
      target = validateGeminiMediaProxyTarget({
        mediaUri: rowPreviewUri || rowStatusUri || '',
        interactionId: rowJobId || '',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Invalid Gemini media URI.';
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const managed = resolveManagedEngineKey('gemini_veo');
    if (!managed.configured || !managed.apiKey) {
      return NextResponse.json(
        { error: 'Managed video preview streaming is temporarily unavailable.' },
        { status: 503 }
      );
    }
    apiKey = managed.apiKey;
  }

  if (target.kind === 'file') {
    return streamFileUriResponse(target.url, apiKey);
  }

  let interactionRes: Response;
  try {
    interactionRes = await fetch(target.url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
      headers: {
        'x-goog-api-key': apiKey,
      },
    });
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : 'Unable to reach Gemini interactions endpoint.',
      [apiKey]
    );
    return NextResponse.json(
      { error: `Media proxy request failed: ${safeMsg}` },
      { status: 502 }
    );
  }

  if (!interactionRes.ok) {
    const rawErr = await interactionRes.text();
    const safeErr = extractUpstreamErrorMessage(rawErr, apiKey);
    const responseStatus = FORWARDED_ERROR_STATUSES.has(interactionRes.status)
      ? interactionRes.status
      : 502;
    return NextResponse.json({ error: safeErr }, { status: responseStatus });
  }

  let interactionJson: unknown;
  try {
    interactionJson = (await interactionRes.json()) as unknown;
  } catch (err) {
    console.warn(
      '[api/forge/render/media] invalid interaction JSON:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return NextResponse.json(
      { error: 'Gemini Omni returned unreadable interaction JSON.' },
      { status: 502 }
    );
  }

  const parsed = parseGeminiOmniInteractionResponse(interactionJson);
  if (parsed.status === 'running') {
    return NextResponse.json(
      { error: 'Gemini Omni render is still in progress. Try again in a few seconds.' },
      { status: 409 }
    );
  }
  if (parsed.status === 'failed') {
    return NextResponse.json(
      {
        error: redactSecrets(
          parsed.errorMessage ?? 'Gemini Omni render failed.',
          [apiKey]
        ).slice(0, 360),
      },
      { status: 422 }
    );
  }

  if (parsed.mediaUri) {
    let validatedFileUri: string;
    try {
      validatedFileUri = validateGeminiMediaDownloadUri(parsed.mediaUri);
    } catch (err) {
      console.warn('[api/forge/render/media] Rejected nested file URI:', err);
      return NextResponse.json(
        { error: 'Gemini Omni returned a media file URI outside the allowlist.' },
        { status: 502 }
      );
    }
    return streamFileUriResponse(validatedFileUri, apiKey);
  }

  if (parsed.inlineVideoBase64) {
    const withoutPrefix = parsed.inlineVideoBase64.includes(',')
      ? parsed.inlineVideoBase64.slice(parsed.inlineVideoBase64.indexOf(',') + 1)
      : parsed.inlineVideoBase64;
    const cleanBase64 = withoutPrefix.replace(/\s+/g, '');
    const videoBuffer = Buffer.from(cleanBase64, 'base64');
    if (videoBuffer.byteLength === 0) {
      return NextResponse.json(
        { error: 'Gemini Omni returned an empty inline video payload.' },
        { status: 502 }
      );
    }
    const rawMime = (parsed.inlineVideoMimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const safeMime = SAFE_VIDEO_MIME_RE.test(rawMime) ? rawMime : 'video/mp4';
    return streamBufferAsVideo(videoBuffer, safeMime);
  }

  return NextResponse.json(
    { error: 'Gemini Omni interaction completed without returning playable video data.' },
    { status: 502 }
  );
}
