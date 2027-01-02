/**
 * Nidavellir serverless GPU studio pass API (`GET` job status & `POST` dispatch).
 * Enforces strict auth-first, rate limiting, ownership checks, 30m presigned R2 GET/PUT URLs,
 * Spark hold/release saga, and smart fallback to Runware / fal.ai when no GPU worker is configured.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  cleanFalApiKey,
  submitRunwareLipsyncTask,
  validateFalQueueControlUrl,
} from '@/lib/forge/bifrost-server-adapters';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import { NIDAVELLIR_PASS_META_BY_TYPE } from '@/lib/forge/nidavellir-contract';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  FORGE_PRIVATE_NO_STORE_HEADERS,
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import {
  buildCanonicalTakeR2Key,
  isR2VaultConfigured,
  isValidOwnedVaultAssetR2Key,
  isValidPrivateVaultObjectKey,
  resolveVaultOrHttpsAssetUrl,
  signR2VaultPutUrl,
} from '@/lib/forge/r2-vault-sigv4';
import { NIDAVELLIR_PASS_SPARK_COSTS } from '@/lib/forge/spark-credit-pricing';
import {
  releaseSparkHoldRpc,
  reserveSparkCreditsRpc,
  resolveManagedEngineKey,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import type { NidavellirPassType } from '@/lib/types/phase6-odin-bridge.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_KEYS = 500;
const userTimestamps = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  if (userTimestamps.size > MAX_RATE_KEYS) {
    for (const [k, stamps] of userTimestamps.entries()) {
      const fresh = stamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) userTimestamps.delete(k);
      else userTimestamps.set(k, fresh);
    }
  }
  const existing = (userTimestamps.get(userId) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= RATE_LIMIT_MAX) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    userTimestamps.set(userId, existing);
    return { allowed: false, retryAfterSec };
  }
  existing.push(now);
  userTimestamps.set(userId, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function isNidavellirPassType(raw: string): raw is NidavellirPassType {
  return Object.prototype.hasOwnProperty.call(NIDAVELLIR_PASS_META_BY_TYPE, raw);
}

function validateSafeWorkerUrl(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    if (isBlockedHostnameOrIp(parsed.hostname)) return null;
    return parsed;
  } catch (err) {
    void err;
    return null;
  }
}

function isWorkerConfigured(): { url: URL; apiKey: string; webhookSecret: string } | null {
  const rawUrl = (process.env.NIDAVELLIR_WORKER_URL ?? '').trim();
  const apiKey = (process.env.NIDAVELLIR_WORKER_API_KEY ?? '').trim();
  const webhookSecret = (process.env.NIDAVELLIR_WEBHOOK_SECRET ?? '').trim();
  if (!rawUrl || apiKey.length < 8) return null;
  const url = validateSafeWorkerUrl(rawUrl);
  if (!url) return null;
  return { url, apiKey, webhookSecret };
}

function jsonPrivate(payload: unknown, status = 200, extraHeaders?: Record<string, string>): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: {
      ...FORGE_PRIVATE_NO_STORE_HEADERS,
      ...(extraHeaders ?? {}),
    },
  });
}

function resolveOwnedInputAssetUrl(
  rawInput: string | null | undefined,
  seriesId: string,
  shotId: string
): string | null {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    return resolveVaultOrHttpsAssetUrl(trimmed, 1800);
  }
  if (!isValidPrivateVaultObjectKey(trimmed)) return null;
  if (!isValidOwnedVaultAssetR2Key(trimmed, seriesId, shotId)) {
    // Permit shared builtin motion rigs (`motion-rigs/<slug>.mp4`)
    if (!/^motion-rigs\/[a-z0-9_-]{3,80}\.mp4$/.test(trimmed)) {
      return null;
    }
  }
  return resolveVaultOrHttpsAssetUrl(trimmed, 1800);
}

async function resolveFallbackProviderKey(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
  provider: 'runware' | 'fal_ai';
}): Promise<string | null> {
  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const headerProv = (params.request.headers.get('x-ff-byok-provider') ?? '').trim().toLowerCase();
  if (headerKey.length >= 6 && headerProv === params.provider) {
    return headerKey;
  }

  if (isCloudEncryptionConfigured()) {
    const { data, error } = await params.supabase
      .from('maker_provider_connections')
      .select('encrypted_key_ciphertext, is_active, storage_mode, updated_at')
      .eq('user_id', params.userId)
      .eq('provider', params.provider)
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);

    if (!error && Array.isArray(data) && isRecord(data[0]) && typeof data[0].encrypted_key_ciphertext === 'string') {
      try {
        return decryptByokKey(data[0].encrypted_key_ciphertext);
      } catch (err) {
        console.warn(
          '[api/forge/nidavellir] decrypt warning:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  const managed = resolveManagedEngineKey(params.provider === 'runware' ? 'runware' : 'fal_queue');
  return managed.configured ? managed.apiKey : null;
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const { searchParams } = request.nextUrl;
  const seriesId = extractSeriesId({}, searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const workerConfigured = Boolean(isWorkerConfigured());
  const shotId = (
    searchParams.get('shotId') ??
    searchParams.get('shotCardId') ??
    searchParams.get('shot_card_id') ??
    ''
  ).trim();
  const jobId = (searchParams.get('jobId') ?? searchParams.get('job_id') ?? '').trim();

  let query = auth.db
    .from('nidavellir_render_jobs')
    .select(
      'id, series_id, shot_card_id, parent_take_id, output_take_id, pass_type, gpu_tier, billing_rail, spark_cost, status, output_r2_key, actual_cost_usd, error_message, created_at, updated_at, completed_at'
    )
    .eq('user_id', auth.user.id)
    .eq('series_id', seriesId)
    .order('created_at', { ascending: false })
    .limit(40);

  if (shotId && UUID_RE.test(shotId)) {
    query = query.eq('shot_card_id', shotId);
  }
  if (jobId && UUID_RE.test(jobId)) {
    query = query.eq('id', jobId);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingSchemaError(error) || isMissingColumnError(error)) {
      return jsonPrivate({
        ok: true,
        workerConfigured,
        schema0023Missing: true,
        job: null,
        jobs: [],
      });
    }
    return jsonPrivate(
      { ok: false, error: getReadableSupabaseError(error, 'Unable to load studio pass jobs.') },
      400
    );
  }

  const jobs = Array.isArray(data) ? data : [];
  return jsonPrivate({
    ok: true,
    workerConfigured,
    schema0023Missing: false,
    job: jobs[0] ?? null,
    jobs,
  });
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    return jsonPrivate(
      { ok: false, error: 'Too many studio pass requests. Please wait a moment.' },
      429,
      { 'Retry-After': String(rate.retryAfterSec) }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const passTypeRaw = trimText(body.passType ?? body.pass_type, 40);
  if (!isNidavellirPassType(passTypeRaw)) {
    return jsonPrivate(
      { ok: false, error: 'passType must be lipsync_dub, upscale_4k, masked_inpaint, motion_transfer, or parallax_2_5d.' },
      400
    );
  }
  const passType: NidavellirPassType = passTypeRaw;
  const passMeta = NIDAVELLIR_PASS_META_BY_TYPE[passType];

  const shotId = trimText(body.shotId ?? body.shotCardId ?? body.shot_card_id, 64);
  if (!UUID_RE.test(shotId)) {
    return jsonPrivate({ ok: false, error: 'A valid shotId UUID is required.' }, 400);
  }

  let shotRow: Record<string, unknown> | null = null;
  let shotErr: { code?: string; message?: string } | null = null;
  const fullShotRes = await auth.db
    .from('forge_shot_cards')
    .select('id, series_id, episode_plan_id, visual_prompt, first_frame_url, override_dialogue_audio_url')
    .eq('id', shotId)
    .eq('series_id', seriesId)
    .maybeSingle();
  if (fullShotRes.error && isMissingColumnError(fullShotRes.error)) {
    const legacyShotRes = await auth.db
      .from('forge_shot_cards')
      .select('id, series_id, episode_plan_id, visual_prompt, first_frame_url')
      .eq('id', shotId)
      .eq('series_id', seriesId)
      .maybeSingle();
    shotRow = legacyShotRes.data as Record<string, unknown> | null;
    shotErr = legacyShotRes.error;
  } else {
    shotRow = fullShotRes.data as Record<string, unknown> | null;
    shotErr = fullShotRes.error;
  }

  if (shotErr) {
    return jsonPrivate(
      { ok: false, error: getReadableSupabaseError(shotErr, 'Unable to verify shot card.') },
      isMissingSchemaError(shotErr) ? 409 : 400
    );
  }
  if (!shotRow || !isRecord(shotRow)) {
    return jsonPrivate({ ok: false, error: 'Shot card does not belong to this series.' }, 403);
  }

  const parentTakeIdRaw = trimText(body.parentTakeId ?? body.parent_take_id, 64);
  let parentTakeId: string | null = null;
  let parentTakeR2Key: string | null = null;
  let parentTakePreviewUrl: string | null = null;
  if (parentTakeIdRaw) {
    if (!UUID_RE.test(parentTakeIdRaw)) {
      return jsonPrivate({ ok: false, error: 'parentTakeId must be a valid UUID.' }, 400);
    }
    const { data: takeRow, error: takeErr } = await auth.db
      .from('forge_shot_takes')
      .select('id, series_id, r2_object_key, preview_video_url')
      .eq('id', parentTakeIdRaw)
      .maybeSingle();
    if (takeErr && !isMissingColumnError(takeErr) && !isMissingSchemaError(takeErr)) {
      return jsonPrivate({ ok: false, error: 'Unable to verify parent take.' }, 400);
    }
    if (!takeRow || !isRecord(takeRow) || takeRow.series_id !== seriesId) {
      return jsonPrivate({ ok: false, error: 'Parent take does not belong to this series.' }, 403);
    }
    parentTakeId = String(takeRow.id);
    parentTakeR2Key =
      typeof takeRow.r2_object_key === 'string' && takeRow.r2_object_key.trim()
        ? takeRow.r2_object_key.trim()
        : null;
    parentTakePreviewUrl =
      typeof takeRow.preview_video_url === 'string' && takeRow.preview_video_url.trim()
        ? takeRow.preview_video_url.trim()
        : null;
  }

  const sourceVideoRaw = trimText(
    body.sourceVideoR2Key ?? body.sourceVideoUrl ?? parentTakeR2Key ?? parentTakePreviewUrl ?? '',
    1024
  );
  const drivingVideoRaw = trimText(body.drivingVideoR2Key ?? body.drivingVideoUrl ?? '', 1024);
  const maskRaw = trimText(body.maskR2Key ?? body.maskUrl ?? '', 1024);
  const shotOverrideAudio =
    passType === 'lipsync_dub' &&
    typeof shotRow.override_dialogue_audio_url === 'string' &&
    shotRow.override_dialogue_audio_url.trim()
      ? shotRow.override_dialogue_audio_url.trim()
      : '';
  const audioStemRaw = trimText(
    body.audioStemR2Key ?? body.audioStemUrl ?? shotOverrideAudio ?? '',
    1024
  );

  const sourceVideoUrl = sourceVideoRaw
    ? resolveOwnedInputAssetUrl(sourceVideoRaw, seriesId, shotId)
    : null;
  const drivingVideoUrl = drivingVideoRaw
    ? resolveOwnedInputAssetUrl(drivingVideoRaw, seriesId, shotId)
    : null;
  const maskUrl = maskRaw ? resolveOwnedInputAssetUrl(maskRaw, seriesId, shotId) : null;
  const audioStemUrl = audioStemRaw
    ? resolveOwnedInputAssetUrl(audioStemRaw, seriesId, shotId)
    : null;

  if (drivingVideoRaw && !drivingVideoUrl) {
    return jsonPrivate({ ok: false, error: 'Invalid or unauthorized driving video reference.' }, 403);
  }
  if (maskRaw && !maskUrl) {
    return jsonPrivate({ ok: false, error: 'Invalid or unauthorized repair mask reference.' }, 403);
  }
  if (audioStemRaw && !audioStemUrl) {
    return jsonPrivate({ ok: false, error: 'Invalid or unauthorized voice stem reference.' }, 403);
  }

  const billingModeRaw = trimText(body.billingMode ?? body.billing_mode ?? 'spark_credits', 32).toLowerCase();
  const billingRail: 'spark_credits' | 'byok' =
    billingModeRaw === 'byok' ? 'byok' : 'spark_credits';
  const sparkCost = billingRail === 'spark_credits' ? NIDAVELLIR_PASS_SPARK_COSTS[passType] : 0;

  const outputTakeId = randomUUID();
  const outputR2Key = isR2VaultConfigured()
    ? buildCanonicalTakeR2Key({
        seriesId,
        shotId,
        takeId: outputTakeId,
        revisionToken: randomBytes(4).toString('hex'),
        extension: 'mp4',
      })
    : null;
  const outputPutUrl =
    outputR2Key && isR2VaultConfigured()
      ? signR2VaultPutUrl({
          objectKey: outputR2Key,
          contentType: 'video/mp4',
          expiresSeconds: 1800,
        })
      : null;

  const admin = createAdminClient();
  let activeHoldId: string | null = null;
  if (billingRail === 'spark_credits' && sparkCost > 0) {
    const reserve = await reserveSparkCreditsRpc(
      {
        userId: auth.user.id,
        seriesId,
        shotCardId: shotId,
        idempotencyKey: `nidavellir:${passType}:${auth.user.id}:${seriesId}:${shotId}:${randomUUID()}`,
        engineSlug: 'nidavellir_pass',
        modelVariant: passType,
        resolution: passMeta.gpuTier,
        durationSeconds: 5,
        credits: sparkCost,
        wholesaleUsd: Number((sparkCost * 0.006).toFixed(4)),
        maxConcurrent: 3,
        ttlMinutes: 25,
      },
      admin
    );
    if (!reserve.ok) {
      if (reserve.errorCode === 'insufficient_credits') {
        return jsonPrivate(
          {
            ok: false,
            code: 'insufficient_spark_credits',
            error: `${passMeta.label} requires ${sparkCost} Spark Credits.`,
            requiredCredits: sparkCost,
            availableCredits: reserve.availableCredits,
          },
          402
        );
      }
      if (reserve.schemaMissing || reserve.errorCode === 'admin_client_unavailable') {
        return jsonPrivate(
          { ok: false, code: 'spark_schema_pending', error: 'Spark Credits ledger is unavailable right now.' },
          503
        );
      }
      return jsonPrivate(
        { ok: false, error: 'Unable to reserve Spark Credits for this studio pass.' },
        reserve.errorCode === 'max_concurrent_holds' ? 429 : 500
      );
    }
    activeHoldId = reserve.holdId;
  }

  const releaseHoldSafely = async (reason: string) => {
    if (activeHoldId) {
      const hold = activeHoldId;
      activeHoldId = null;
      await releaseSparkHoldRpc(hold, reason, admin);
    }
  };

  const now = new Date().toISOString();
  const shotEpisodePlanId =
    typeof shotRow.episode_plan_id === 'string' && UUID_RE.test(shotRow.episode_plan_id)
      ? shotRow.episode_plan_id
      : null;

  const insertQueuedTake = async (opts: {
    platformSlug: string;
    providerJobId: string | null;
    providerStatusUrl: string | null;
    dialectPayload: Record<string, string>;
    providerMeta?: Record<string, unknown>;
  }) => {
    const baseTake = {
      id: outputTakeId,
      shot_card_id: shotId,
      series_id: seriesId,
      episode_plan_id: shotEpisodePlanId,
      take_number: 1,
      platform_slug: opts.platformSlug,
      execution_mode: 'byok_api' as const,
      compiled_prompt: trimText(body.prompt ?? shotRow.visual_prompt ?? passMeta.label, 2000),
      dialect_payload: opts.dialectPayload,
      provider_job_id: opts.providerJobId,
      provider_status_url: opts.providerStatusUrl,
      status: 'queued' as const,
      duration_seconds: 5,
      estimated_cost_usd: Number((sparkCost * 0.006).toFixed(4)),
      is_winning_take: false,
      selection_rationale: `${passMeta.lineagePrefix} studio pass`,
      billing_mode: billingRail === 'spark_credits' ? 'spark_credits' : 'byok',
      spark_credits_charged: sparkCost,
      spark_hold_id: activeHoldId,
      updated_at: now,
    };

    const { data: latest } = await auth.db
      .from('forge_shot_takes')
      .select('take_number')
      .eq('series_id', seriesId)
      .eq('shot_card_id', shotId)
      .order('take_number', { ascending: false })
      .limit(1);
    if (Array.isArray(latest) && isRecord(latest[0])) {
      baseTake.take_number = Math.min(50, Math.max(1, Number(latest[0].take_number ?? 0) + 1));
    }

    const with0023 = {
      ...baseTake,
      parent_take_id: parentTakeId,
      pass_type: passType,
      driving_video_r2_key: drivingVideoRaw && isValidPrivateVaultObjectKey(drivingVideoRaw) ? drivingVideoRaw : null,
      mask_r2_key: maskRaw && isValidPrivateVaultObjectKey(maskRaw) ? maskRaw : null,
      provider_meta: opts.providerMeta ?? { passType },
    };

    const fullRes = await auth.db.from('forge_shot_takes').insert(with0023).select('*').maybeSingle();
    if (!fullRes.error) return fullRes.data;
    if (isMissingColumnError(fullRes.error)) {
      const retry = await auth.db.from('forge_shot_takes').insert(baseTake).select('*').maybeSingle();
      return retry.data ?? null;
    }
    return null;
  };

  const workerConfig = isWorkerConfigured();

  if (workerConfig) {
    const jobId = randomUUID();
    const siteOrigin = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
    const callbackUrl =
      siteOrigin.startsWith('https://') && !siteOrigin.includes('localhost')
        ? `${siteOrigin}/api/webhooks/nidavellir`
        : null;

    const payloadObj = {
      jobId,
      passType,
      gpuTier: passMeta.gpuTier,
      seriesId,
      shotId,
      parentTakeId,
      outputTakeId,
      outputR2Key,
      outputPutUrl,
      callbackUrl,
      inputs: {
        sourceVideoUrl,
        drivingVideoUrl,
        maskUrl,
        audioStemUrl,
        firstFrameUrl:
          typeof shotRow.first_frame_url === 'string' && shotRow.first_frame_url.startsWith('https://')
            ? shotRow.first_frame_url
            : null,
        prompt: trimText(body.prompt ?? shotRow.visual_prompt ?? '', 2000),
      },
    };
    const payloadStr = JSON.stringify(payloadObj);
    const tsSec = String(Math.floor(Date.now() / 1000));
    const sigHex = workerConfig.webhookSecret
      ? `sha256=${createHmac('sha256', workerConfig.webhookSecret).update(`${tsSec}.${payloadStr}`, 'utf8').digest('hex')}`
      : '';

    let workerRes: Response;
    try {
      workerRes = await fetch(workerConfig.url.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${workerConfig.apiKey}`,
          'x-nidavellir-timestamp': tsSec,
          ...(sigHex ? { 'x-nidavellir-signature': sigHex } : {}),
        },
        body: payloadStr,
      });
    } catch (err) {
      await releaseHoldSafely('nidavellir_worker_unreachable');
      return jsonPrivate(
        {
          ok: false,
          error: redactSecrets(
            err instanceof Error ? err.message : 'Unable to reach GPU studio worker.',
            [workerConfig.apiKey, workerConfig.webhookSecret]
          ),
        },
        502
      );
    }

    if (!workerRes.ok) {
      await releaseHoldSafely('nidavellir_worker_rejected');
      return jsonPrivate(
        { ok: false, error: `GPU studio worker rejected request (HTTP ${workerRes.status}).` },
        workerRes.status >= 400 && workerRes.status < 500 ? workerRes.status : 502
      );
    }

    const workerJson = (await workerRes.json().catch(() => null)) as unknown;
    const workerJobId =
      isRecord(workerJson) && typeof workerJson.jobId === 'string'
        ? workerJson.jobId.trim().slice(0, 160)
        : jobId;

    const takeRow = await insertQueuedTake({
      platformSlug: 'comfyui',
      providerJobId: workerJobId,
      providerStatusUrl: null,
      dialectPayload: {
        passType,
        nidavellirJobId: jobId,
        billingMode: billingRail,
      },
      providerMeta: {
        provider: 'nidavellir',
        jobId,
        workerJobId,
        gpuTier: passMeta.gpuTier,
      },
    });

    if (admin) {
      const { error: jobErr } = await admin.from('nidavellir_render_jobs').insert({
        id: jobId,
        user_id: auth.user.id,
        series_id: seriesId,
        shot_card_id: shotId,
        parent_take_id: parentTakeId,
        output_take_id: outputTakeId,
        pass_type: passType,
        gpu_tier: passMeta.gpuTier,
        billing_rail: billingRail,
        spark_hold_id: activeHoldId,
        spark_cost: sparkCost,
        status: 'dispatched',
        worker_job_id: workerJobId,
        output_r2_key: outputR2Key,
        input_manifest: { passType, hasDrivingVideo: Boolean(drivingVideoUrl), hasMask: Boolean(maskUrl), hasAudioStem: Boolean(audioStemUrl) },
        updated_at: now,
      });
      if (jobErr && !isMissingSchemaError(jobErr) && !isMissingColumnError(jobErr)) {
        console.warn('[api/forge/nidavellir] job log insert warning:', jobErr.message);
      }
    }

    return jsonPrivate(
      {
        ok: true,
        jobId,
        takeId: outputTakeId,
        passType,
        billingRail,
        sparkCreditsHeld: sparkCost,
        outputR2Key,
        take: takeRow,
        newTake: takeRow,
      },
      202
    );
  }

  // Smart fallback when no self-hosted GPU worker URL is configured
  if (passType === 'lipsync_dub' && sourceVideoUrl && audioStemUrl) {
    const rwKey = await resolveFallbackProviderKey({
      request,
      supabase: auth.supabase,
      userId: auth.user.id,
      provider: 'runware',
    });
    if (rwKey) {
      const siteOrigin = (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim().replace(/\/+$/, '');
      const webhookURL =
        siteOrigin.startsWith('https://') && !siteOrigin.includes('localhost')
          ? `${siteOrigin}/api/webhooks/runware`
          : null;
      const rwRes = await submitRunwareLipsyncTask({
        apiKey: rwKey,
        sourceVideoUrl,
        audioStemUrl,
        webhookURL,
      });
      if (rwRes.ok) {
        const takeRow = await insertQueuedTake({
          platformSlug: 'veo',
          providerJobId: rwRes.taskUUID,
          providerStatusUrl: null,
          dialectPayload: {
            byokProvider: 'runware',
            passType,
            runwareModel: rwRes.model,
            billingMode: billingRail,
          },
          providerMeta: { provider: 'runware', model: rwRes.model, taskUUID: rwRes.taskUUID },
        });
        return jsonPrivate(
          {
            ok: true,
            fallbackProvider: 'runware',
            takeId: outputTakeId,
            providerJobId: rwRes.taskUUID,
            take: takeRow,
            newTake: takeRow,
          },
          202
        );
      }
    }
  }

  if (passType === 'motion_transfer' && drivingVideoUrl) {
    const falKey = await resolveFallbackProviderKey({
      request,
      supabase: auth.supabase,
      userId: auth.user.id,
      provider: 'fal_ai',
    });
    if (falKey && typeof shotRow.first_frame_url === 'string' && shotRow.first_frame_url.startsWith('https://')) {
      const submitUrl = validateFalQueueControlUrl(
        'https://queue.fal.run/fal-ai/kling-video/v3/pro/motion-control'
      );
      if (submitUrl) {
        try {
          const falRes = await fetch(submitUrl.toString(), {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(15_000),
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Key ${cleanFalApiKey(falKey)}`,
            },
            body: JSON.stringify({
              prompt: trimText(body.prompt ?? shotRow.visual_prompt ?? 'Character motion transfer', 2000),
              image_url: shotRow.first_frame_url,
              video_url: drivingVideoUrl,
              character_orientation: 'video',
              generate_audio: false,
            }),
          });
          if (falRes.ok) {
            const json = (await falRes.json().catch(() => null)) as unknown;
            const reqId = isRecord(json) && typeof json.request_id === 'string' ? json.request_id.trim() : '';
            const statusUrl =
              isRecord(json) && typeof json.status_url === 'string'
                ? validateFalQueueControlUrl(json.status_url)?.toString() ?? null
                : null;
            const responseUrl =
              isRecord(json) && typeof json.response_url === 'string'
                ? validateFalQueueControlUrl(json.response_url)?.toString() ?? null
                : null;
            if (reqId) {
              const takeRow = await insertQueuedTake({
                platformSlug: 'kling',
                providerJobId: reqId,
                providerStatusUrl: statusUrl,
                dialectPayload: {
                  byokProvider: 'fal_ai',
                  passType,
                  falModelPath: 'fal-ai/kling-video/v3/pro/motion-control',
                  ...(statusUrl ? { falStatusUrl: statusUrl } : {}),
                  ...(responseUrl ? { falResponseUrl: responseUrl } : {}),
                  billingMode: billingRail,
                },
                providerMeta: {
                  provider: 'fal_ai',
                  falModelPath: 'fal-ai/kling-video/v3/pro/motion-control',
                  ...(statusUrl ? { status_url: statusUrl } : {}),
                  ...(responseUrl ? { response_url: responseUrl } : {}),
                },
              });
              return jsonPrivate(
                {
                  ok: true,
                  fallbackProvider: 'fal_ai',
                  takeId: outputTakeId,
                  providerJobId: reqId,
                  take: takeRow,
                  newTake: takeRow,
                },
                202
              );
            }
          }
        } catch (err) {
          console.warn(
            '[api/forge/nidavellir] fal motion-control fallback warning:',
            redactSecrets(err instanceof Error ? err.message : 'fallback error', [falKey])
          );
        }
      }
    }
  }

  // No GPU worker or eligible fallback available -> release Spark hold immediately & return 503
  await releaseHoldSafely('nidavellir_pod_not_configured');
  return jsonPrivate(
    {
      ok: false,
      code: 'NIDAVELLIR_POD_NOT_CONFIGURED',
      error:
        'Self-hosted GPU studio passes are not enabled yet. Connect Runware (lipsync) or fal.ai (motion transfer) in Bifrost, or enable the GPU studio worker.',
    },
    503
  );
}
