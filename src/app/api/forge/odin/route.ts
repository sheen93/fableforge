import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
  validateAllowedUpstreamUrl,
} from '@/lib/forge/byok-crypto';
import { isValidGeminiApiKeyFormat } from '@/lib/forge/gemini-omni-protocol';
import {
  auditWorkspaceContinuity,
  expandDirectiveToShotDraftsHeuristic,
} from '@/lib/forge/odin-continuity-auditor';
import {
  compilePlatformDialectPacket,
  normalizeTargetModelToPlatformSlug,
  ODIN_PLATFORM_LIST,
  ODIN_PLATFORM_SPECS,
  platformSlugToTargetModelLabel,
  recommendPlatformForShot,
} from '@/lib/forge/odin-platform-registry';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  normalizeEpisodePlanRow,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  resolveAspectRatio,
  trimText,
  UUID_RE,
  VALID_ASPECT_RATIOS,
  VALID_CAMERA_MOTIONS,
  VALID_SHOT_TYPES,
} from '@/lib/forge/ownership';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import {
  buildKvStablePromptEnvelope,
  runTextLlmWithFreeFailover,
} from '@/lib/odin/odin-llm-router';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeShotType,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  OdinContinuityCategory,
  OdinContinuityIssue,
  OdinContinuitySeverity,
  OdinDirectiveMode,
  OdinDirectiveResponse,
  OdinEngineSource,
  OdinPlatformSlug,
  OdinShotPlatformRecommendation,
} from '@/lib/types/phase6-odin-bridge.types';

const VALID_DIRECTIVE_MODES = new Set<OdinDirectiveMode>([
  'scene_expansion',
  'platform_routing',
  'continuity_audit',
  'dialect_compile',
]);

const VALID_CONTINUITY_SEVERITIES = new Set<OdinContinuitySeverity>(['high', 'medium', 'tip']);
const VALID_CONTINUITY_CATEGORIES = new Set<OdinContinuityCategory>([
  'wardrobe',
  'seed_lock',
  'match_cut',
  'aspect_ratio',
  'dialogue_audio',
  'camera_axis',
]);

type LlmProviderSlug = 'gemini_veo' | 'openrouter' | 'openai';

interface ResolvedLlmCredential {
  provider: LlmProviderSlug;
  apiKey: string;
  engineSource: Exclude<OdinEngineSource, 'heuristic'>;
  label: string;
}

const LLM_RATE_LIMIT_MAX = 15;
const LLM_RATE_LIMIT_WINDOW_MS = 60_000;
const LLM_TIMEOUT_MS = 12_000;
const userLlmTimestamps = new Map<string, number[]>();

function consumeLlmRateLimit(userId: string): boolean {
  const now = Date.now();
  const cutoff = now - LLM_RATE_LIMIT_WINDOW_MS;
  const recent = (userLlmTimestamps.get(userId) ?? []).filter((ts) => ts > cutoff);

  if (recent.length >= LLM_RATE_LIMIT_MAX) {
    userLlmTimestamps.set(userId, recent);
    return false;
  }

  recent.push(now);
  userLlmTimestamps.set(userId, recent);

  if (userLlmTimestamps.size > 1000) {
    for (const [key, entries] of userLlmTimestamps.entries()) {
      if (entries.every((ts) => ts <= cutoff)) {
        userLlmTimestamps.delete(key);
      }
    }
  }

  return true;
}

function isOdinPlatformSlug(val: unknown): val is OdinPlatformSlug {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, val)
  );
}

function inferLlmProviderFromHeader(
  rawProvider: string | null,
  apiKey: string
): LlmProviderSlug | null {
  const normalized = (rawProvider ?? '').trim().toLowerCase();
  if (
    normalized === 'gemini' ||
    normalized === 'veo' ||
    normalized === 'gemini_veo'
  ) {
    return 'gemini_veo';
  }
  if (normalized === 'openrouter' || normalized === 'openai') {
    return normalized;
  }
  if (normalized) {
    // Caller explicitly specified a non-LLM video provider (e.g., fal_ai/runway/higgsfield)
    return null;
  }
  if (isValidGeminiApiKeyFormat(apiKey)) return 'gemini_veo';
  if (apiKey.startsWith('sk-or-')) return 'openrouter';
  if (apiKey.startsWith('sk-')) return 'openai';
  return null;
}

function stripJsonCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenceMatch = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function parseJsonObjectSafe(rawText: string): Record<string, unknown> | null {
  const cleaned = stripJsonCodeFences(rawText);
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch (primaryErr) {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as unknown;
        return isRecord(sliced) ? sliced : null;
      } catch (fallbackErr) {
        console.warn(
          '[api/forge/odin] unable to parse fallback JSON block:',
          redactSecrets(fallbackErr instanceof Error ? fallbackErr.message : 'parse error')
        );
        return null;
      }
    }
    console.warn(
      '[api/forge/odin] LLM output was not valid JSON:',
      redactSecrets(primaryErr instanceof Error ? primaryErr.message : 'parse error')
    );
    return null;
  }
}

async function resolveLlmCredentials(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
}): Promise<ResolvedLlmCredential[]> {
  const candidates: ResolvedLlmCredential[] = [];
  const seen = new Set<string>();

  const pushUnique = (item: ResolvedLlmCredential) => {
    const key = `${item.provider}:${item.apiKey}`;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(item);
    }
  };

  // (1) Ephemeral caller BYOK header
  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  if (headerKey.length >= 8) {
    const headerProvider = inferLlmProviderFromHeader(
      params.request.headers.get('x-ff-byok-provider'),
      headerKey
    );
    if (headerProvider) {
      pushUnique({
        provider: headerProvider,
        apiKey: headerKey,
        engineSource: 'byok_llm',
        label: `ephemeral:${headerProvider}`,
      });
    }
  }

  // (2) Active encrypted_cloud key from maker_provider_connections
  if (isCloudEncryptionConfigured()) {
    const { data: connRows, error: connErr } = await params.supabase
      .from('maker_provider_connections')
      .select('provider, encrypted_key_ciphertext')
      .eq('user_id', params.userId)
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .in('provider', ['gemini_veo', 'openrouter', 'openai']);

    if (connErr) {
      if (!isMissingSchemaError(connErr)) {
        console.warn('[api/forge/odin] BYOK cloud connection lookup warning:', connErr.message);
      }
    } else if (Array.isArray(connRows)) {
      const priority: Record<LlmProviderSlug, number> = {
        gemini_veo: 0,
        openrouter: 1,
        openai: 2,
      };
      const typedRows: Array<{
        provider: LlmProviderSlug;
        encrypted_key_ciphertext: string;
      }> = [];
      for (const rawRow of connRows as unknown[]) {
        if (!isRecord(rawRow)) continue;
        const prov = rawRow.provider;
        const cipher = rawRow.encrypted_key_ciphertext;
        if (
          (prov === 'gemini_veo' || prov === 'openrouter' || prov === 'openai') &&
          typeof cipher === 'string' &&
          cipher.length > 0
        ) {
          typedRows.push({ provider: prov, encrypted_key_ciphertext: cipher });
        }
      }
      typedRows.sort((a, b) => priority[a.provider] - priority[b.provider]);

      for (const row of typedRows) {
        try {
          const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
          pushUnique({
            provider: row.provider,
            apiKey: decrypted,
            engineSource: 'byok_llm',
            label: `cloud:${row.provider}`,
          });
        } catch (err) {
          console.warn(
            '[api/forge/odin] failed decrypting cloud BYOK key:',
            redactSecrets(err instanceof Error ? err.message : 'decrypt failure')
          );
        }
      }
    }
  }

  // (3) Server GEMINI_API_KEY
  const serverGeminiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (serverGeminiKey.length >= 12) {
    pushUnique({
      provider: 'gemini_veo',
      apiKey: serverGeminiKey,
      engineSource: 'gemini_server',
      label: 'server:gemini-2.5-flash',
    });
  }

  return candidates;
}

async function callUpstreamOdinLlm(
  credential: ResolvedLlmCredential,
  systemPrompt: string,
  userPrompt: string
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; reason: string }> {
  try {
    if (credential.provider === 'gemini_veo') {
      const endpoint = validateAllowedUpstreamUrl(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
      );
      if (!endpoint) {
        return { ok: false, reason: 'Upstream Gemini URL failed allowlist validation.' };
      }

      const res = await fetch(endpoint.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': credential.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: userPrompt }],
            },
          ],
          generationConfig: {
            temperature: 0.35,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (!res.ok) {
        const errText = redactSecrets(await res.text(), [credential.apiKey]).slice(0, 180);
        return {
          ok: false,
          reason: `Gemini returned HTTP ${res.status}${errText ? `: ${errText}` : ''}`,
        };
      }

      const payload = (await res.json()) as unknown;
      if (!isRecord(payload) || !Array.isArray(payload.candidates)) {
        return { ok: false, reason: 'Gemini returned unexpected payload structure.' };
      }
      const firstCandidate = payload.candidates[0];
      if (!isRecord(firstCandidate) || !isRecord(firstCandidate.content)) {
        return { ok: false, reason: 'Gemini returned no content candidate.' };
      }
      const parts = Array.isArray(firstCandidate.content.parts)
        ? firstCandidate.content.parts
        : [];
      const textPart = parts.find(
        (p): p is { text: string } => isRecord(p) && typeof p.text === 'string'
      );
      if (!textPart) {
        return { ok: false, reason: 'Gemini response contained no JSON text part.' };
      }

      const parsed = parseJsonObjectSafe(textPart.text);
      return parsed
        ? { ok: true, data: parsed }
        : { ok: false, reason: 'Gemini output was not valid JSON.' };
    }

    const endpointUrl =
      credential.provider === 'openrouter'
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';

    const endpoint = validateAllowedUpstreamUrl(endpointUrl);
    if (!endpoint) {
      return { ok: false, reason: 'Upstream LLM URL failed allowlist validation.' };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${credential.apiKey}`,
    };

    if (credential.provider === 'openrouter') {
      headers['HTTP-Referer'] =
        process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://fableforge-gamma.vercel.app';
      headers['X-Title'] = 'FableForge Eye of Odin';
    }

    const modelName =
      credential.provider === 'openrouter' ? 'google/gemini-2.5-flash' : 'gpt-4o-mini';

    const res = await fetch(endpoint.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
      headers,
      body: JSON.stringify({
        model: modelName,
        temperature: 0.35,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errText = redactSecrets(await res.text(), [credential.apiKey]).slice(0, 180);
      return {
        ok: false,
        reason: `${credential.provider} returned HTTP ${res.status}${errText ? `: ${errText}` : ''}`,
      };
    }

    const payload = (await res.json()) as unknown;
    if (!isRecord(payload) || !Array.isArray(payload.choices)) {
      return { ok: false, reason: 'Upstream chat completion returned invalid structure.' };
    }
    const firstChoice = payload.choices[0];
    if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) {
      return { ok: false, reason: 'Upstream chat completion returned empty message.' };
    }
    const content = typeof firstChoice.message.content === 'string' ? firstChoice.message.content : '';
    const parsed = parseJsonObjectSafe(content);
    return parsed
      ? { ok: true, data: parsed }
      : { ok: false, reason: 'LLM response was not valid JSON.' };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Upstream LLM request failed.';
    return { ok: false, reason: redactSecrets(rawMsg, [credential.apiKey]).slice(0, 200) };
  }
}

function buildSplitAndCostFromDrafts(
  drafts: ForgeShotDraft[],
  assetById: Map<string, ForgeWorldAsset>
): {
  recommendations: OdinShotPlatformRecommendation[];
  totalEstimatedCostUsd: number;
  platformSplit: Record<string, number>;
} {
  const recommendations: OdinShotPlatformRecommendation[] = [];
  const platformSplit: Record<string, number> = {};
  let totalCost = 0;

  for (let i = 0; i < drafts.length; i += 1) {
    const draft = drafts[i];
    const chars = draft.character_asset_ids
      .map((id) => assetById.get(id))
      .filter((item): item is ForgeWorldAsset => Boolean(item));
    const loc = draft.location_asset_id ? assetById.get(draft.location_asset_id) ?? null : null;
    const lens = draft.lens_asset_id ? assetById.get(draft.lens_asset_id) ?? null : null;
    const rec = recommendPlatformForShot(
      { ...draft, id: `draft-${i + 1}` },
      chars,
      loc,
      lens
    );
    const chosenSlug = normalizeTargetModelToPlatformSlug(draft.target_model);
    platformSplit[chosenSlug] = (platformSplit[chosenSlug] ?? 0) + 1;
    const chosenCost = Number(
      (
        ODIN_PLATFORM_SPECS[chosenSlug].typicalUsdPerSecond *
        Math.max(1, draft.duration_seconds)
      ).toFixed(2)
    );
    totalCost += chosenCost;
    recommendations.push({
      ...rec,
      recommendedPlatform: chosenSlug,
      targetModelLabel: ODIN_PLATFORM_SPECS[chosenSlug].targetModelLabel,
      estimatedCostUsd: chosenCost,
    });
  }

  return {
    recommendations,
    totalEstimatedCostUsd: Number(totalCost.toFixed(2)),
    platformSplit,
  };
}

function buildDeterministicRouting(
  shots: ForgeShotCard[],
  assetById: Map<string, ForgeWorldAsset>
): {
  recommendations: OdinShotPlatformRecommendation[];
  totalEstimatedCostUsd: number;
  platformSplit: Record<string, number>;
} {
  const recommendations: OdinShotPlatformRecommendation[] = [];
  const platformSplit: Record<string, number> = {};
  let totalCost = 0;

  for (const shot of shots) {
    const chars = shot.character_asset_ids
      .map((id) => assetById.get(id))
      .filter((item): item is ForgeWorldAsset => Boolean(item));
    const loc = shot.location_asset_id ? assetById.get(shot.location_asset_id) ?? null : null;
    const lens = shot.lens_asset_id ? assetById.get(shot.lens_asset_id) ?? null : null;
    const rec = recommendPlatformForShot(shot, chars, loc, lens);
    recommendations.push(rec);
    platformSplit[rec.recommendedPlatform] = (platformSplit[rec.recommendedPlatform] ?? 0) + 1;
    totalCost += rec.estimatedCostUsd;
  }

  return {
    recommendations,
    totalEstimatedCostUsd: Number(totalCost.toFixed(2)),
    platformSplit,
  };
}

function sanitizeExpandedShotsFromLlm(params: {
  rawShots: unknown;
  fallbackShots: ForgeShotDraft[];
  worldAssets: ForgeWorldAsset[];
  defaultAspectRatio: AspectRatio;
  preferredPlatform?: string;
  maxShots: number;
}): ForgeShotDraft[] {
  if (!Array.isArray(params.rawShots)) return params.fallbackShots;

  const characters = params.worldAssets.filter((a) => a.asset_type === 'character');
  const locations = params.worldAssets.filter((a) => a.asset_type === 'location');
  const lenses = params.worldAssets.filter((a) => a.asset_type === 'lens_lut');
  const defaultLocId = locations[0]?.id ?? null;
  const defaultLensId = lenses[0]?.id ?? null;

  const parsed: ForgeShotDraft[] = [];

  for (let i = 0; i < params.rawShots.length && parsed.length < params.maxShots; i += 1) {
    const item = params.rawShots[i];
    if (!isRecord(item)) continue;

    const visualPrompt = trimText(item.visual_prompt ?? item.visualPrompt, 2400);
    if (!visualPrompt) continue;

    const rawShotType = trimText(item.shot_type ?? item.shotType, 40) as ForgeShotType;
    const shotType: ForgeShotType = VALID_SHOT_TYPES.has(rawShotType) ? rawShotType : 'medium';

    const rawCameraMotion = trimText(
      item.camera_motion ?? item.cameraMotion,
      40
    ) as ForgeCameraMotion;
    const cameraMotion: ForgeCameraMotion = VALID_CAMERA_MOTIONS.has(rawCameraMotion)
      ? rawCameraMotion
      : 'slow_push_in';

    const rawAspect = trimText(item.aspect_ratio ?? item.aspectRatio, 16) as AspectRatio;
    const aspectRatio: AspectRatio = VALID_ASPECT_RATIOS.has(rawAspect)
      ? rawAspect
      : params.defaultAspectRatio;

    const durationSeconds = clampNumber(
      item.duration_seconds ?? item.durationSeconds,
      2,
      15,
      5,
      1
    );

    const candidatePlatformRaw =
      params.preferredPlatform && params.preferredPlatform !== 'auto'
        ? params.preferredPlatform
        : trimText(item.target_model ?? item.targetModel ?? item.recommended_platform, 60);
    const platformSlug = normalizeTargetModelToPlatformSlug(candidatePlatformRaw);
    const targetModel = platformSlugToTargetModelLabel(platformSlug);

    // Match character names or IDs strictly against real series World Vault characters
    const matchedCharIds: string[] = [];
    const nameHintRaw = Array.isArray(item.character_names)
      ? item.character_names
      : Array.isArray(item.character_asset_ids)
        ? item.character_asset_ids
        : [];
    for (const token of nameHintRaw) {
      if (typeof token !== 'string') continue;
      const lower = token.trim().toLowerCase();
      const found = characters.find(
        (c) => c.id === token.trim() || c.name.toLowerCase() === lower || c.name.toLowerCase().includes(lower)
      );
      if (found && !matchedCharIds.includes(found.id)) {
        matchedCharIds.push(found.id);
      }
    }
    if (matchedCharIds.length === 0 && characters.length > 0) {
      const promptLower = `${visualPrompt} ${trimText(item.speaker_name, 80)}`.toLowerCase();
      for (const char of characters) {
        const firstWord = (char.name.split(/\s+/)[0] ?? char.name).toLowerCase();
        if (firstWord.length >= 2 && promptLower.includes(firstWord)) {
          matchedCharIds.push(char.id);
        }
      }
      if (matchedCharIds.length === 0) {
        matchedCharIds.push(characters[0].id);
      }
    }

    const firstChar = characters.find((c) => c.id === matchedCharIds[0]) ?? characters[0] ?? null;
    const rawWardrobe = trimText(item.wardrobe_variant_label ?? item.wardrobeVariantLabel, 80);
    const matchedWardrobe =
      firstChar && rawWardrobe
        ? firstChar.state_variants.find(
            (v) => v.label.toLowerCase() === rawWardrobe.toLowerCase()
          )?.label ?? firstChar.state_variants[0]?.label ?? null
        : firstChar?.state_variants[0]?.label ?? null;

    const rawLocName = trimText(item.location_name ?? item.locationName, 120).toLowerCase();
    const matchedLoc = rawLocName
      ? locations.find((l) => l.name.toLowerCase().includes(rawLocName))
      : null;

    parsed.push({
      shot_number: parsed.length + 1,
      scene_slugline: trimText(item.scene_slugline ?? item.sceneSlugline, 160) || 'SCENE · ODIN EXPANSION',
      shot_type: shotType,
      camera_motion: cameraMotion,
      aspect_ratio: aspectRatio,
      duration_seconds: durationSeconds,
      target_model: targetModel,
      visual_prompt: visualPrompt,
      negative_prompt:
        trimText(item.negative_prompt ?? item.negativePrompt, 800) ||
        'blurry, distorted anatomy, watermark, frame border',
      seed_used: firstChar?.seed_lock ?? null,
      sampler_cfg: null,
      dialogue_line: trimText(item.dialogue_line ?? item.dialogueLine, 1000),
      speaker_name: trimText(item.speaker_name ?? item.speakerName, 80),
      sfx_ambient_note: trimText(item.sfx_ambient_note ?? item.sfxAmbientNote, 400),
      first_frame_url: null,
      last_frame_url: null,
      links_from_prev_end_frame:
        parsed.length > 0 &&
        Boolean(item.links_from_prev_end_frame ?? item.linksFromPrevEndFrame ?? shotType !== 'establishing'),
      character_asset_ids: matchedCharIds,
      wardrobe_variant_label: matchedWardrobe,
      location_asset_id: matchedLoc?.id ?? defaultLocId,
      lens_asset_id: defaultLensId,
      human_craft_note:
        trimText(item.human_craft_note ?? item.humanCraftNote, 600) ||
        `Eye of Odin directed beat ${parsed.length + 1}.`,
      render_status: 'planned',
    });
  }

  return parsed.length > 0 ? parsed : params.fallbackShots;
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

  const rawMode = trimText(body.directiveMode ?? body.directive_mode, 40);
  if (!VALID_DIRECTIVE_MODES.has(rawMode as OdinDirectiveMode)) {
    return NextResponse.json(
      {
        error:
          'directiveMode must be one of scene_expansion, platform_routing, continuity_audit, or dialect_compile.',
      },
      { status: 400 }
    );
  }
  const directiveMode = rawMode as OdinDirectiveMode;

  const requestedEpisodePlanId = trimText(body.episodePlanId ?? body.episode_plan_id, 64) || null;
  const requestedShotId = trimText(body.shotId ?? body.shot_id, 64) || null;
  const directorBrief = trimText(
    body.directorBrief ?? body.director_brief ?? body.prompt ?? body.brief,
    8000
  );
  const preferredPlatformRaw = trimText(
    body.preferredPlatform ?? body.preferred_platform ?? body.platform ?? body.platformSlug,
    40
  ).toLowerCase();

  // Load series Forge workspace snapshot from DB (with pre-0005 client fallback)
  const [worldAssetsRes, episodePlansRes, shotCardsRes] = await Promise.all([
    auth.db
      .from('forge_world_assets')
      .select('*')
      .eq('series_id', seriesId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    auth.db
      .from('forge_episode_plans')
      .select('*')
      .eq('series_id', seriesId)
      .order('season_number', { ascending: true })
      .order('episode_number', { ascending: true }),
    auth.db
      .from('forge_shot_cards')
      .select('*')
      .eq('series_id', seriesId)
      .order('shot_number', { ascending: true }),
  ]);

  const seriesDefaultAspect = auth.series.primary_aspect_ratio;
  const defaultAspectRatio = resolveAspectRatio(seriesDefaultAspect, '16:9');

  let worldAssets: ForgeWorldAsset[] = !worldAssetsRes.error
    ? (worldAssetsRes.data ?? [])
        .map((r) => normalizeWorldAssetRow(r))
        .filter((x): x is ForgeWorldAsset => x !== null)
    : [];

  let episodePlans: ForgeEpisodePlan[] = !episodePlansRes.error
    ? (episodePlansRes.data ?? [])
        .map((r) => normalizeEpisodePlanRow(r, seriesDefaultAspect))
        .filter((x): x is ForgeEpisodePlan => x !== null)
    : [];

  let shotCards: ForgeShotCard[] = !shotCardsRes.error
    ? (shotCardsRes.data ?? [])
        .map((r) => normalizeShotCardRow(r, seriesDefaultAspect))
        .filter((x): x is ForgeShotCard => x !== null)
    : [];

  // Overlay live normalized client workspace snapshot when provided (preserves unsaved Room 3 edits & pre-0005 localStorage mode)
  if (Array.isArray(body.worldAssets)) {
    const clientAssets = body.worldAssets
      .map((r) => normalizeWorldAssetRow(r))
      .filter((x): x is ForgeWorldAsset => x !== null && (!x.series_id || x.series_id === seriesId));
    if (worldAssets.length === 0 || clientAssets.length > 0) {
      const mergedMap = new Map<string, ForgeWorldAsset>(worldAssets.map((a) => [a.id, a]));
      for (const asset of clientAssets) {
        mergedMap.set(asset.id, { ...asset, series_id: seriesId });
      }
      worldAssets = Array.from(mergedMap.values());
    }
  }

  if (Array.isArray(body.episodePlans)) {
    const clientPlans = body.episodePlans
      .map((r) => normalizeEpisodePlanRow(r, seriesDefaultAspect))
      .filter((x): x is ForgeEpisodePlan => x !== null && (!x.series_id || x.series_id === seriesId));
    if (episodePlans.length === 0 || clientPlans.length > 0) {
      const mergedMap = new Map<string, ForgeEpisodePlan>(episodePlans.map((p) => [p.id, p]));
      for (const plan of clientPlans) {
        mergedMap.set(plan.id, { ...plan, series_id: seriesId });
      }
      episodePlans = Array.from(mergedMap.values());
    }
  }

  if (Array.isArray(body.shotCards)) {
    const clientShots = body.shotCards
      .map((r) => normalizeShotCardRow(r, seriesDefaultAspect))
      .filter((x): x is ForgeShotCard => x !== null && (!x.series_id || x.series_id === seriesId));
    if (clientShots.length > 0) {
      const mergedMap = new Map<string, ForgeShotCard>(shotCards.map((s) => [s.id, s]));
      for (const shot of clientShots) {
        mergedMap.set(shot.id, { ...shot, series_id: seriesId });
      }
      shotCards = Array.from(mergedMap.values());
    }
  }

  let activeEpisodePlan: ForgeEpisodePlan | null =
    (requestedEpisodePlanId
      ? episodePlans.find((p) => p.id === requestedEpisodePlanId) ?? null
      : episodePlans[0] ?? null);

  if (isRecord(body.episodePlan)) {
    const normalizedPlan = normalizeEpisodePlanRow(body.episodePlan, seriesDefaultAspect);
    if (normalizedPlan && (!normalizedPlan.series_id || normalizedPlan.series_id === seriesId)) {
      activeEpisodePlan = { ...normalizedPlan, series_id: seriesId };
    }
  }

  const scopedShots = (
    activeEpisodePlan
      ? shotCards.filter((s) => s.episode_plan_id === activeEpisodePlan.id)
      : shotCards
  ).sort((a, b) => a.shot_number - b.shot_number);

  const effectiveShots = activeEpisodePlan ? scopedShots : shotCards;
  const assetById = new Map<string, ForgeWorldAsset>(worldAssets.map((a) => [a.id, a]));
  const maxShotsAllowed = auth.capabilities.canUseAdvancedForge ? 8 : 6;
  const requestedMaxShots = clampNumber(
    body.maxShots ?? body.max_shots,
    3,
    maxShotsAllowed,
    maxShotsAllowed
  );

  // Build deterministic baseline response first for every directive mode
  let response: OdinDirectiveResponse;
  let targetShotForDialect: ForgeShotCard | null = null;
  let targetPlatformForDialect: OdinPlatformSlug = 'kling';

  if (directiveMode === 'scene_expansion') {
    const drafts = expandDirectiveToShotDraftsHeuristic({
      directorBrief,
      episodePlan: activeEpisodePlan,
      worldAssets,
      maxShots: requestedMaxShots,
      defaultAspectRatio,
      preferredPlatform: preferredPlatformRaw || undefined,
    });
    const routing = buildSplitAndCostFromDrafts(drafts, assetById);
    const engineCount = Object.keys(routing.platformSplit).length || 1;
    response = {
      ok: true,
      directiveMode,
      engineSource: 'heuristic',
      summaryHeadline: `Expanded scene brief into ${drafts.length} director shots across ${engineCount} engine${engineCount === 1 ? '' : 's'} (est. $${routing.totalEstimatedCostUsd.toFixed(2)}).`,
      generatedShots: drafts,
      recommendations: routing.recommendations,
      totalEstimatedCostUsd: routing.totalEstimatedCostUsd,
      platformSplit: routing.platformSplit,
    };
  } else if (directiveMode === 'platform_routing') {
    const routing = buildDeterministicRouting(effectiveShots, assetById);
    const engineCount = Object.keys(routing.platformSplit).length || 1;
    response = {
      ok: true,
      directiveMode,
      engineSource: 'heuristic',
      summaryHeadline:
        effectiveShots.length > 0
          ? `Routed ${routing.recommendations.length} shot${routing.recommendations.length === 1 ? '' : 's'} across ${engineCount} AI cinema engine${engineCount === 1 ? '' : 's'} (est. $${routing.totalEstimatedCostUsd.toFixed(2)}).`
          : 'No shots queued in this episode yet — add shots in Room 3 or expand a brief first.',
      recommendations: routing.recommendations,
      totalEstimatedCostUsd: routing.totalEstimatedCostUsd,
      platformSplit: routing.platformSplit,
    };
  } else if (directiveMode === 'continuity_audit') {
    const audit = auditWorkspaceContinuity({
      episodePlans,
      activeEpisodePlan,
      shotCards: effectiveShots,
      worldAssets,
    });
    const routing = buildDeterministicRouting(effectiveShots, assetById);
    response = {
      ok: true,
      directiveMode,
      engineSource: 'heuristic',
      summaryHeadline: `Continuity Score ${audit.score}/100 · ${audit.issues.length} ${audit.issues.length === 1 ? 'note' : 'notes'} detected.`,
      continuityScore: audit.score,
      issues: audit.issues,
      recommendations: routing.recommendations,
      totalEstimatedCostUsd: audit.totalEstimatedCostUsd,
      platformSplit: audit.platformSplit,
    };
  } else {
    // dialect_compile
    if (isRecord(body.shot)) {
      targetShotForDialect = normalizeShotCardRow(
        {
          ...body.shot,
          id: trimText(body.shot.id, 64) || requestedShotId || crypto.randomUUID(),
          series_id: seriesId,
          episode_plan_id:
            trimText(body.shot.episode_plan_id, 64) || activeEpisodePlan?.id || 'local-ep',
        },
        seriesDefaultAspect
      );
    }
    if (!targetShotForDialect && requestedShotId) {
      targetShotForDialect = shotCards.find((s) => s.id === requestedShotId) ?? null;
    }
    if (!targetShotForDialect && effectiveShots.length > 0) {
      targetShotForDialect = effectiveShots[0];
    }

    if (!targetShotForDialect) {
      return NextResponse.json(
        { error: 'A valid shotId or shot payload is required for dialect compilation.' },
        { status: 400 }
      );
    }

    targetPlatformForDialect = isOdinPlatformSlug(preferredPlatformRaw)
      ? preferredPlatformRaw
      : normalizeTargetModelToPlatformSlug(targetShotForDialect.target_model);

    const chars = targetShotForDialect.character_asset_ids
      .map((id) => assetById.get(id))
      .filter((item): item is ForgeWorldAsset => Boolean(item));
    const loc = targetShotForDialect.location_asset_id
      ? assetById.get(targetShotForDialect.location_asset_id) ?? null
      : null;
    const lens = targetShotForDialect.lens_asset_id
      ? assetById.get(targetShotForDialect.lens_asset_id) ?? null
      : null;

    const dialectPacket = compilePlatformDialectPacket({
      platform: targetPlatformForDialect,
      shot: targetShotForDialect,
      seriesSlug: auth.series.slug,
      creatorHandle: auth.creator?.handle,
      characters: chars,
      location: loc,
      lensLut: lens,
    });
    const rec = recommendPlatformForShot(targetShotForDialect, chars, loc, lens);
    dialectPacket.recommendedReason =
      rec.recommendedPlatform === targetPlatformForDialect
        ? rec.detailedRationale
        : `${ODIN_PLATFORM_SPECS[targetPlatformForDialect].displayName} dialect compiled. (Odin top pick for this shot: ${rec.targetModelLabel} — ${rec.shortReason}.)`;

    response = {
      ok: true,
      directiveMode,
      engineSource: 'heuristic',
      summaryHeadline: `Compiled ${dialectPacket.platformDisplayName} dialect packet for Shot ${String(targetShotForDialect.shot_number).padStart(2, '0')}.`,
      dialectPacket,
      recommendations: [rec],
      totalEstimatedCostUsd: dialectPacket.estimatedCostUsd,
      platformSplit: { [targetPlatformForDialect]: 1 },
    };
  }

  // Attempt LLM Enhancement if credentials exist and rate limit permits
  const credentials = await resolveLlmCredentials({
    request,
    supabase: auth.supabase,
    userId: auth.user.id,
  });

  const canSkipLlmEmptyShots =
    (directiveMode === 'platform_routing' || directiveMode === 'continuity_audit') &&
    effectiveShots.length === 0 &&
    worldAssets.length === 0;

  if (credentials.length > 0 && !canSkipLlmEmptyShots) {
    const withinLimit = consumeLlmRateLimit(auth.user.id);
    if (!withinLimit) {
      response.notice =
        'Eye of Odin LLM cadence limit reached (15 requests/min). Returned instant studio heuristic breakdown instead.';
    } else {
      const worldSummary = worldAssets.map((a) => ({
        id: a.id,
        type: a.asset_type,
        name: a.name,
        role: a.role_tag,
        visual: a.visual_prompt.slice(0, 220),
        seed: a.seed_lock,
        lora: a.lora_hash,
        voice: a.voice_profile,
        wardrobeStates: a.state_variants.map((v) => v.label),
      }));

      const shotSummary = effectiveShots.slice(0, 20).map((s) => ({
        id: s.id,
        shotNumber: s.shot_number,
        shotType: s.shot_type,
        cameraMotion: s.camera_motion,
        aspectRatio: s.aspect_ratio,
        durationSeconds: s.duration_seconds,
        targetModel: s.target_model,
        visualPrompt: s.visual_prompt.slice(0, 260),
        dialogueLine: s.dialogue_line.slice(0, 160),
        speaker: s.speaker_name,
        sfx: s.sfx_ambient_note.slice(0, 120),
        hasFirstFrame: Boolean(s.first_frame_url),
        hasLastFrame: Boolean(s.last_frame_url),
        linksFromPrev: s.links_from_prev_end_frame,
        characterIds: s.character_asset_ids,
        wardrobe: s.wardrobe_variant_label,
      }));

      const systemPrompt = [
        'You are Eye of Odin, an omniscient AI cinema showrunner and multi-platform prompt compiler for FableForge.',
        'Always respond with strict, valid JSON matching the requested schema. Never include markdown fences or commentary outside JSON.',
        'Preserve character names, seed locks, and human authorship clarity. Never invent fake asset UUIDs.',
      ].join(' ');

      let userPrompt = '';
      if (directiveMode === 'scene_expansion') {
        userPrompt = JSON.stringify({
          task: 'Expand the director brief into a coherent cinema shot list.',
          constraints: {
            maxShots: requestedMaxShots,
            defaultAspectRatio,
            preferredPlatform: preferredPlatformRaw || 'auto',
            allowedShotTypes: Array.from(VALID_SHOT_TYPES),
            allowedCameraMotions: Array.from(VALID_CAMERA_MOTIONS),
            allowedPlatforms: ODIN_PLATFORM_LIST.map((p) => p.slug),
          },
          seriesTitle: auth.series.title,
          episodeContext: activeEpisodePlan
            ? {
                episodeNumber: activeEpisodePlan.episode_number,
                title: activeEpisodePlan.title,
                logline: activeEpisodePlan.logline_beat,
                aPlot: activeEpisodePlan.a_plot_beat,
              }
            : null,
          directorBrief: directorBrief || activeEpisodePlan?.a_plot_beat || activeEpisodePlan?.logline_beat || '',
          worldVault: worldSummary,
          requiredOutputSchema: {
            summaryHeadline: 'string (concise 1-sentence breakdown headline)',
            shots: [
              {
                shot_number: 'number',
                scene_slugline: 'string',
                shot_type: 'one of allowedShotTypes',
                camera_motion: 'one of allowedCameraMotions',
                aspect_ratio: 'string',
                duration_seconds: 'number (2..15)',
                target_model: 'Kling | Higgsfield | Veo | Runway | Luma | ComfyUI / Flux | ElevenLabs',
                visual_prompt: 'vivid grounded cinematographic prompt incorporating World Vault character traits',
                negative_prompt: 'string',
                dialogue_line: 'string (empty if silent)',
                speaker_name: 'string',
                sfx_ambient_note: 'string',
                links_from_prev_end_frame: 'boolean',
                character_names: ['matching World Vault character name'],
                wardrobe_variant_label: 'matching wardrobe state or null',
                human_craft_note: 'director intention note',
              },
            ],
          },
        });
      } else if (directiveMode === 'platform_routing') {
        userPrompt = JSON.stringify({
          task: 'Route each shot to its optimal AI video/audio generator engine and explain why.',
          platformSpecs: ODIN_PLATFORM_LIST.map((p) => ({
            slug: p.slug,
            label: p.targetModelLabel,
            tagline: p.shortTagline,
            strengths: p.strengths,
            maxDurationSeconds: p.maxDurationSeconds,
            supportsNativeDialogueAudio: p.supportsNativeDialogueAudio,
          })),
          shots: shotSummary,
          baselineRecommendations: response.recommendations,
          requiredOutputSchema: {
            summaryHeadline: 'string',
            recommendations: [
              {
                shotId: 'existing shot id',
                shotNumber: 'number',
                recommendedPlatform: 'kling | higgsfield | veo | runway | luma | comfyui | elevenlabs',
                shortReason: '2-4 words',
                detailedRationale: '1-2 concise sentences referencing shot traits',
              },
            ],
          },
        });
      } else if (directiveMode === 'continuity_audit') {
        userPrompt = JSON.stringify({
          task: 'Perform a deep continuity, wardrobe, seed-lock, audio-visual, and camera-axis audit across this episode.',
          worldVault: worldSummary,
          episodeTargetAspectRatio: activeEpisodePlan?.target_aspect_ratio ?? defaultAspectRatio,
          shots: shotSummary,
          deterministicBaseline: {
            continuityScore: response.continuityScore,
            issues: response.issues,
          },
          requiredOutputSchema: {
            summaryHeadline: 'string',
            continuityScoreAdjustment: 'integer between -8 and 8 relative to deterministicBaseline',
            additionalIssues: [
              {
                severity: 'high | medium | tip',
                shotNumber: 'optional number',
                category: 'wardrobe | seed_lock | match_cut | aspect_ratio | dialogue_audio | camera_axis',
                title: 'short diagnostic title',
                fixSuggestion: 'actionable fix',
              },
            ],
          },
        });
      } else {
        // dialect_compile
        userPrompt = JSON.stringify({
          task: 'Refine the compiled prompt into the cleanest native dialect for the target generator without losing any seed locks, wardrobe details, or dialogue rules.',
          targetPlatform: targetPlatformForDialect,
          platformSpec: ODIN_PLATFORM_SPECS[targetPlatformForDialect],
          shot: targetShotForDialect,
          worldVault: worldSummary,
          deterministicBasePacket: response.dialectPacket,
          requiredOutputSchema: {
            summaryHeadline: 'string',
            formattedPrompt: 'native dialect prompt honoring platform syntax rules',
            negativePrompt: 'clean merged negative prompt',
            recommendedReason: '1 concise sentence explaining dialect adaptation',
          },
        });
      }

      const fallbackReasons: string[] = [];
      const applyLlmResult = (llmData: Record<string, unknown>, engineSource: OdinEngineSource) => {
        const customHeadline = trimText(llmData.summaryHeadline, 240);

        if (directiveMode === 'scene_expansion') {
          const mergedDrafts = sanitizeExpandedShotsFromLlm({
            rawShots: llmData.shots,
            fallbackShots: response.generatedShots ?? [],
            worldAssets,
            defaultAspectRatio,
            preferredPlatform: preferredPlatformRaw || undefined,
            maxShots: requestedMaxShots,
          });
          const routing = buildSplitAndCostFromDrafts(mergedDrafts, assetById);
          response = {
            ...response,
            engineSource,
            summaryHeadline:
              customHeadline ||
              `Eye of Odin expanded ${mergedDrafts.length} shots across ${Object.keys(routing.platformSplit).length} engine(s).`,
            generatedShots: mergedDrafts,
            recommendations: routing.recommendations,
            totalEstimatedCostUsd: routing.totalEstimatedCostUsd,
            platformSplit: routing.platformSplit,
          };
        } else if (directiveMode === 'platform_routing') {
          const baseRecs = response.recommendations ?? [];
          const llmRecs = Array.isArray(llmData.recommendations)
            ? llmData.recommendations.filter(isRecord)
            : [];
          const shotById = new Map<string, ForgeShotCard>(effectiveShots.map((s) => [s.id, s]));

          const mergedRecs = baseRecs.map((base) => {
            const match = llmRecs.find(
              (item) =>
                (typeof item.shotId === 'string' && item.shotId === base.shotId) ||
                (typeof item.shotNumber === 'number' && item.shotNumber === base.shotNumber)
            );
            if (!match) return base;

            const candidateSlug = trimText(match.recommendedPlatform, 32).toLowerCase();
            const chosenSlug: OdinPlatformSlug = isOdinPlatformSlug(candidateSlug)
              ? candidateSlug
              : base.recommendedPlatform;
            const spec = ODIN_PLATFORM_SPECS[chosenSlug];
            const shotObj = base.shotId ? shotById.get(base.shotId) : undefined;
            const duration = shotObj ? Math.max(1, shotObj.duration_seconds) : 5;
            const cost = Number((spec.typicalUsdPerSecond * duration).toFixed(2));

            return {
              ...base,
              recommendedPlatform: chosenSlug,
              targetModelLabel: spec.targetModelLabel,
              shortReason: trimText(match.shortReason, 60) || base.shortReason,
              detailedRationale:
                trimText(match.detailedRationale, 360) || base.detailedRationale,
              estimatedCostUsd: cost,
            };
          });

          const nextSplit: Record<string, number> = {};
          let nextTotal = 0;
          for (const rec of mergedRecs) {
            nextSplit[rec.recommendedPlatform] = (nextSplit[rec.recommendedPlatform] ?? 0) + 1;
            nextTotal += rec.estimatedCostUsd;
          }

          response = {
            ...response,
            engineSource,
            summaryHeadline: customHeadline || response.summaryHeadline,
            recommendations: mergedRecs,
            totalEstimatedCostUsd: Number(nextTotal.toFixed(2)),
            platformSplit: nextSplit,
          };
        } else if (directiveMode === 'continuity_audit') {
          const baseIssues = response.issues ?? [];
          const existingTitles = new Set(baseIssues.map((i) => i.title.toLowerCase()));
          const extraRaw = Array.isArray(llmData.additionalIssues)
            ? llmData.additionalIssues.filter(isRecord)
            : [];

          const extraIssues: OdinContinuityIssue[] = [];
          for (let idx = 0; idx < extraRaw.length; idx += 1) {
            const rawIssue = extraRaw[idx];
            const title = trimText(rawIssue.title, 180);
            const fixSuggestion = trimText(rawIssue.fixSuggestion, 360);
            if (!title || !fixSuggestion || existingTitles.has(title.toLowerCase())) {
              continue;
            }
            const sevRaw = trimText(rawIssue.severity, 20) as OdinContinuitySeverity;
            const catRaw = trimText(rawIssue.category, 30) as OdinContinuityCategory;
            const severity: OdinContinuitySeverity = VALID_CONTINUITY_SEVERITIES.has(sevRaw)
              ? sevRaw
              : 'tip';
            const category: OdinContinuityCategory = VALID_CONTINUITY_CATEGORIES.has(catRaw)
              ? catRaw
              : 'match_cut';
            const shotNum =
              typeof rawIssue.shotNumber === 'number' && Number.isFinite(rawIssue.shotNumber)
                ? Math.max(1, Math.round(rawIssue.shotNumber))
                : undefined;

            existingTitles.add(title.toLowerCase());
            extraIssues.push({
              id: `odin-llm-issue-${idx + 1}`,
              severity,
              shotNumber: shotNum,
              category,
              title,
              fixSuggestion,
            });
          }

          const mergedIssues = [...baseIssues, ...extraIssues].slice(0, 14);
          const adjustment = clampNumber(llmData.continuityScoreAdjustment, -8, 8, 0);
          const adjustedScore = Math.max(
            18,
            Math.min(100, (response.continuityScore ?? 85) + adjustment)
          );

          response = {
            ...response,
            engineSource,
            summaryHeadline:
              customHeadline ||
              `Continuity Score ${adjustedScore}/100 · ${mergedIssues.length} ${mergedIssues.length === 1 ? 'note' : 'notes'} detected.`,
            continuityScore: adjustedScore,
            issues: mergedIssues,
          };
        } else if (response.dialectPacket) {
          const refinedPrompt = trimText(llmData.formattedPrompt, 4000);
          const refinedNegative = trimText(llmData.negativePrompt, 1500);
          const refinedReason = trimText(llmData.recommendedReason, 320);

          response = {
            ...response,
            engineSource,
            summaryHeadline: customHeadline || response.summaryHeadline,
            dialectPacket: {
              ...response.dialectPacket,
              formattedPrompt: refinedPrompt || response.dialectPacket.formattedPrompt,
              negativePrompt: refinedNegative || response.dialectPacket.negativePrompt,
              recommendedReason: refinedReason || response.dialectPacket.recommendedReason,
            },
          };
        }
      };

      // Phase 26 free text failover: Groq (user BYOK -> server env) -> OpenRouter :free -> Gemini fallback
      const rawHeaderProvider = (request.headers.get('x-ff-byok-provider') ?? '').trim().toLowerCase();
      const rawHeaderKey = (request.headers.get('x-ff-byok-key') ?? '').trim();
      let userGroqKey: string | null = rawHeaderProvider === 'groq' && rawHeaderKey.length >= 16 ? rawHeaderKey : null;
      const userOpenRouterKey =
        rawHeaderProvider === 'openrouter' && rawHeaderKey.length >= 10
          ? rawHeaderKey
          : credentials.find((c) => c.provider === 'openrouter')?.apiKey ?? null;

      if (!userGroqKey && isCloudEncryptionConfigured()) {
        const { data: groqRows, error: groqErr } = await auth.supabase
          .from('maker_provider_connections')
          .select('encrypted_key_ciphertext')
          .eq('user_id', auth.user.id)
          .eq('provider', 'groq')
          .eq('storage_mode', 'encrypted_cloud')
          .eq('is_active', true)
          .limit(1);
        if (!groqErr && Array.isArray(groqRows) && isRecord(groqRows[0]) && typeof groqRows[0].encrypted_key_ciphertext === 'string') {
          try {
            userGroqKey = decryptByokKey(groqRows[0].encrypted_key_ciphertext);
          } catch (err) {
            console.warn('[api/forge/odin] unable to decrypt stored groq key:', redactSecrets(err instanceof Error ? err.message : 'decrypt error'));
          }
        }
      }

      const kvEnvelope = buildKvStablePromptEnvelope({
        staticSystemPrefix: systemPrompt,
        dynamicTailContext: '',
        userPrompt,
      });
      const freeFailoverRes = await runTextLlmWithFreeFailover({
        envelope: kvEnvelope,
        userGroqKey,
        userOpenRouterKey,
        jsonMode: true,
        timeoutMs: LLM_TIMEOUT_MS,
      });
      if (freeFailoverRes.ok && freeFailoverRes.engineSource) {
        const parsedFree = parseJsonObjectSafe(freeFailoverRes.text);
        if (parsedFree) {
          applyLlmResult(parsedFree, freeFailoverRes.engineSource);
        } else {
          fallbackReasons.push('Free failover LLM returned non-JSON output.');
        }
      }

      if (response.engineSource === 'heuristic') {
        for (const cred of credentials) {
          const llmResult = await callUpstreamOdinLlm(cred, systemPrompt, userPrompt);
          if (!llmResult.ok) {
            fallbackReasons.push(llmResult.reason);
            continue;
          }
          applyLlmResult(llmResult.data, cred.engineSource);
          break;
        }
      }

      if (response.engineSource === 'heuristic' && fallbackReasons.length > 0) {
        console.warn('[api/forge/odin] LLM enhancement fell back to heuristic:', fallbackReasons[0]);
        response.notice =
          'Upstream LLM engine was temporarily unavailable or timed out; returned instant deterministic studio breakdown.';
      }
    }
  }

  // Persist directive audit record into forge_odin_directives (graceful pre-0006 resilience)
  const validPlanIdForDb =
    activeEpisodePlan && UUID_RE.test(activeEpisodePlan.id) ? activeEpisodePlan.id : null;

  const { error: directiveInsertErr } = await auth.db.from('forge_odin_directives').insert({
    series_id: seriesId,
    episode_plan_id: validPlanIdForDb,
    directive_mode: directiveMode,
    engine_source: response.engineSource,
    summary_headline: response.summaryHeadline.slice(0, 300),
    directive_payload: {
      continuityScore: response.continuityScore ?? null,
      issueCount: response.issues?.length ?? 0,
      recommendationCount: response.recommendations?.length ?? 0,
      generatedShotCount: response.generatedShots?.length ?? 0,
      totalEstimatedCostUsd: response.totalEstimatedCostUsd ?? null,
      platformSplit: response.platformSplit ?? {},
    },
  });

  if (directiveInsertErr) {
    if (isMissingSchemaError(directiveInsertErr)) {
      response.migration0006Required = true;
    } else {
      console.warn(
        '[api/forge/odin] directive log insert warning:',
        directiveInsertErr.message
      );
    }
  }

  return NextResponse.json(response);
}
