import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  resolveFfmpegWorkerConfig,
  verifyScopedClipProxyToken,
} from '@/lib/forge/ffmpeg-worker-protocol';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  parseGeminiOmniInteractionResponse,
  validateGeminiMediaDownloadUri,
  validateGeminiMediaProxyTarget,
} from '@/lib/forge/gemini-omni-protocol';
import { isRecord, UUID_RE } from '@/lib/forge/ownership';
import { resolveManagedEngineKey } from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SAFE_VIDEO_MIME_RE = /^video\/[a-z0-9.+-]+$/i;
const FORWARDED_ERROR_STATUSES = new Set<number>([400, 401, 403, 404, 410, 429]);
const STREAM_CHUNK_BYTES = 64 * 1024;
const DIGITS_ONLY_RE = /^\d+$/;

function buildSafeClipHeaders(
  safeContentType: string,
  contentLength: string | null
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': safeContentType,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline; filename="fableforge-clip.mp4"',
  };
  if (contentLength && DIGITS_ONLY_RE.test(contentLength)) {
    headers['Content-Length'] = contentLength;
  }
  return headers;
}

function extractUpstreamErrorMessage(rawText: string, apiKey: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return 'Upstream media endpoint returned an error.';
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
        return redactSecrets(candidate, [apiKey]).slice(0, 320);
      }
    }
  } catch (parseErr) {
    console.warn('[api/forge/finish/clip-proxy] non-JSON upstream error payload:', parseErr);
  }
  return redactSecrets(trimmed, [apiKey]).slice(0, 320);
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
      err instanceof Error ? err.message : 'Unable to reach media endpoint.',
      [apiKey]
    );
    return NextResponse.json(
      { error: `Clip proxy request failed: ${safeMsg}` },
      { status: 502 }
    );
  }

  if (!upstreamRes.ok) {
    const rawErr = await upstreamRes.text().catch((readErr: unknown) => {
      console.warn('[api/forge/finish/clip-proxy] unable to read upstream error body:', readErr);
      return '';
    });
    const safeErr = extractUpstreamErrorMessage(rawErr, apiKey);
    const status = FORWARDED_ERROR_STATUSES.has(upstreamRes.status)
      ? upstreamRes.status
      : 502;
    return NextResponse.json({ error: safeErr }, { status });
  }

  if (!upstreamRes.body) {
    return NextResponse.json(
      { error: 'Upstream media endpoint returned an empty body.' },
      { status: 502 }
    );
  }

  const rawContentType =
    upstreamRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  const safeContentType = SAFE_VIDEO_MIME_RE.test(rawContentType)
    ? rawContentType
    : 'video/mp4';

  return new NextResponse(upstreamRes.body, {
    status: 200,
    headers: buildSafeClipHeaders(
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
    headers: buildSafeClipHeaders(safeMime, String(videoBuffer.byteLength)),
  });
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const takeId = (params.get('takeId') ?? '').trim();
  const jobId = (params.get('jobId') ?? '').trim();
  const expRaw = (params.get('exp') ?? '').trim();
  const sig = (params.get('sig') ?? '').trim();

  const workerConfig = resolveFfmpegWorkerConfig();
  if (!workerConfig.workerSecret) {
    return NextResponse.json(
      { error: 'Clip streaming proxy is temporarily unavailable.' },
      { status: 503 }
    );
  }

  const expiresAtSec = DIGITS_ONLY_RE.test(expRaw) ? Number.parseInt(expRaw, 10) : 0;
  const sigValid = verifyScopedClipProxyToken(
    { takeId, jobId, expiresAtSec, sig },
    workerConfig.workerSecret
  );
  if (!sigValid) {
    return NextResponse.json(
      { error: 'Invalid or expired clip proxy signature.' },
      { status: 401 }
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'Clip streaming proxy is temporarily unavailable.' },
      { status: 503 }
    );
  }

  const primaryTakeRes = await admin
    .from('forge_shot_takes')
    .select(
      'id, series_id, platform_slug, billing_mode, provider_job_id, preview_video_url, provider_status_url, dialect_payload'
    )
    .eq('id', takeId)
    .maybeSingle();

  let takeData: unknown = primaryTakeRes.data;
  let takeError = primaryTakeRes.error;
  let billingModeDefaulted = false;

  if (takeError && isMissingColumnError(takeError)) {
    billingModeDefaulted = true;
    const fallbackTakeRes = await admin
      .from('forge_shot_takes')
      .select(
        'id, series_id, platform_slug, provider_job_id, preview_video_url, provider_status_url, dialect_payload'
      )
      .eq('id', takeId)
      .maybeSingle();
    takeData = fallbackTakeRes.data;
    takeError = fallbackTakeRes.error;
  }

  if (takeError) {
    console.warn('[api/forge/finish/clip-proxy] take lookup failed:', takeError.message);
    return NextResponse.json(
      { error: 'Unable to locate referenced shot take.' },
      { status: 500 }
    );
  }

  if (!takeData || !isRecord(takeData)) {
    return NextResponse.json(
      { error: 'Referenced shot take was not found.' },
      { status: 404 }
    );
  }

  const takeRow = takeData;
  const seriesId = typeof takeRow.series_id === 'string' ? takeRow.series_id.trim() : '';
  const billingMode = billingModeDefaulted
    ? 'byok'
    : typeof takeRow.billing_mode === 'string'
      ? takeRow.billing_mode.trim()
      : 'byok';

  if (!UUID_RE.test(seriesId)) {
    return NextResponse.json(
      { error: 'Referenced shot take has an invalid series association.' },
      { status: 404 }
    );
  }

  let apiKey = '';
  if (billingMode === 'spark_credits') {
    const managed = resolveManagedEngineKey('gemini_veo');
    if (!managed.configured || !managed.apiKey) {
      return NextResponse.json(
        { error: 'Managed clip streaming is temporarily unavailable.' },
        { status: 503 }
      );
    }
    apiKey = managed.apiKey;
  } else {
    const { data: seriesRow, error: seriesErr } = await admin
      .from('series')
      .select('creator_id')
      .eq('id', seriesId)
      .maybeSingle();

    if (seriesErr || !isRecord(seriesRow) || typeof seriesRow.creator_id !== 'string') {
      if (seriesErr) {
        console.warn('[api/forge/finish/clip-proxy] series lookup warning:', seriesErr.message);
      }
      return NextResponse.json(
        { error: 'Unable to resolve owner credentials for this clip.' },
        { status: 403 }
      );
    }

    const { data: creatorRow, error: creatorErr } = await admin
      .from('creators')
      .select('auth_user_id')
      .eq('id', seriesRow.creator_id)
      .maybeSingle();

    const ownerAuthUserId =
      isRecord(creatorRow) && typeof creatorRow.auth_user_id === 'string'
        ? creatorRow.auth_user_id.trim()
        : '';

    if (creatorErr || !UUID_RE.test(ownerAuthUserId) || !isCloudEncryptionConfigured()) {
      if (creatorErr) {
        console.warn('[api/forge/finish/clip-proxy] creator lookup warning:', creatorErr.message);
      }
      return NextResponse.json(
        { error: 'Cloud Synced Gemini credentials are unavailable for this take.' },
        { status: 403 }
      );
    }

    const { data: keyRows, error: keyErr } = await admin
      .from('maker_provider_connections')
      .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
      .eq('user_id', ownerAuthUserId)
      .in('provider', [...getProviderLookupAliases('gemini_veo')])
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);

    if (keyErr) {
      if (!isMissingSchemaError(keyErr)) {
        console.warn('[api/forge/finish/clip-proxy] key lookup warning:', keyErr.message);
      }
      return NextResponse.json(
        { error: 'Cloud Synced Gemini credentials are unavailable for this take.' },
        { status: 403 }
      );
    }

    const keyRow = Array.isArray(keyRows) && keyRows.length > 0 ? keyRows[0] : null;
    if (!isRecord(keyRow) || typeof keyRow.encrypted_key_ciphertext !== 'string') {
      return NextResponse.json(
        { error: 'Cloud Synced Gemini credentials are unavailable for this take.' },
        { status: 403 }
      );
    }

    try {
      apiKey = decryptByokKey(keyRow.encrypted_key_ciphertext);
    } catch (err) {
      console.warn(
        '[api/forge/finish/clip-proxy] key decryption warning:',
        redactSecrets(err instanceof Error ? err.message : 'decrypt error')
      );
      return NextResponse.json(
        { error: 'Unable to unlock Cloud Synced Gemini credentials for this take.' },
        { status: 403 }
      );
    }

    if (!isValidGeminiApiKeyFormat(apiKey)) {
      return NextResponse.json(
        { error: 'Cloud Synced Gemini credentials are invalid for this take.' },
        { status: 403 }
      );
    }
  }

  const rowPreviewUri =
    typeof takeRow.preview_video_url === 'string' ? takeRow.preview_video_url.trim() : '';
  const rowStatusUri =
    typeof takeRow.provider_status_url === 'string' ? takeRow.provider_status_url.trim() : '';
  const rowJobId =
    typeof takeRow.provider_job_id === 'string' ? takeRow.provider_job_id.trim() : '';
  const dialectRec = isRecord(takeRow.dialect_payload) ? takeRow.dialect_payload : null;
  const dialectInteractionId =
    dialectRec && typeof dialectRec.interactionId === 'string'
      ? dialectRec.interactionId.trim()
      : '';

  let target: { kind: 'file' | 'interaction'; url: string };
  try {
    target = validateGeminiMediaProxyTarget({
      mediaUri: rowPreviewUri || rowStatusUri || '',
      interactionId: rowJobId || dialectInteractionId || '',
    });
  } catch (err) {
    console.warn('[api/forge/finish/clip-proxy] invalid Gemini target:', err);
    return NextResponse.json(
      { error: 'This shot take does not reference a valid streamable clip.' },
      { status: 400 }
    );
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
      err instanceof Error ? err.message : 'Unable to reach media interactions endpoint.',
      [apiKey]
    );
    return NextResponse.json(
      { error: `Clip proxy request failed: ${safeMsg}` },
      { status: 502 }
    );
  }

  if (!interactionRes.ok) {
    const rawErr = await interactionRes.text().catch((readErr: unknown) => {
      console.warn(
        '[api/forge/finish/clip-proxy] unable to read upstream interaction error:',
        readErr
      );
      return '';
    });
    const safeErr = extractUpstreamErrorMessage(rawErr, apiKey);
    const status = FORWARDED_ERROR_STATUSES.has(interactionRes.status)
      ? interactionRes.status
      : 502;
    return NextResponse.json({ error: safeErr }, { status });
  }

  let interactionJson: unknown;
  try {
    interactionJson = (await interactionRes.json()) as unknown;
  } catch (err) {
    console.warn(
      '[api/forge/finish/clip-proxy] unreadable interaction JSON:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return NextResponse.json(
      { error: 'Upstream media service returned unreadable JSON.' },
      { status: 502 }
    );
  }

  const parsed = parseGeminiOmniInteractionResponse(interactionJson);
  if (parsed.status === 'running') {
    return NextResponse.json(
      { error: 'Video take is still rendering and is not ready for assembly yet.' },
      { status: 409 }
    );
  }
  if (parsed.status === 'failed') {
    return NextResponse.json(
      {
        error: redactSecrets(parsed.errorMessage ?? 'Video render failed.', [apiKey]).slice(
          0,
          320
        ),
      },
      { status: 422 }
    );
  }

  if (parsed.mediaUri) {
    let validatedFileUri: string;
    try {
      validatedFileUri = validateGeminiMediaDownloadUri(parsed.mediaUri);
    } catch (err) {
      console.warn('[api/forge/finish/clip-proxy] rejected nested media URI:', err);
      return NextResponse.json(
        { error: 'Upstream media service returned a disallowed file URI.' },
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
        { error: 'Upstream media service returned an empty inline video.' },
        { status: 502 }
      );
    }
    const rawMime =
      (parsed.inlineVideoMimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const safeMime = SAFE_VIDEO_MIME_RE.test(rawMime) ? rawMime : 'video/mp4';
    return streamBufferAsVideo(videoBuffer, safeMime);
  }

  return NextResponse.json(
    { error: 'Video take completed without returning playable video data.' },
    { status: 502 }
  );
}
