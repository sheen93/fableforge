/**
 * Pure, zero-dependency, client+server safe Phase 19 module:
 * Odin Cortex v3 — Cross-Engine Native Multi-Reference Payload Compiler
 * (Gemini Omni Start+End Trajectory Lock Today + Kling @Element/Motion Control
 * + Seedance Indexed Ref Pool + ComfyUI/Higgsfield Rig JSON).
 * ZERO node:* or server-only imports.
 */
import type { OdinKnowledgeRune } from '@/lib/forge/odin-directory-guardrails';
import {
  TEMPO_PACING_MAP,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';
import { sha256Hex } from '@/lib/provenance/fingerprint';
import type {
  ForgeShotCard,
  ForgeTempoPacing,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';

export interface OdinShotDnaEntry {
  id?: string;
  slug: string;
  title: string;
  sourceKind: 'video_ingest' | 'doc_ingest' | 'chat_cartridge' | 'curated_seed';
  sourceLabel?: string | null;
  sourceUrl?: string | null;
  mediumTag: string;
  aspectRatio: string;
  shotType: string;
  cameraMotion: string;
  tempoPacing: ForgeTempoPacing;
  dnaSummary: string;
  cameraBlockingRule: string;
  lightingGradeRule?: string | null;
  audioLayeringRule?: string | null;
  antiFailureGuardrails: string[];
  enginePayloadTemplates: Record<string, unknown>;
  motionBlueprintSlug?: string | null;
  winCount: number;
  sampleCount: number;
  status: 'active' | 'quarantined' | 'archived';
  sha256Hash: string;
  score?: number;
}

export interface OdinCortexRecallResponse {
  ok: boolean;
  motionBlueprints: OdinMotionBlueprint[];
  matchedShotDna: OdinShotDnaEntry[];
  schema0017Applied: boolean;
  error?: string;
}

export interface OdinCortexBoundElement {
  elementTag: string;
  characterId: string;
  name: string;
  frontalImageUrl: string | null;
  referenceImageUrls: string[];
  voiceId: string | null;
}

export interface OdinCortexIndexedRef {
  tag: string;
  type: 'image' | 'video' | 'audio';
  url: string;
  role: string;
}

export interface OdinCortexMultiPromptBeat {
  index: number;
  durationSeconds: number;
  prompt: string;
}

export interface OdinCortexNativeExecutionPlan {
  engineSlug: string;
  adapterLabel: string;
  supportStatus: 'active_today' | 'multi_ref_ready' | 'rig_json';
  compiledPrompt: string;
  durationSeconds: number;
  hasStartAndEndFrames: boolean;
  wordCount: number;
  wordBudgetMax: number;
  motionBlueprintSlug: string | null;
  motionBlueprintTitle: string | null;
  tempoPacing: ForgeTempoPacing;
  appliedShotDnaSlugs: string[];
  appliedRuneIds: string[];
  boundElements: OdinCortexBoundElement[];
  indexedReferences: OdinCortexIndexedRef[];
  motionReferenceVideoUrl: string | null;
  seedanceLipSyncBufferNote: string | null;
  exemplarPromptTemplate: string | null;
  exemplarSourceTitle: string | null;
  draftModeSupported: boolean;
  promoteFromDraftId: string | null;
  multiPrompt: OdinCortexMultiPromptBeat[];
  compilerSignature: string;
  nativePayload: Record<string, unknown>;
}

function clampWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ');
}

function countWords(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

function normalizeEngineKey(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (clean.includes('gemini') || clean.includes('veo') || clean.includes('flow')) {
    return 'veo';
  }
  if (clean.includes('kling')) return 'kling';
  if (clean.includes('seedance')) return 'seedance';
  if (clean.includes('higgsfield')) return 'higgsfield';
  if (clean.includes('comfy')) return 'comfyui';
  if (clean.includes('runway')) return 'runway';
  if (clean.includes('luma')) return 'luma';
  return clean || 'veo';
}

function buildBoundElements(
  characters: ReadonlyArray<ForgeWorldAsset>
): OdinCortexBoundElement[] {
  return characters.slice(0, 7).map((char, idx) => {
    const sheet = char.reference_sheet_json;
    const frontal =
      sheet?.frontImageUrl?.trim() || char.reference_image_url?.trim() || null;
    const refs: string[] = [];
    for (const candidate of [
      frontal,
      sheet?.threeQuarterImageUrl?.trim() ?? null,
      sheet?.expressionSheetUrl?.trim() ?? null,
    ]) {
      if (candidate && /^https:\/\//i.test(candidate) && !refs.includes(candidate)) {
        refs.push(candidate);
      }
    }
    return {
      elementTag: `@Element${idx + 1}`,
      characterId: char.id,
      name: char.name,
      frontalImageUrl: frontal && /^https:\/\//i.test(frontal) ? frontal : null,
      referenceImageUrls: refs,
      voiceId: sheet?.elementVoiceId?.trim() || null,
    };
  });
}

function buildIndexedReferences(input: {
  shot: Pick<
    ForgeShotCard,
    'first_frame_url' | 'last_frame_url' | 'override_dialogue_audio_url'
  >;
  elements: ReadonlyArray<OdinCortexBoundElement>;
  taggedCharacters: ReadonlyArray<ForgeWorldAsset>;
  motionBlueprint: OdinMotionBlueprint | null;
}): OdinCortexIndexedRef[] {
  const refs: OdinCortexIndexedRef[] = [];
  let imgIdx = 1;
  let vidIdx = 1;
  let audioIdx = 1;

  const pushImg = (url: string | null | undefined, role: string) => {
    if (!url || !/^https:\/\//i.test(url)) return;
    if (refs.some((r) => r.url === url)) return;
    refs.push({ tag: `@Image${imgIdx}`, type: 'image', url, role });
    imgIdx += 1;
  };

  const pushVid = (url: string | null | undefined, role: string) => {
    if (!url || !/^https:\/\//i.test(url)) return;
    if (refs.some((r) => r.url === url)) return;
    refs.push({ tag: `@Video${vidIdx}`, type: 'video', url, role });
    vidIdx += 1;
  };

  const pushAudio = (url: string | null | undefined, role: string) => {
    if (!url || !/^https:\/\//i.test(url)) return;
    if (refs.some((r) => r.url === url)) return;
    refs.push({ tag: `@Audio${audioIdx}`, type: 'audio', url, role });
    audioIdx += 1;
  };

  pushImg(input.shot.first_frame_url, 'start_keyframe');
  pushImg(input.shot.last_frame_url, 'end_keyframe');
  for (const el of input.elements) {
    pushImg(el.frontalImageUrl, `character:${el.name}:front`);
    for (const extra of el.referenceImageUrls.slice(1)) {
      pushImg(extra, `character:${el.name}:angle`);
    }
  }
  pushVid(input.motionBlueprint?.previewClipUrl, 'motion_reference');
  for (const char of input.taggedCharacters) {
    pushVid(char.reference_sheet_json?.referenceClipUrl, `character:${char.name}:motion`);
  }
  pushAudio(input.shot.override_dialogue_audio_url, 'dialogue_stem');
  return refs;
}

function resolveExemplarPromptFromShotDna(
  matchedDna: ReadonlyArray<OdinShotDnaEntry>,
  engineSlug: string,
  rawTargetEngine: string
): { exemplarPromptTemplate: string | null; exemplarSourceTitle: string | null } {
  const rawLower = rawTargetEngine.trim().toLowerCase();
  const isGoogleFamily =
    engineSlug === 'veo' ||
    rawLower === 'gemini' ||
    rawLower === 'gemini_veo' ||
    rawLower.includes('veo') ||
    rawLower.includes('gemini');
  const candidateKeys = Array.from(
    new Set(
      isGoogleFamily
        ? [rawLower, 'veo', 'gemini', 'gemini_veo', 'kling'].filter(Boolean)
        : [engineSlug, rawLower, 'veo', 'gemini', 'kling'].filter(Boolean)
    )
  );

  for (const dna of matchedDna) {
    const templates = dna.enginePayloadTemplates;
    if (!templates || typeof templates !== 'object') continue;
    for (const key of candidateKeys) {
      const value = templates[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        return {
          exemplarPromptTemplate: value.trim(),
          exemplarSourceTitle: dna.title,
        };
      }
    }
  }
  return { exemplarPromptTemplate: null, exemplarSourceTitle: null };
}

export function compileOdinCortexNativeExecutionPlan(input: {
  shot: ForgeShotCard;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  motionBlueprint?: OdinMotionBlueprint | null;
  matchedShotDna?: ReadonlyArray<OdinShotDnaEntry>;
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
  targetEngine: string;
  promoteFromDraftId?: string | null;
}): OdinCortexNativeExecutionPlan {
  const engineSlug = normalizeEngineKey(input.targetEngine);
  const assetById = new Map<string, ForgeWorldAsset>(
    input.worldAssets.map((a) => [a.id, a])
  );
  const taggedChars = input.shot.character_asset_ids
    .map((id) => assetById.get(id))
    .filter((a): a is ForgeWorldAsset => Boolean(a && a.asset_type === 'character'));

  const blueprint = input.motionBlueprint ?? null;
  const matchedDna = (input.matchedShotDna ?? []).filter((d) => d.status === 'active').slice(0, 2);
  const activeRunes = (input.activeRunes ?? [])
    .filter((r) => r.status === 'active' && r.golden_eval_passed)
    .slice(0, 3);

  const tempoPacing: ForgeTempoPacing =
    input.shot.tempo_pacing ?? blueprint?.recommendedTempo ?? 'balanced';
  const tempoMeta = TEMPO_PACING_MAP[tempoPacing] ?? TEMPO_PACING_MAP.balanced;

  const hasFirstFrame = Boolean(input.shot.first_frame_url?.trim());
  const hasLastFrame = Boolean(input.shot.last_frame_url?.trim());
  const hasStartAndEndFrames = hasFirstFrame && hasLastFrame;
  const isCompactI2v =
    hasFirstFrame || input.shot.prompt_density_mode === 'compact_i2v';
  const wordBudgetMax = isCompactI2v ? 90 : 185;

  const rawDuration =
    typeof input.shot.duration_seconds === 'number' &&
    Number.isFinite(input.shot.duration_seconds)
      ? input.shot.duration_seconds
      : blueprint?.defaultDurationSeconds ?? 5;

  const durationSeconds =
    engineSlug === 'veo'
      ? Math.min(hasStartAndEndFrames ? 10 : 15, Math.max(3, Math.round(rawDuration)))
      : Math.min(15, Math.max(3, Math.round(rawDuration)));

  const boundElements = buildBoundElements(taggedChars);
  const indexedReferences = buildIndexedReferences({
    shot: input.shot,
    elements: boundElements,
    taggedCharacters: taggedChars,
    motionBlueprint: blueprint,
  });

  const mouthLockClause =
    input.shot.dialogue_delivery_mode === 'telepathy_closed_mouth'
      ? 'Keep mouth firmly closed with sealed lips during silent inner telepathy.'
      : input.shot.dialogue_delivery_mode === 'offscreen_vo'
        ? 'Off-screen narration; keep faces natural without forced lip-sync.'
        : '';

  const dnaCue = matchedDna[0]?.cameraBlockingRule?.trim() || '';
  const dnaShort = dnaCue ? clampWords(dnaCue, 14) : '';
  const baseVisual = input.shot.visual_prompt.trim();

  const promptParts = isCompactI2v
    ? [
        baseVisual ? clampWords(baseVisual, 28) : '',
        blueprint ? clampWords(blueprint.trajectoryDirective, 22) : '',
        blueprint ? clampWords(blueprint.secondaryPhysicsRule, 20) : '',
        clampWords(tempoMeta.promptModifier, 8),
        mouthLockClause ? clampWords(mouthLockClause, 9) : '',
        dnaShort ? clampWords(dnaShort, 10) : '',
      ].filter(Boolean)
    : [
        baseVisual,
        blueprint ? `Trajectory: ${blueprint.trajectoryDirective}` : '',
        blueprint ? `Live tail motion: ${blueprint.secondaryPhysicsRule}` : '',
        `Tempo: ${tempoMeta.promptModifier}`,
        dnaShort ? `Blocking DNA: ${dnaShort}` : '',
        mouthLockClause,
      ].filter(Boolean);

  let compiledPrompt = promptParts.join(' ').replace(/\s+/g, ' ').trim();

  // Inject @Element tags for Kling multi-ref packs or full-word @Image/@Video/@Audio refs for Seedance
  if (engineSlug === 'kling' && boundElements.length > 0) {
    const tagPrefix = boundElements
      .map((el) => `${el.elementTag} (${el.name})`)
      .join(', ');
    if (!compiledPrompt.includes('@Element1')) {
      compiledPrompt = `Bound cast: ${tagPrefix}. ${compiledPrompt}`;
    }
  } else if (engineSlug === 'seedance' && indexedReferences.length > 0) {
    const refPrefix = indexedReferences
      .slice(0, 4)
      .map((r) => r.tag)
      .join(', ');
    if (!compiledPrompt.includes('@Image1') && !compiledPrompt.includes('@Video1') && !compiledPrompt.includes('@Audio1')) {
      compiledPrompt = `Refs: ${refPrefix}. ${compiledPrompt}`;
    }
  }

  // Enforce strict word ceiling for compact I2V (<= 90 words) and T2V (<= 185 words)
  compiledPrompt = clampWords(compiledPrompt, wordBudgetMax);

  const seedanceLipSyncBufferNote =
    engineSlug === 'seedance' &&
    (input.shot.dialogue_delivery_mode ?? 'lip_sync') === 'lip_sync' &&
    durationSeconds < 6
      ? '+1.5s recommended tail buffer for Seedance lip-sync'
      : null;

  const { exemplarPromptTemplate, exemplarSourceTitle } =
    resolveExemplarPromptFromShotDna(matchedDna, engineSlug, input.targetEngine);

  const motionReferenceVideoUrl =
    blueprint?.previewClipUrl && /^https:\/\//i.test(blueprint.previewClipUrl)
      ? blueprint.previewClipUrl
      : null;

  const multiPrompt: OdinCortexMultiPromptBeat[] = [];
  if (engineSlug === 'kling' && durationSeconds >= 8) {
    const firstHalf = Math.floor(durationSeconds / 2);
    const secondHalf = durationSeconds - firstHalf;
    multiPrompt.push(
      {
        index: 1,
        durationSeconds: firstHalf,
        prompt: clampWords(
          `${blueprint?.startPoseDirective ?? baseVisual} ${tempoMeta.promptModifier}`.trim(),
          60
        ),
      },
      {
        index: 2,
        durationSeconds: secondHalf,
        prompt: clampWords(
          `${blueprint?.endPoseDirective ?? baseVisual} ${blueprint?.secondaryPhysicsRule ?? ''}`.trim(),
          60
        ),
      }
    );
  }

  const appliedShotDnaSlugs = matchedDna.map((d) => d.slug);
  const appliedRuneIds = activeRunes.map((r) => r.id);
  const draftModeSupported = engineSlug === 'seedance';
  const promoteFromDraftId =
    draftModeSupported && input.promoteFromDraftId?.trim()
      ? input.promoteFromDraftId.trim().slice(0, 120)
      : null;

  let adapterLabel = 'Gemini Omni Start+End Trajectory Lock';
  let supportStatus: OdinCortexNativeExecutionPlan['supportStatus'] = 'active_today';
  let nativePayload: Record<string, unknown> = {};

  if (engineSlug === 'veo') {
    adapterLabel = 'Gemini Omni Start+End Trajectory Lock';
    supportStatus = 'active_today';
    nativePayload = {
      model: 'gemini-omni-1.2-flash',
      duration: `${durationSeconds}s`,
      aspect_ratio: input.shot.aspect_ratio === '9:16' ? '9:16' : '16:9',
      has_start_frame: hasFirstFrame,
      has_end_frame: hasLastFrame,
      first_frame_url: input.shot.first_frame_url ?? null,
      last_frame_url: input.shot.last_frame_url ?? null,
      prompt: compiledPrompt,
      tempo_pacing: tempoPacing,
      motion_blueprint: blueprint?.slug ?? null,
    };
  } else if (engineSlug === 'kling') {
    adapterLabel = 'Kling @Element + Motion Control Packet';
    supportStatus = 'multi_ref_ready';
    nativePayload = {
      prompt: compiledPrompt,
      duration: String(durationSeconds),
      aspect_ratio: input.shot.aspect_ratio,
      elements: boundElements.map((el) => ({
        tag: el.elementTag,
        name: el.name,
        frontal_image_url: el.frontalImageUrl,
        reference_image_urls: el.referenceImageUrls,
        voice_id: el.voiceId,
      })),
      ...(motionReferenceVideoUrl
        ? { motion_reference_video_url: motionReferenceVideoUrl }
        : {}),
      ...(multiPrompt.length > 0 ? { multi_prompt: multiPrompt } : {}),
      ...(input.shot.first_frame_url ? { image_url: input.shot.first_frame_url } : {}),
      ...(input.shot.last_frame_url ? { tail_image_url: input.shot.last_frame_url } : {}),
    };
  } else if (engineSlug === 'seedance') {
    adapterLabel = 'Seedance Indexed Reference Pool + Draft Promotion';
    supportStatus = 'multi_ref_ready';
    nativePayload = {
      prompt: compiledPrompt,
      duration: String(durationSeconds),
      aspect_ratio: input.shot.aspect_ratio === '2.35:1' ? '21:9' : input.shot.aspect_ratio,
      indexed_references: indexedReferences,
      draft_mode_supported: true,
      ...(promoteFromDraftId ? { draft_id: promoteFromDraftId } : {}),
      ...(input.shot.first_frame_url ? { image_url: input.shot.first_frame_url } : {}),
    };
  } else {
    adapterLabel =
      engineSlug === 'comfyui'
        ? 'ComfyUI Wan / Motion LoRA Rig JSON'
        : 'Higgsfield / Studio Camera Rig JSON';
    supportStatus = 'rig_json';
    nativePayload = {
      engine: engineSlug,
      camera_rig: input.shot.camera_motion,
      shot_type: input.shot.shot_type,
      tempo_pacing: tempoPacing,
      motion_blueprint: blueprint?.slug ?? null,
      motion_lora_hint: blueprint?.category ?? 'cinema_dop',
      start_end_keyframes: {
        start: input.shot.first_frame_url ?? null,
        end: input.shot.last_frame_url ?? null,
      },
      prompt: compiledPrompt,
      elements: boundElements,
    };
  }

  const compilerSignature = sha256Hex(
    JSON.stringify({
      engineSlug,
      durationSeconds,
      compiledPrompt,
      blueprintSlug: blueprint?.slug ?? null,
      tempoPacing,
      appliedShotDnaSlugs,
      appliedRuneIds,
      elementCount: boundElements.length,
      hasStartAndEndFrames,
    })
  ).slice(0, 16);

  return {
    engineSlug,
    adapterLabel,
    supportStatus,
    compiledPrompt,
    durationSeconds,
    hasStartAndEndFrames,
    wordCount: countWords(compiledPrompt),
    wordBudgetMax,
    motionBlueprintSlug: blueprint?.slug ?? null,
    motionBlueprintTitle: blueprint?.title ?? null,
    tempoPacing,
    appliedShotDnaSlugs,
    appliedRuneIds,
    boundElements,
    indexedReferences,
    motionReferenceVideoUrl,
    seedanceLipSyncBufferNote,
    exemplarPromptTemplate,
    exemplarSourceTitle,
    draftModeSupported,
    promoteFromDraftId,
    multiPrompt,
    compilerSignature,
    nativePayload,
  };
}
