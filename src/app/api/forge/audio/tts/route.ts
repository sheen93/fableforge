import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  GEMINI_API_ORIGIN,
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import {
  buildGeminiTtsGenerateContentPayload,
  ensureRiffWavBuffer,
  extractGeminiTtsInlineAudio,
  normalizeOdinVoiceName,
  ODIN_AUDIO_BUCKET,
  ODIN_MAX_UPLOAD_AUDIO_BYTES,
  ODIN_TTS_MODEL_CHAIN,
  ODIN_TTS_SPARK_COST,
} from '@/lib/forge/odin-audio-studio';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  optionalText,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  sanitizeCharacterVoiceProfile,
  trimText,
  UUID_RE,
  VALID_DIALOGUE_AUDIO_MODES,
} from '@/lib/forge/ownership';
import {
  releaseSparkHoldRpc,
  reserveSparkCreditsRpc,
  resolveManagedEngineKey,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { ForgeDialogueAudioMode } from '@/lib/types/phase5-episodic-forge.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_MAP_KEYS = 500;
const AUDIO_BUCKET_MAX_BYTES = 16 * 1024 * 1024;
const TTS_REQUEST_TIMEOUT_MS = 30_000;
const RETRYABLE_TTS_STATUSES = new Set<number>([403, 404, 429, 503]);

const userTtsTimestamps = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (userTtsTimestamps.size > MAX_RATE_MAP_KEYS) {
    for (const [key, entries] of userTtsTimestamps.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        userTtsTimestamps.delete(key);
      } else {
        userTtsTimestamps.set(key, fresh);
      }
    }
  }

  const existing = (userTtsTimestamps.get(userId) ?? []).filter((ts) => ts > windowStart);
  if (existing.length >= RATE_LIMIT_MAX) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    userTtsTimestamps.set(userId, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  userTtsTimestamps.set(userId, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function extractHeaderGeminiKey(request: NextRequest): {
  key: string | null;
  invalidFormat: boolean;
} {
  const explicitGemini = request.headers.get('x-ff-gemini-key')?.trim() ?? '';
  const legacyByok = request.headers.get('x-byok-key')?.trim() ?? '';
  const bifrostKey = request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const bifrostProvider = normalizeGeminiByokProviderAlias(
    request.headers.get('x-ff-byok-provider')?.trim() ?? ''
  );

  let candidate = '';
  if (explicitGemini) {
    candidate = explicitGemini;
  } else if (bifrostKey && (!bifrostProvider || bifrostProvider === 'gemini_veo')) {
    candidate = bifrostKey;
  } else if (legacyByok) {
    candidate = legacyByok;
  }

  if (!candidate) {
    return { key: null, invalidFormat: false };
  }
  if (!isValidGeminiApiKeyFormat(candidate)) {
    return { key: null, invalidFormat: true };
  }
  return { key: candidate, invalidFormat: false };
}

async function resolveStoredByokGeminiKey(
  supabase: SupabaseClient,
  userId: string
): Promise<string | null> {
  if (!isCloudEncryptionConfigured()) return null;

  const { data, error } = await supabase
    .from('maker_provider_connections')
    .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
    .eq('user_id', userId)
    .in('provider', [...getProviderLookupAliases('gemini_veo')])
    .eq('storage_mode', 'encrypted_cloud')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1);

  if (error) {
    if (!isMissingSchemaError(error) && !isMissingColumnError(error)) {
      console.warn('[api/forge/audio/tts] stored Gemini key lookup warning:', error.message);
    }
    return null;
  }

  const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
  if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') {
    return null;
  }

  try {
    const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
    return isValidGeminiApiKeyFormat(decrypted) ? decrypted : null;
  } catch (err) {
    console.warn(
      '[api/forge/audio/tts] failed to decrypt stored Gemini key:',
      redactSecrets(err instanceof Error ? err.message : 'decrypt error')
    );
    return null;
  }
}

async function ensureAudioBucket(
  admin: NonNullable<ReturnType<typeof createAdminClient>>
): Promise<boolean> {
  const { error: getErr } = await admin.storage.getBucket(ODIN_AUDIO_BUCKET);
  if (!getErr) {
    return true;
  }

  const { error: createErr } = await admin.storage.createBucket(ODIN_AUDIO_BUCKET, {
    public: true,
    fileSizeLimit: AUDIO_BUCKET_MAX_BYTES,
    allowedMimeTypes: ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/ogg'],
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    console.warn('[api/forge/audio/tts] unable to create audio bucket:', createErr.message);
    return false;
  }
  return true;
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Too many voice synthesis requests. Please wait a minute and try again.',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const rawTranscript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
  if (!rawTranscript) {
    return NextResponse.json(
      { ok: false, error: 'A non-empty dialogue transcript is required.' },
      { status: 400 }
    );
  }
  if (rawTranscript.length > 1200) {
    return NextResponse.json(
      { ok: false, error: 'Dialogue transcript must be 1,200 characters or fewer.' },
      { status: 400 }
    );
  }

  const shotIdRaw = trimText(body.shotId ?? body.shot_id, 64);
  if (shotIdRaw && !UUID_RE.test(shotIdRaw)) {
    return NextResponse.json(
      { ok: false, error: 'shotId must be a valid UUID when provided.' },
      { status: 400 }
    );
  }

  const characterAssetIdRaw = trimText(
    body.characterAssetId ?? body.character_asset_id,
    64
  );
  if (characterAssetIdRaw && !UUID_RE.test(characterAssetIdRaw)) {
    return NextResponse.json(
      { ok: false, error: 'characterAssetId must be a valid UUID when provided.' },
      { status: 400 }
    );
  }

  const rawDialogueAudioMode = trimText(
    body.dialogueAudioMode ?? body.dialogue_audio_mode,
    40
  );
  let dialogueAudioMode: ForgeDialogueAudioMode | null = null;
  if (rawDialogueAudioMode) {
    if (!VALID_DIALOGUE_AUDIO_MODES.has(rawDialogueAudioMode as ForgeDialogueAudioMode)) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'dialogueAudioMode must be native_video, tts_overlay_keep_sfx, or tts_replace_audio.',
        },
        { status: 400 }
      );
    }
    dialogueAudioMode = rawDialogueAudioMode as ForgeDialogueAudioMode;
  }

  const admin = createAdminClient();
  const ownershipReader = admin ?? auth.db;

  // Verify optional shot ownership
  if (shotIdRaw) {
    const { data: shotRow, error: shotErr } = await ownershipReader
      .from('forge_shot_cards')
      .select('id, series_id')
      .eq('id', shotIdRaw)
      .maybeSingle();

    if (shotErr && !isMissingSchemaError(shotErr)) {
      console.warn('[api/forge/audio/tts] shot ownership lookup warning:', shotErr.message);
      return NextResponse.json(
        { ok: false, error: 'Unable to verify referenced shot card.' },
        { status: 400 }
      );
    }
    if (!shotErr) {
      if (!shotRow || !isRecord(shotRow)) {
        return NextResponse.json(
          { ok: false, error: 'Shot card not found.' },
          { status: 404 }
        );
      }
      if (shotRow.series_id !== auth.series.id) {
        return NextResponse.json(
          { ok: false, error: 'You do not have permission to modify this shot card.' },
          { status: 403 }
        );
      }
    }
  }

  // Verify optional character asset ownership & pull default voice lock profile
  let defaultVoiceName: string | null = null;
  let defaultActingCue: string | null = null;
  let assetName: string | null = null;
  if (characterAssetIdRaw) {
    const fullAssetRes = await ownershipReader
      .from('forge_world_assets')
      .select('id, series_id, name, voice_profile_json')
      .eq('id', characterAssetIdRaw)
      .maybeSingle();

    let assetRow: unknown = fullAssetRes.data;
    let assetErr = fullAssetRes.error;
    if (assetErr && isMissingColumnError(assetErr)) {
      const fallbackAssetRes = await ownershipReader
        .from('forge_world_assets')
        .select('id, series_id, name')
        .eq('id', characterAssetIdRaw)
        .maybeSingle();
      assetRow = fallbackAssetRes.data;
      assetErr = fallbackAssetRes.error;
    }

    if (assetErr && !isMissingSchemaError(assetErr)) {
      console.warn('[api/forge/audio/tts] character lookup warning:', assetErr.message);
      return NextResponse.json(
        { ok: false, error: 'Unable to verify referenced character asset.' },
        { status: 400 }
      );
    }
    if (!assetErr) {
      if (!assetRow || !isRecord(assetRow)) {
        return NextResponse.json(
          { ok: false, error: 'Character asset not found.' },
          { status: 404 }
        );
      }
      if (assetRow.series_id !== auth.series.id) {
        return NextResponse.json(
          { ok: false, error: 'Character asset belongs to a different series.' },
          { status: 403 }
        );
      }
      assetName = optionalText(assetRow.name, 64);
      const voiceProfile = sanitizeCharacterVoiceProfile(assetRow.voice_profile_json);
      defaultVoiceName = voiceProfile.voiceName ?? null;
      defaultActingCue = voiceProfile.actingStyleCue ?? null;
    }
  }

  const voiceName = normalizeOdinVoiceName(
    optionalText(body.voiceName ?? body.voice_name, 64) ?? defaultVoiceName
  );
  const actingStyleCue =
    optionalText(body.actingStyleCue ?? body.acting_style_cue, 240) ?? defaultActingCue;
  const speakerName =
    optionalText(body.speakerName ?? body.speaker_name, 64) ?? assetName;

  // Dual-rail credential resolution
  const rawBillingMode = trimText(body.billingMode ?? body.billing_mode, 32).toLowerCase();
  let byokKey: string | null = null;
  if (rawBillingMode !== 'spark_credits') {
    const headerRes = extractHeaderGeminiKey(request);
    if (headerRes.invalidFormat) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
        },
        { status: 400 }
      );
    }
    byokKey =
      headerRes.key ?? (await resolveStoredByokGeminiKey(auth.supabase, auth.user.id));
  }

  let billingRail: 'byok' | 'spark_credits';
  let apiKey = '';
  if (rawBillingMode === 'spark_credits') {
    billingRail = 'spark_credits';
  } else if (rawBillingMode === 'byok') {
    if (!byokKey) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Connect a valid personal Google AI Studio key in Bifrost to synthesize character dialogue at zero Spark cost.',
        },
        { status: 400 }
      );
    }
    billingRail = 'byok';
    apiKey = byokKey;
  } else {
    billingRail = byokKey ? 'byok' : 'spark_credits';
    if (byokKey) apiKey = byokKey;
  }

  if (billingRail === 'spark_credits') {
    const managedGemini = resolveManagedEngineKey('gemini_veo');
    if (!managedGemini.configured || !managedGemini.apiKey) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Managed voice synthesis is not currently available. Connect a personal Google AI Studio key in Bifrost to continue.',
        },
        { status: 503 }
      );
    }
    apiKey = managedGemini.apiKey;
  }

  let activeHoldId: string | null = null;
  let sparkCreditsCharged = 0;

  const refundHoldIfNeeded = async (reason: string): Promise<void> => {
    if (activeHoldId && admin) {
      const holdToRelease = activeHoldId;
      activeHoldId = null;
      await releaseSparkHoldRpc(holdToRelease, reason, admin);
    }
  };

  try {
    if (billingRail === 'spark_credits') {
      if (!admin) {
        return NextResponse.json(
          { ok: false, error: 'Spark Credits service is currently unavailable.' },
          { status: 503 }
        );
      }

      const reserve = await reserveSparkCreditsRpc(
        {
          userId: auth.user.id,
          seriesId: auth.series.id,
          shotCardId: shotIdRaw || null,
          idempotencyKey: `odin_tts:${randomUUID()}`,
          engineSlug: 'odin_tts',
          modelVariant: ODIN_TTS_MODEL_CHAIN[0],
          resolution: '24khz_wav',
          durationSeconds: 5,
          credits: ODIN_TTS_SPARK_COST,
          wholesaleUsd: 0.004,
          maxConcurrent: 4,
        },
        admin
      );

      if (!reserve.ok) {
        if (reserve.schemaMissing || reserve.errorCode === 'admin_client_unavailable') {
          return NextResponse.json(
            {
              ok: false,
              error:
                'Spark Credits tables are pending activation. Connect a personal Google AI Studio key in Bifrost to synthesize dialogue.',
            },
            { status: 503 }
          );
        }
        if (reserve.errorCode === 'insufficient_credits') {
          return NextResponse.json(
            {
              ok: false,
              error: `Insufficient Spark Credits. Character voice synthesis requires ${ODIN_TTS_SPARK_COST} Spark.`,
            },
            { status: 402 }
          );
        }
        if (reserve.errorCode === 'max_concurrent_holds') {
          return NextResponse.json(
            {
              ok: false,
              error: 'Too many Spark operations are currently in flight. Please wait a moment.',
            },
            { status: 429, headers: { 'Retry-After': '5' } }
          );
        }
        return NextResponse.json(
          { ok: false, error: 'Unable to reserve Spark Credits for voice synthesis.' },
          { status: 500 }
        );
      }

      activeHoldId = reserve.holdId;
      sparkCreditsCharged = ODIN_TTS_SPARK_COST;
    }

    let extractedBase64: string | null = null;
    let extractedMime = 'audio/L16;rate=24000';
    let modelUsed = '';
    let lastStatus = 0;

    for (const model of ODIN_TTS_MODEL_CHAIN) {
      const endpoint = `${GEMINI_API_ORIGIN}/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent`;
      const isGemini38 = model.startsWith('gemini-3.8');
      let requestPayload = buildGeminiTtsGenerateContentPayload({
        transcript: rawTranscript,
        voiceName,
        actingStyleCue,
        speakerName,
        model,
        includeSpeechMetadata: isGemini38,
      });

      const sendTtsRequest = async (
        payload: typeof requestPayload
      ): Promise<Response | null> => {
        try {
          return await fetch(endpoint, {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(TTS_REQUEST_TIMEOUT_MS),
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(payload),
          });
        } catch (err) {
          console.warn(
            '[api/forge/audio/tts] Gemini TTS network error:',
            model,
            redactSecrets(err instanceof Error ? err.message : 'network error', [apiKey])
          );
          lastStatus = 502;
          return null;
        }
      };

      let res = await sendTtsRequest(requestPayload);
      if (!res) {
        continue;
      }

      if (!res.ok && res.status === 400 && isGemini38 && requestPayload.speech_metadata) {
        const metadataErrBody = await res.text().catch((readErr: unknown) => {
          console.warn('[api/forge/audio/tts] error body read failed:', readErr);
          return '';
        });
        console.warn(
          '[api/forge/audio/tts] Gemini TTS rejected speech_metadata with 400, retrying without metadata:',
          model,
          redactSecrets(metadataErrBody, [apiKey]).slice(0, 220)
        );
        requestPayload = buildGeminiTtsGenerateContentPayload({
          transcript: rawTranscript,
          voiceName,
          actingStyleCue,
          speakerName,
          model,
          includeSpeechMetadata: false,
        });
        res = await sendTtsRequest(requestPayload);
        if (!res) {
          continue;
        }
      }

      if (!res.ok) {
        lastStatus = res.status;
        const errBody = await res.text().catch((readErr: unknown) => {
          console.warn('[api/forge/audio/tts] error body read failed:', readErr);
          return '';
        });
        console.warn(
          '[api/forge/audio/tts] Gemini TTS rejected:',
          model,
          res.status,
          redactSecrets(errBody, [apiKey]).slice(0, 220)
        );
        if (RETRYABLE_TTS_STATUSES.has(res.status)) {
          continue;
        }
        await refundHoldIfNeeded('odin_tts_upstream_error');
        return NextResponse.json(
          {
            ok: false,
            error:
              res.status === 401
                ? 'Google AI Studio rejected the configured API credentials.'
                : 'Voice synthesis failed on the upstream audio model. Your Spark Credit was refunded if charged.',
          },
          { status: res.status === 401 ? 401 : 502 }
        );
      }

      const json = (await res.json()) as unknown;
      const inline = extractGeminiTtsInlineAudio(json);
      if (inline.base64Data) {
        extractedBase64 = inline.base64Data;
        extractedMime = inline.mimeType;
        modelUsed = model;
        break;
      }
      console.warn('[api/forge/audio/tts] model returned no inline audio bytes:', model);
    }

    if (!extractedBase64) {
      await refundHoldIfNeeded('odin_tts_no_audio_output');
      const status = lastStatus === 429 ? 429 : lastStatus === 403 ? 401 : 502;
      const message =
        lastStatus === 429
          ? 'Voice synthesis is temporarily busy. Please try again in a few moments.'
          : lastStatus === 403
            ? 'Google AI Studio rejected the configured API credentials for TTS.'
            : 'No synthesized audio was returned. Your Spark Credit was refunded if charged.';
      return NextResponse.json(
        { ok: false, error: message },
        status === 429 ? { status, headers: { 'Retry-After': '5' } } : { status }
      );
    }

    const compactBase64 = extractedBase64.replace(/\s+/g, '');
    const maxEncodedLen = Math.ceil((ODIN_MAX_UPLOAD_AUDIO_BYTES * 4) / 3) + 16;
    if (
      !compactBase64 ||
      compactBase64.length > maxEncodedLen ||
      !/^[A-Za-z0-9+/=]+$/.test(compactBase64)
    ) {
      await refundHoldIfNeeded('odin_tts_invalid_audio_payload');
      return NextResponse.json(
        { ok: false, error: 'Synthesized audio payload was invalid or oversized.' },
        { status: 502 }
      );
    }

    const rawBytes = new Uint8Array(Buffer.from(compactBase64, 'base64'));
    if (rawBytes.byteLength === 0 || rawBytes.byteLength > ODIN_MAX_UPLOAD_AUDIO_BYTES) {
      await refundHoldIfNeeded('odin_tts_audio_size_invalid');
      return NextResponse.json(
        { ok: false, error: 'Synthesized audio track was empty or exceeded the 15 MB limit.' },
        { status: 502 }
      );
    }

    const wavBytes = ensureRiffWavBuffer(rawBytes, extractedMime, 24000);
    const wavBuffer = Buffer.from(wavBytes);
    const sha256 = createHash('sha256').update(wavBuffer).digest('hex');

    // Attempt Supabase Storage persistence; gracefully fall back to inline data URL locally
    const safeShotPart = shotIdRaw || 'preview';
    const storagePath = `tts/${auth.series.id}/${safeShotPart}-${Date.now()}.wav`;
    let audioUrl = `data:audio/wav;base64,${wavBuffer.toString('base64')}`;
    let storagePersisted = false;

    if (admin) {
      const bucketReady = await ensureAudioBucket(admin);
      if (bucketReady) {
        const { error: uploadErr } = await admin.storage
          .from(ODIN_AUDIO_BUCKET)
          .upload(storagePath, wavBuffer, {
            contentType: 'audio/wav',
            upsert: true,
            cacheControl: '31536000',
          });
        if (uploadErr) {
          console.warn(
            '[api/forge/audio/tts] storage upload failed, returning data preview:',
            uploadErr.message
          );
        } else {
          const { data: pubData } = admin.storage
            .from(ODIN_AUDIO_BUCKET)
            .getPublicUrl(storagePath);
          const publicUrl = pubData?.publicUrl?.trim() ?? '';
          if (publicUrl && publicUrl.startsWith('https://')) {
            audioUrl = publicUrl;
            storagePersisted = true;
          }
        }
      }
    }

    // Settle Spark hold strictly after valid WAV synthesis
    if (activeHoldId && admin) {
      const holdToSettle = activeHoldId;
      activeHoldId = null;
      const settleRes = await settleSparkHoldRpc(holdToSettle, null, admin);
      if (!settleRes.ok) {
        console.warn(
          '[api/forge/audio/tts] settle warning after TTS synthesis:',
          settleRes.errorCode ?? 'unknown'
        );
      }
    }

    // Persist HTTPS dialogue stem URL onto shot card (pre-0018 tolerant)
    if (shotIdRaw && (storagePersisted || dialogueAudioMode)) {
      const updatePatch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      };
      if (storagePersisted && audioUrl.startsWith('https://')) {
        updatePatch.override_dialogue_audio_url = audioUrl;
      }
      if (dialogueAudioMode) {
        updatePatch.dialogue_audio_mode = dialogueAudioMode;
      }
      const { error: shotUpdateErr } = await ownershipReader
        .from('forge_shot_cards')
        .update(updatePatch)
        .eq('id', shotIdRaw)
        .eq('series_id', auth.series.id);

      if (
        shotUpdateErr &&
        !isMissingColumnError(shotUpdateErr) &&
        !isMissingSchemaError(shotUpdateErr)
      ) {
        console.warn(
          '[api/forge/audio/tts] non-fatal shot audio update warning:',
          shotUpdateErr.message
        );
      }
    }

    // Best-effort ledger insert into forge_audio_assets (HTTPS URLs only, pre-0018 tolerant)
    if (admin && storagePersisted && audioUrl.startsWith('https://')) {
      const { error: ledgerErr } = await admin.from('forge_audio_assets').insert({
        user_id: auth.user.id,
        series_id: auth.series.id,
        shot_id: shotIdRaw || null,
        character_asset_id: characterAssetIdRaw || null,
        audio_kind: 'tts_dialogue',
        title: `${voiceName} — ${rawTranscript.slice(0, 64)}`,
        model_name: modelUsed,
        voice_name: voiceName,
        prompt_or_transcript: rawTranscript,
        storage_path: storagePath,
        public_url: audioUrl,
        mime_type: 'audio/wav',
        sha256_hash: sha256,
      });
      if (ledgerErr && !isMissingSchemaError(ledgerErr) && !isMissingColumnError(ledgerErr)) {
        console.warn(
          '[api/forge/audio/tts] non-fatal audio ledger insert warning:',
          ledgerErr.message
        );
      }
    }

    return NextResponse.json({
      ok: true,
      audioUrl,
      mimeType: 'audio/wav',
      voiceName,
      sha256,
      modelUsed,
      billingRail,
      billingMode: billingRail,
      sparkCreditsCharged,
      storagePersisted,
    });
  } catch (err) {
    console.warn(
      '[api/forge/audio/tts] unexpected error:',
      redactSecrets(err instanceof Error ? err.message : 'unknown error', [apiKey])
    );
    await refundHoldIfNeeded('odin_tts_unexpected_error');
    return NextResponse.json(
      {
        ok: false,
        error: 'Voice synthesis encountered an unexpected error. Please try again.',
      },
      { status: 502 }
    );
  }
}
