import { NextRequest, NextResponse } from 'next/server';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  normalizeWorldAssetRow,
  optionalText,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  sanitizeBeatVfxRules,
  sanitizeCameraLutRules,
  sanitizeCharacterAnatomyTiers,
  sanitizeCharacterReferenceSheet,
  sanitizeCharacterVoiceProfile,
  sanitizeHttpUrl,
  sanitizeHttpUrlArray,
  sanitizeStateVariants,
  trimText,
  UUID_RE,
  VALID_ASSET_TYPES,
  VALID_REFERENCE_BINDING_MODES,
} from '@/lib/forge/ownership';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import type {
  BeatVfxRulesMap,
  CharacterAnatomyTiers,
  CharacterReferenceSheet,
  CharacterVoiceProfile,
  ForgeAssetType,
  ForgeCameraLutRules,
  ForgeReferenceBindingMode,
  ForgeStateVariant,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const KEYFRAME_BUCKET = 'forge-keyframes';
const MAX_PANEL_BYTES = 4 * 1024 * 1024;
type AllowedPanelMime = 'image/png' | 'image/jpeg' | 'image/webp';

function detectPanelMimeFromBytes(buf: Buffer): AllowedPanelMime | null {
  if (buf.byteLength < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

async function uploadSlicedPanelsIfProvided(params: {
  rawPanels: unknown;
  userId: string;
  seriesId: string;
  assetId: string;
}): Promise<string[]> {
  if (!Array.isArray(params.rawPanels) || params.rawPanels.length === 0) return [];
  const admin = createAdminClient();
  if (!admin) return [];

  const { error: getErr } = await admin.storage.getBucket(KEYFRAME_BUCKET);
  if (getErr) {
    const { error: createErr } = await admin.storage.createBucket(KEYFRAME_BUCKET, {
      public: true,
      fileSizeLimit: 5_242_880,
      allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
    });
    if (createErr && !/already exists/i.test(createErr.message)) {
      console.warn('[api/forge/world-assets] bucket create warning:', createErr.message);
      return [];
    }
  }

  const uploadedUrls: string[] = [];
  const stamp = Date.now();
  for (let idx = 0; idx < Math.min(3, params.rawPanels.length); idx += 1) {
    const raw = params.rawPanels[idx];
    if (typeof raw !== 'string') continue;
    const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      raw.trim()
    );
    if (!match) continue;
    const compact = match[2].replace(/\s+/g, '');
    if (!compact || !/^[A-Za-z0-9+/=]+$/.test(compact)) continue;
    if (compact.length > Math.ceil((MAX_PANEL_BYTES * 4) / 3) + 16) continue;
    const buf = Buffer.from(compact, 'base64');
    if (buf.byteLength === 0 || buf.byteLength > MAX_PANEL_BYTES) continue;
    const detected = detectPanelMimeFromBytes(buf);
    if (!detected) continue;
    const ext = detected === 'image/jpeg' ? 'jpg' : detected === 'image/webp' ? 'webp' : 'png';
    const path = `${params.userId}/${params.seriesId}/panel-${params.assetId}-${idx + 1}-${stamp}.${ext}`;
    const { error: upErr } = await admin.storage.from(KEYFRAME_BUCKET).upload(path, buf, {
      contentType: detected,
      upsert: true,
      cacheControl: '31536000',
    });
    if (upErr) {
      console.warn('[api/forge/world-assets] panel upload warning:', upErr.message);
      continue;
    }
    const { data: pubData } = admin.storage.from(KEYFRAME_BUCKET).getPublicUrl(path);
    const publicUrl = pubData?.publicUrl?.trim() ?? '';
    if (publicUrl && isSafeExternalHttpUrl(publicUrl)) {
      uploadedUrls.push(publicUrl);
    }
  }
  return uploadedUrls;
}

function sanitizePublicHttpsSampleAudioUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  if (!isSafeExternalHttpUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      isBlockedHostnameOrIp(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab]/i.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch (err) {
    console.warn('[api/forge/world-assets] rejected invalid voice sampleAudioUrl:', err);
    return null;
  }
}

interface ValidatedWorldAssetInput {
  asset_type: ForgeAssetType;
  name: string;
  role_tag: string;
  visual_prompt: string;
  negative_prompt: string;
  seed_lock: string | null;
  model_checkpoint: string | null;
  lora_hash: string | null;
  voice_profile: string | null;
  voice_profile_json: CharacterVoiceProfile;
  reference_image_url: string | null;
  reference_sheet_json: CharacterReferenceSheet;
  raw_source_photo_url: string | null;
  stylized_turnaround_url: string | null;
  element_sheet_urls: string[];
  reference_binding_mode: ForgeReferenceBindingMode;
  anatomy_tiers_json: CharacterAnatomyTiers;
  beat_vfx_rules_json: BeatVfxRulesMap;
  state_variants: ForgeStateVariant[];
  camera_lut_rules: ForgeCameraLutRules;
  sort_order: number;
}

function stripPhase23WorldColumns(
  payload: ValidatedWorldAssetInput
): Omit<
  ValidatedWorldAssetInput,
  | 'raw_source_photo_url'
  | 'stylized_turnaround_url'
  | 'element_sheet_urls'
  | 'reference_binding_mode'
  | 'anatomy_tiers_json'
  | 'beat_vfx_rules_json'
> {
  const {
    raw_source_photo_url: _rspu,
    stylized_turnaround_url: _stu,
    element_sheet_urls: _esu,
    reference_binding_mode: _rbm,
    anatomy_tiers_json: _atj,
    beat_vfx_rules_json: _bvrj,
    ...rest
  } = payload;
  void _rspu;
  void _stu;
  void _esu;
  void _rbm;
  void _atj;
  void _bvrj;
  return rest;
}

function stripPhase20WorldColumns(
  payload: ReturnType<typeof stripPhase23WorldColumns>
): Omit<ReturnType<typeof stripPhase23WorldColumns>, 'voice_profile_json'> {
  const { voice_profile_json: _vpj, ...rest } = payload;
  void _vpj;
  return rest;
}

function stripReferenceSheetColumn(
  payload: ReturnType<typeof stripPhase20WorldColumns>
): Omit<ReturnType<typeof stripPhase20WorldColumns>, 'reference_sheet_json'> {
  const { reference_sheet_json: _rsj, ...rest } = payload;
  void _rsj;
  return rest;
}

const APPRENTICE_GATE_MESSAGE =
  'Lv. 1 Apprentices may maintain 1 starter character card. Full multi-variant World Vault (Locations, Props, Lens/LUT, Sound & State Variants) unlocks at Maker Lv. 2 (Artisan).';

function validateWorldAssetBody(
  body: Record<string, unknown>
):
  | { ok: true; payload: ValidatedWorldAssetInput }
  | { ok: false; response: NextResponse } {
  const rawType = typeof body.asset_type === 'string' ? body.asset_type.trim() : '';
  if (!VALID_ASSET_TYPES.has(rawType as ForgeAssetType)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            'asset_type must be one of character, location, prop, lens_lut, or sound_motif.',
        },
        { status: 400 }
      ),
    };
  }

  const name = trimText(body.name, 120);
  if (!name) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Asset name is required (1–120 characters).' },
        { status: 400 }
      ),
    };
  }

  if (
    typeof body.reference_image_url === 'string' &&
    body.reference_image_url.trim().length > 0 &&
    !isSafeExternalHttpUrl(body.reference_image_url)
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'reference_image_url must start with http:// or https://.' },
        { status: 400 }
      ),
    };
  }

  for (const urlField of ['raw_source_photo_url', 'stylized_turnaround_url'] as const) {
    const val = body[urlField];
    if (typeof val === 'string' && val.trim().length > 0 && !isSafeExternalHttpUrl(val)) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: `${urlField} must start with http:// or https://.` },
          { status: 400 }
        ),
      };
    }
  }

  if (Array.isArray(body.element_sheet_urls)) {
    for (const item of body.element_sheet_urls) {
      if (typeof item === 'string' && item.trim().length > 0 && !isSafeExternalHttpUrl(item)) {
        return {
          ok: false,
          response: NextResponse.json(
            { error: 'element_sheet_urls entries must start with http:// or https://.' },
            { status: 400 }
          ),
        };
      }
    }
  }

  const rawBindingMode =
    typeof (body.reference_binding_mode ?? body.referenceBindingMode) === 'string'
      ? String(body.reference_binding_mode ?? body.referenceBindingMode).trim()
      : 'stylized_element_sheet';
  const referenceBindingMode: ForgeReferenceBindingMode =
    VALID_REFERENCE_BINDING_MODES.has(rawBindingMode as ForgeReferenceBindingMode)
      ? (rawBindingMode as ForgeReferenceBindingMode)
      : 'stylized_element_sheet';

  if (Array.isArray(body.state_variants)) {
    for (const item of body.state_variants) {
      if (!isRecord(item)) continue;
      if (
        typeof item.referenceImageUrl === 'string' &&
        item.referenceImageUrl.trim().length > 0 &&
        !isSafeExternalHttpUrl(item.referenceImageUrl)
      ) {
        return {
          ok: false,
          response: NextResponse.json(
            { error: 'State variant referenceImageUrl must start with http:// or https://.' },
            { status: 400 }
          ),
        };
      }
    }
  }

  const rawVoiceProfile = sanitizeCharacterVoiceProfile(body.voice_profile_json);
  const safeSampleAudioUrl = sanitizePublicHttpsSampleAudioUrl(rawVoiceProfile.sampleAudioUrl);
  const voiceProfileJson: CharacterVoiceProfile = {
    ...rawVoiceProfile,
    ...(safeSampleAudioUrl ? { sampleAudioUrl: safeSampleAudioUrl } : {}),
  };
  if (!safeSampleAudioUrl && voiceProfileJson.sampleAudioUrl) {
    delete voiceProfileJson.sampleAudioUrl;
  }

  return {
    ok: true,
    payload: {
      asset_type: rawType as ForgeAssetType,
      name,
      role_tag: trimText(body.role_tag, 120),
      visual_prompt: trimText(body.visual_prompt, 4000),
      negative_prompt: trimText(body.negative_prompt, 2000),
      seed_lock: optionalText(body.seed_lock, 120),
      model_checkpoint: optionalText(body.model_checkpoint, 120),
      lora_hash: optionalText(body.lora_hash, 300),
      voice_profile: optionalText(body.voice_profile, 240),
      voice_profile_json: voiceProfileJson,
      reference_image_url: sanitizeHttpUrl(body.reference_image_url),
      reference_sheet_json: sanitizeCharacterReferenceSheet(body.reference_sheet_json),
      raw_source_photo_url: sanitizeHttpUrl(
        body.raw_source_photo_url ?? body.rawSourcePhotoUrl
      ),
      stylized_turnaround_url: sanitizeHttpUrl(
        body.stylized_turnaround_url ?? body.stylizedTurnaroundUrl
      ),
      element_sheet_urls: sanitizeHttpUrlArray(
        body.element_sheet_urls ?? body.elementSheetUrls,
        8
      ),
      reference_binding_mode: referenceBindingMode,
      anatomy_tiers_json: sanitizeCharacterAnatomyTiers(
        body.anatomy_tiers_json ?? body.anatomyTiersJson
      ),
      beat_vfx_rules_json: sanitizeBeatVfxRules(
        body.beat_vfx_rules_json ?? body.beatVfxRulesJson
      ),
      state_variants: sanitizeStateVariants(body.state_variants),
      camera_lut_rules: sanitizeCameraLutRules(body.camera_lut_rules),
      sort_order: clampNumber(body.sort_order, 0, 10000, 0),
    },
  };
}

function buildSyntheticAsset(
  seriesId: string,
  creatorId: string,
  payload: ValidatedWorldAssetInput,
  existingId?: string
): ForgeWorldAsset {
  const now = new Date().toISOString();
  return {
    id: existingId && existingId.trim() ? existingId.trim() : crypto.randomUUID(),
    series_id: seriesId,
    creator_id: creatorId,
    ...payload,
    created_at: now,
    updated_at: now,
  };
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const validated = validateWorldAssetBody(body);
  if (!validated.ok) return validated.response;
  const payload = validated.payload;

  if (!auth.capabilities.canUseAdvancedForge) {
    if (payload.asset_type !== 'character' || payload.state_variants.length > 0) {
      return NextResponse.json({ error: APPRENTICE_GATE_MESSAGE }, { status: 403 });
    }

    const { count, error: countError } = await auth.db
      .from('forge_world_assets')
      .select('id', { count: 'exact', head: true })
      .eq('series_id', seriesId);

    if (!countError && (count ?? 0) >= 1) {
      return NextResponse.json({ error: APPRENTICE_GATE_MESSAGE }, { status: 403 });
    }

    if (
      countError &&
      isMissingSchemaError(countError) &&
      typeof body.existingCount === 'number' &&
      body.existingCount >= 1
    ) {
      return NextResponse.json({ error: APPRENTICE_GATE_MESSAGE }, { status: 403 });
    }
  }

  const now = new Date().toISOString();
  let migration0021Required = false;
  let migration0018Required = false;
  let migration0017Required = false;
  let { data: inserted, error: insertError } = await auth.db
    .from('forge_world_assets')
    .insert({
      series_id: seriesId,
      creator_id: auth.series.creator_id,
      ...payload,
      updated_at: now,
    })
    .select('*')
    .single();

  if (insertError && isMissingColumnError(insertError)) {
    migration0021Required = true;
    const pre0021Res = await auth.db
      .from('forge_world_assets')
      .insert({
        series_id: seriesId,
        creator_id: auth.series.creator_id,
        ...stripPhase23WorldColumns(payload),
        updated_at: now,
      })
      .select('*')
      .single();
    inserted = pre0021Res.data;
    insertError = pre0021Res.error;
  }

  if (insertError && isMissingColumnError(insertError)) {
    migration0018Required = true;
    const pre0018Res = await auth.db
      .from('forge_world_assets')
      .insert({
        series_id: seriesId,
        creator_id: auth.series.creator_id,
        ...stripPhase20WorldColumns(stripPhase23WorldColumns(payload)),
        updated_at: now,
      })
      .select('*')
      .single();
    inserted = pre0018Res.data;
    insertError = pre0018Res.error;
  }

  if (insertError && isMissingColumnError(insertError)) {
    migration0017Required = true;
    const retryRes = await auth.db
      .from('forge_world_assets')
      .insert({
        series_id: seriesId,
        creator_id: auth.series.creator_id,
        ...stripReferenceSheetColumn(stripPhase20WorldColumns(stripPhase23WorldColumns(payload))),
        updated_at: now,
      })
      .select('*')
      .single();
    inserted = retryRes.data;
    insertError = retryRes.error;
  }

  if (insertError) {
    if (isMissingSchemaError(insertError)) {
      const synthetic = buildSyntheticAsset(seriesId, auth.series.creator_id, payload);
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        migration0017Required,
        migration0018Required,
        migration0021Required,
        asset: synthetic,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to create World Vault asset.') },
      { status: 400 }
    );
  }

  const rawNormalized = normalizeWorldAssetRow(inserted);
  const normalized = rawNormalized
    ? {
        ...rawNormalized,
        ...(migration0021Required
          ? {
              raw_source_photo_url: payload.raw_source_photo_url,
              stylized_turnaround_url: payload.stylized_turnaround_url,
              element_sheet_urls: payload.element_sheet_urls,
              reference_binding_mode: payload.reference_binding_mode,
              anatomy_tiers_json: payload.anatomy_tiers_json,
              beat_vfx_rules_json: payload.beat_vfx_rules_json,
            }
          : {}),
        ...(migration0018Required ? { voice_profile_json: payload.voice_profile_json } : {}),
        ...(migration0017Required
          ? { reference_sheet_json: payload.reference_sheet_json }
          : {}),
      }
    : null;
  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0005Required: false,
      migration0017Required,
      migration0018Required,
      migration0021Required,
      asset: normalized,
    },
    { status: 201 }
  );
}

export async function PATCH(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const assetId = trimText(body.id, 64);
  if (!assetId) {
    return NextResponse.json({ error: 'Asset id is required.' }, { status: 400 });
  }

  const validated = validateWorldAssetBody(body);
  if (!validated.ok) return validated.response;
  const payload = validated.payload;

  if (!auth.capabilities.canUseAdvancedForge) {
    if (payload.asset_type !== 'character' || payload.state_variants.length > 0) {
      return NextResponse.json({ error: APPRENTICE_GATE_MESSAGE }, { status: 403 });
    }
  }

  if (!UUID_RE.test(assetId)) {
    const { error: probeError } = await auth.db
      .from('forge_world_assets')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      const synthetic = buildSyntheticAsset(
        seriesId,
        auth.series.creator_id,
        payload,
        assetId
      );
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        asset: synthetic,
      });
    }

    return NextResponse.json(
      { error: 'A valid asset id UUID is required.' },
      { status: 400 }
    );
  }

  let migration0021Required = false;
  let migration0018Required = false;
  let migration0017Required = false;
  const uploadedPanelUrls = await uploadSlicedPanelsIfProvided({
    rawPanels: body.slicedPanelDataUrls ?? body.sliced_panel_data_urls,
    userId: auth.user.id,
    seriesId,
    assetId,
  });
  const effectivePayload: ValidatedWorldAssetInput =
    uploadedPanelUrls.length > 0
      ? {
          ...payload,
          element_sheet_urls: sanitizeHttpUrlArray(
            [...uploadedPanelUrls, ...payload.element_sheet_urls],
            8
          ),
          reference_sheet_json: {
            ...payload.reference_sheet_json,
            ...(uploadedPanelUrls[0] ? { frontImageUrl: uploadedPanelUrls[0] } : {}),
            ...(uploadedPanelUrls[1] ? { threeQuarterImageUrl: uploadedPanelUrls[1] } : {}),
            ...(uploadedPanelUrls[2] ? { expressionSheetUrl: uploadedPanelUrls[2] } : {}),
          },
          reference_binding_mode: 'stylized_element_sheet',
        }
      : payload;
  const updatedAt = new Date().toISOString();
  let { data: updated, error: updateError } = await auth.db
    .from('forge_world_assets')
    .update({
      ...effectivePayload,
      updated_at: updatedAt,
    })
    .eq('id', assetId)
    .eq('series_id', seriesId)
    .select('*')
    .maybeSingle();

  if (updateError && isMissingColumnError(updateError)) {
    migration0021Required = true;
    const pre0021Res = await auth.db
      .from('forge_world_assets')
      .update({
        ...stripPhase23WorldColumns(effectivePayload),
        updated_at: updatedAt,
      })
      .eq('id', assetId)
      .eq('series_id', seriesId)
      .select('*')
      .maybeSingle();
    updated = pre0021Res.data;
    updateError = pre0021Res.error;
  }

  if (updateError && isMissingColumnError(updateError)) {
    migration0018Required = true;
    const pre0018Res = await auth.db
      .from('forge_world_assets')
      .update({
        ...stripPhase20WorldColumns(stripPhase23WorldColumns(effectivePayload)),
        updated_at: updatedAt,
      })
      .eq('id', assetId)
      .eq('series_id', seriesId)
      .select('*')
      .maybeSingle();
    updated = pre0018Res.data;
    updateError = pre0018Res.error;
  }

  if (updateError && isMissingColumnError(updateError)) {
    migration0017Required = true;
    const retryRes = await auth.db
      .from('forge_world_assets')
      .update({
        ...stripReferenceSheetColumn(
          stripPhase20WorldColumns(stripPhase23WorldColumns(effectivePayload))
        ),
        updated_at: updatedAt,
      })
      .eq('id', assetId)
      .eq('series_id', seriesId)
      .select('*')
      .maybeSingle();
    updated = retryRes.data;
    updateError = retryRes.error;
  }

  if (updateError) {
    if (isMissingSchemaError(updateError)) {
      const synthetic = buildSyntheticAsset(
        seriesId,
        auth.series.creator_id,
        effectivePayload,
        assetId
      );
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        migration0017Required,
        migration0018Required,
        migration0021Required,
        asset: synthetic,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(updateError, 'Unable to update World Vault asset.') },
      { status: 400 }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: 'World Vault asset not found in this series.' },
      { status: 404 }
    );
  }

  const rawNormalized = normalizeWorldAssetRow(updated);
  const normalized = rawNormalized
    ? {
        ...rawNormalized,
        ...(migration0021Required
          ? {
              raw_source_photo_url: effectivePayload.raw_source_photo_url,
              stylized_turnaround_url: effectivePayload.stylized_turnaround_url,
              element_sheet_urls: effectivePayload.element_sheet_urls,
              reference_binding_mode: effectivePayload.reference_binding_mode,
              anatomy_tiers_json: effectivePayload.anatomy_tiers_json,
              beat_vfx_rules_json: effectivePayload.beat_vfx_rules_json,
            }
          : {}),
        ...(migration0018Required
          ? { voice_profile_json: effectivePayload.voice_profile_json }
          : {}),
        ...(migration0017Required
          ? { reference_sheet_json: effectivePayload.reference_sheet_json }
          : {}),
      }
    : null;

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0005Required: false,
    migration0017Required,
    migration0018Required,
    migration0021Required,
    ...(uploadedPanelUrls.length > 0 ? { uploadedPanelUrls } : {}),
    asset: normalized,
  });
}

export async function DELETE(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request, true);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const searchParams = request.nextUrl.searchParams;
  const seriesId = extractSeriesId(body, searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const assetId = (searchParams.get('id') ?? trimText(body.id, 64)).trim();
  if (!assetId) {
    return NextResponse.json({ error: 'Asset id is required.' }, { status: 400 });
  }

  if (!UUID_RE.test(assetId)) {
    const { error: probeError } = await auth.db
      .from('forge_world_assets')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
      });
    }

    return NextResponse.json(
      { error: 'A valid asset id UUID is required.' },
      { status: 400 }
    );
  }

  const { error: deleteError } = await auth.db
    .from('forge_world_assets')
    .delete()
    .eq('id', assetId)
    .eq('series_id', seriesId);

  if (deleteError) {
    if (isMissingSchemaError(deleteError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(deleteError, 'Unable to delete World Vault asset.') },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0005Required: false,
    deletedId: assetId,
  });
}
