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
  sanitizeCameraLutRules,
  sanitizeCharacterReferenceSheet,
  sanitizeCharacterVoiceProfile,
  sanitizeHttpUrl,
  sanitizeStateVariants,
  trimText,
  UUID_RE,
  VALID_ASSET_TYPES,
} from '@/lib/forge/ownership';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import type {
  CharacterReferenceSheet,
  CharacterVoiceProfile,
  ForgeAssetType,
  ForgeCameraLutRules,
  ForgeStateVariant,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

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
  state_variants: ForgeStateVariant[];
  camera_lut_rules: ForgeCameraLutRules;
  sort_order: number;
}

function stripPhase20WorldColumns(
  payload: ValidatedWorldAssetInput
): Omit<ValidatedWorldAssetInput, 'voice_profile_json'> {
  const { voice_profile_json: _vpj, ...rest } = payload;
  void _vpj;
  return rest;
}

function stripReferenceSheetColumn(
  payload: Omit<ValidatedWorldAssetInput, 'voice_profile_json'>
): Omit<ValidatedWorldAssetInput, 'voice_profile_json' | 'reference_sheet_json'> {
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
    migration0018Required = true;
    const pre0018Res = await auth.db
      .from('forge_world_assets')
      .insert({
        series_id: seriesId,
        creator_id: auth.series.creator_id,
        ...stripPhase20WorldColumns(payload),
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
        ...stripReferenceSheetColumn(stripPhase20WorldColumns(payload)),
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

  let migration0018Required = false;
  let migration0017Required = false;
  const updatedAt = new Date().toISOString();
  let { data: updated, error: updateError } = await auth.db
    .from('forge_world_assets')
    .update({
      ...payload,
      updated_at: updatedAt,
    })
    .eq('id', assetId)
    .eq('series_id', seriesId)
    .select('*')
    .maybeSingle();

  if (updateError && isMissingColumnError(updateError)) {
    migration0018Required = true;
    const pre0018Res = await auth.db
      .from('forge_world_assets')
      .update({
        ...stripPhase20WorldColumns(payload),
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
        ...stripReferenceSheetColumn(stripPhase20WorldColumns(payload)),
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
        payload,
        assetId
      );
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        migration0017Required,
        migration0018Required,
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
        ...(migration0018Required ? { voice_profile_json: payload.voice_profile_json } : {}),
        ...(migration0017Required
          ? { reference_sheet_json: payload.reference_sheet_json }
          : {}),
      }
    : null;

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0005Required: false,
    migration0017Required,
    migration0018Required,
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
