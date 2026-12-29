/**
 * Pure, zero-dependency, client+server safe Phase 19 module:
 * Odin Cortex v3 — Cross-Engine Native Multi-Reference Payload Compiler
 * (Gemini Omni Start+End Trajectory Lock Today + Kling @Element/Motion Control
 * + Seedance Indexed Ref Pool + ComfyUI/Higgsfield Rig JSON).
 * ZERO node:* or server-only imports.
 */
import {
  applyActiveOdinRunesToShot,
  detectShotMediumTag,
  scrubSuppressedPositiveTokensRespectingQuotes,
  type OdinKnowledgeRune,
  type OdinMediumTag,
} from '@/lib/forge/odin-directory-guardrails';
import {
  TEMPO_PACING_MAP,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';
import { parseOpticalPackageFromWorldAndShot } from '@/lib/forge/odin-platform-registry';
import { sha256Hex } from '@/lib/provenance/fingerprint';
import type {
  ForgeShotCard,
  ForgeTempoPacing,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  CortexNativeExtras,
  HiggsfieldOpticalPackage,
  HiggsfieldPersistentCastRef,
  LumaKeyframeSplinePoint,
  OdinResolutionTier,
  RunwayAlephSurgicalDirective,
  RunwayMultiShotSequenceSlot,
} from '@/lib/types/phase6-odin-bridge.types';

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
  nativeExtras?: CortexNativeExtras;
  resolutionTier?: OdinResolutionTier;
  isDraftScout?: boolean;
  opticalPackage?: HiggsfieldOpticalPackage;
  keyframeSplines?: LumaKeyframeSplinePoint[];
  multiShotSequenceSlot?: RunwayMultiShotSequenceSlot | null;
  alephSurgicalDirective?: RunwayAlephSurgicalDirective;
}

const NEGATED_EXCLUSION_SPAN_RE =
  /\b(?:avoid|negative(?:\s+prompt)?|exclude|excluding|without|zero|no|not|never)\b(?!-)[^.;\n]*/gi;
const DEPRECATED_CONTROL_TAG_RE =
  /<\/?(?:FIRST_FRAME|LAST_FRAME|IMAGE_REF_\d+)>/gi;
const SHORTHAND_IMG_RE = /(^|[^A-Za-z0-9_])@Img(\d+)\b/gi;
const SHORTHAND_VID_RE = /(^|[^A-Za-z0-9_])@Vid(\d+)\b/gi;
const SHORTHAND_AUD_RE = /(^|[^A-Za-z0-9_])@Aud(\d+)\b/gi;
const LOCOMOTION_VERB_RE =
  /\b(?:sprinting|leaping|jumping|running|walking|turning|slashing|reaching|striding|spinning)\b/gi;
const EXPIRED_DRAFT_DAY_RE = /\bday[-_\s]*(?:1[5-9]|[2-9]\d|\d{3,})\b/i;
const ABBREV_END_RE = /\b(?:Dr|Mr|Mrs|Ms|St|Jr|Sr|vs|etc)\.$/i;
const POSSESSIVE_END_RE = /['’]s$/i;
const DANGLING_TAIL_WORDS = new Set<string>([
  'a',
  'an',
  'the',
  'and',
  'or',
  'of',
  'on',
  'in',
  'to',
  'for',
  'with',
  'from',
  'into',
  'at',
  'by',
  'while',
  'under',
  'without',
  'keep',
  'her',
  'his',
]);
const RUNWAY_ALEPH_RE =
  /\b(?:aleph|v2v|surgical(?:\s+edit)?|in[- ]place\s+refine|re[- ]angle|relight|object\s+replace)\b/i;
const AUDIO_CAPABLE_ENGINES = new Set<string>([
  'veo',
  'seedance',
  'kling',
  'higgsfield',
]);

function stripExclusionSpans(text: string): string {
  if (!text) return '';
  return text.replace(NEGATED_EXCLUSION_SPAN_RE, ' ').replace(/\s+/g, ' ').trim();
}

function sanitizeInputProse(text: string): string {
  if (!text) return '';
  let out = text;
  if (out.includes('<')) {
    out = out.replace(DEPRECATED_CONTROL_TAG_RE, ' ');
  }
  if (out.includes('@')) {
    out = out
      .replace(SHORTHAND_IMG_RE, '$1@Image$2')
      .replace(SHORTHAND_VID_RE, '$1@Video$2')
      .replace(SHORTHAND_AUD_RE, '$1@Audio$2');
  }
  return out.replace(/\s+/g, ' ').trim();
}

function stripLocomotionVerbsRespectingQuotes(rawText: string): string {
  if (!rawText) return '';
  let quotePrefix = '__FF_LQ_';
  while (rawText.includes(quotePrefix)) {
    quotePrefix += '_';
  }
  const masked: string[] = [];
  const working = rawText.replace(/"[^"]*"|“[^”]*”/g, (match) => {
    const token = `${quotePrefix}${masked.length}__`;
    masked.push(match);
    return token;
  });
  const scrubbed = working
    .replace(LOCOMOTION_VERB_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .trim();
  if (masked.length === 0) return scrubbed;
  return scrubbed.replace(
    new RegExp(`${quotePrefix}(\\d+)__`, 'g'),
    (_full, idxRaw: string) => masked[Number(idxRaw)] ?? ''
  );
}

function countWords(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

function stripDanglingTailTokens(raw: string): string {
  let out = raw.trim().replace(/[,;:—–-]+$/, '').trim();
  let changed = true;
  while (changed && out.length > 0) {
    changed = false;
    const parts = out.split(/\s+/);
    const last = parts[parts.length - 1] ?? '';
    const lastNorm = last.toLowerCase().replace(/^["“'(\[]+|["”').,;:\]]+$/g, '');
    if (
      DANGLING_TAIL_WORDS.has(lastNorm) ||
      POSSESSIVE_END_RE.test(last)
    ) {
      parts.pop();
      out = parts.join(' ').replace(/[,;:—–-]+$/, '').trim();
      changed = true;
    }
  }
  return out;
}

function clampClauseSafe(text: string, maxWords: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || maxWords <= 0) return '';
  const words = clean.split(' ');
  if (words.length <= maxWords) return clean;

  // Locate character end index of word #maxWords without slicing mid-token (protects @Image/@Element tags).
  let pos = 0;
  let endChar = 0;
  for (let i = 0; i < maxWords; i += 1) {
    const w = words[i];
    const start = clean.indexOf(w, pos);
    if (start === -1) break;
    endChar = start + w.length;
    pos = endChar;
  }

  let candidate = clean.slice(0, endChar).trim();

  // Never sever a balanced quoted span: step back before an unclosed opening quote if present.
  let straightQuotes = 0;
  let lastOpenStraight = -1;
  let curlyDepth = 0;
  let lastOpenCurly = -1;
  for (let i = 0; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (ch === '"') {
      straightQuotes += 1;
      if (straightQuotes % 2 === 1) lastOpenStraight = i;
    } else if (ch === '“') {
      curlyDepth += 1;
      lastOpenCurly = i;
    } else if (ch === '”' && curlyDepth > 0) {
      curlyDepth -= 1;
    }
  }
  if (straightQuotes % 2 === 1 && lastOpenStraight > 0) {
    candidate = candidate.slice(0, lastOpenStraight).trim();
  } else if (curlyDepth > 0 && lastOpenCurly > 0) {
    candidate = candidate.slice(0, lastOpenCurly).trim();
  }

  // Prefer sentence boundaries (., ;) at >= 35%, then clause boundaries (,, —, :) at >= 45%.
  let inQuotes = false;
  let bestSentenceCut = -1;
  let bestClauseCut = -1;
  for (let i = 0; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (ch === '"' || ch === '“' || ch === '”') {
      inQuotes = !inQuotes;
      continue;
    }
    if (inQuotes) continue;
    const isEndOrSpace = i === candidate.length - 1 || /\s/.test(candidate[i + 1]);
    if (!isEndOrSpace) continue;
    if (ch === '.' || ch === ';') {
      const before = candidate.slice(0, i + 1);
      if (ch === '.' && ABBREV_END_RE.test(before)) continue;
      if (i >= Math.floor(candidate.length * 0.35)) {
        bestSentenceCut = i + 1;
      }
    } else if (ch === ',' || ch === '—' || ch === ':') {
      if (i >= Math.floor(candidate.length * 0.45)) {
        bestClauseCut = ch === ':' || ch === ',' || ch === '—' ? i : i + 1;
      }
    }
  }

  if (bestSentenceCut > 0) {
    candidate = candidate.slice(0, bestSentenceCut).trim();
    if (candidate.endsWith(';')) candidate = candidate.slice(0, -1).trim();
  } else if (bestClauseCut > 0) {
    candidate = stripDanglingTailTokens(candidate.slice(0, bestClauseCut));
  } else {
    candidate = stripDanglingTailTokens(candidate);
  }

  // Final guard if unbalanced straight quote remains (e.g., quote started at index 0).
  const finalQuotes = (candidate.match(/"/g) ?? []).length;
  if (finalQuotes % 2 === 1) {
    candidate = `${candidate}"`;
  }
  return candidate.trim();
}

function clampCharsSentenceSafe(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  let cut = -1;
  for (let i = slice.length - 1; i >= Math.floor(maxChars * 0.45); i -= 1) {
    const ch = slice[i];
    if (
      (ch === '.' || ch === ';' || ch === '!' || ch === '?') &&
      (i === slice.length - 1 || /\s/.test(slice[i + 1]))
    ) {
      if (ch === '.' && ABBREV_END_RE.test(slice.slice(0, i + 1))) continue;
      cut = i + 1;
      break;
    }
  }
  if (cut === -1) {
    cut = slice.lastIndexOf(' ');
  }
  const trimmed = stripDanglingTailTokens(cut > 0 ? slice.slice(0, cut) : slice);
  const quoteCount = (trimmed.match(/"/g) ?? []).length;
  return quoteCount % 2 === 1 ? `${trimmed}"` : trimmed;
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
  characters: ReadonlyArray<ForgeWorldAsset>,
  maxElements: number
): OdinCortexBoundElement[] {
  return characters.slice(0, maxElements).map((char, idx) => {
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

interface CandidateRef {
  type: 'image' | 'video' | 'audio';
  url: string;
  role: string;
  priority: number;
}

function buildIndexedReferencesForEngine(input: {
  engineSlug: string;
  isPureVeo: boolean;
  isSeedanceFlash: boolean;
  isKlingMultiPrompt: boolean;
  shot: Pick<
    ForgeShotCard,
    'first_frame_url' | 'last_frame_url' | 'override_dialogue_audio_url' | 'dialogue_line'
  >;
  elements: ReadonlyArray<OdinCortexBoundElement>;
  taggedCharacters: ReadonlyArray<ForgeWorldAsset>;
  locationAsset: ForgeWorldAsset | null;
  propAndLookAssets: ReadonlyArray<ForgeWorldAsset>;
  motionBlueprint: OdinMotionBlueprint | null;
}): {
  indexedReferences: OdinCortexIndexedRef[];
  prunedReferenceWarnings: string[];
} {
  const candidates: CandidateRef[] = [];
  const seenUrls = new Set<string>();
  const warnings: string[] = [];

  const pushCandidate = (
    type: 'image' | 'video' | 'audio',
    url: string | null | undefined,
    role: string,
    priority: number
  ) => {
    if (!url || !/^https:\/\//i.test(url)) return;
    if (seenUrls.has(url)) return;
    seenUrls.add(url);
    candidates.push({ type, url, role, priority });
  };

  // Priority 1: start/end keyframes & driving motion video
  pushCandidate('image', input.shot.first_frame_url, 'start_keyframe', 10);
  if (input.isKlingMultiPrompt && input.shot.last_frame_url) {
    warnings.push(
      'Omitted end_keyframe on Kling because multi_prompt mode does not accept tail_image_url.'
    );
  } else {
    pushCandidate('image', input.shot.last_frame_url, 'end_keyframe', 11);
  }
  pushCandidate('video', input.motionBlueprint?.previewClipUrl, 'motion_reference', 12);
  for (const char of input.taggedCharacters) {
    pushCandidate(
      'video',
      char.reference_sheet_json?.referenceClipUrl,
      `character:${char.name}:motion`,
      13
    );
  }

  // Priority 2: active on-screen characters (front first, then extra angles)
  for (const el of input.elements) {
    pushCandidate('image', el.frontalImageUrl, `character:${el.name}:front`, 20);
  }
  for (const el of input.elements) {
    for (const extra of el.referenceImageUrls.slice(1)) {
      pushCandidate('image', extra, `character:${el.name}:angle`, 25);
    }
  }

  // Priority 3: location plate
  if (input.locationAsset) {
    pushCandidate(
      'image',
      input.locationAsset.reference_image_url,
      `location:${input.locationAsset.name}`,
      30
    );
  }

  // Priority 4: hero prop / look ref
  for (const asset of input.propAndLookAssets) {
    pushCandidate(
      'image',
      asset.reference_image_url,
      asset.asset_type === 'lens_lut'
        ? `look_ref:${asset.name}`
        : `prop:${asset.name}`,
      40
    );
  }

  // Priority 5: audio stem (dialogue_stem vs foley_sfx_stem)
  const audioRole =
    input.shot.dialogue_line.trim().length > 0
      ? 'dialogue_stem'
      : 'foley_sfx_stem';
  pushCandidate('audio', input.shot.override_dialogue_audio_url, audioRole, 50);

  // Enforce strict per-engine multimodal reference caps keeping highest-priority refs.
  const ordered = candidates.sort((a, b) => a.priority - b.priority);
  const kept: CandidateRef[] = [];

  if (input.engineSlug === 'veo') {
    const cap = input.isPureVeo ? 3 : 6;
    const engineLabel = input.isPureVeo ? 'Veo 3.1' : 'Gemini Omni 1.2';
    for (const item of ordered) {
      if (kept.length < cap) {
        kept.push(item);
      } else {
        warnings.push(
          `Pruned ${item.role} (${item.type}) to satisfy ${engineLabel} ${cap}-ref cap.`
        );
      }
    }
  } else if (input.engineSlug === 'kling') {
    let imgCount = 0;
    for (const item of ordered) {
      if (kept.length >= 15) {
        warnings.push(
          `Pruned ${item.role} (${item.type}) to satisfy Kling 15-total-ref cap.`
        );
        continue;
      }
      if (item.type === 'image' && imgCount >= 7) {
        warnings.push(
          `Pruned ${item.role} (image) to satisfy Kling 7-image-ref cap.`
        );
        continue;
      }
      kept.push(item);
      if (item.type === 'image') imgCount += 1;
    }
  } else if (input.engineSlug === 'seedance') {
    const maxImg = input.isSeedanceFlash ? 10 : 30;
    const maxVid = input.isSeedanceFlash ? 5 : 10;
    const maxAud = input.isSeedanceFlash ? 5 : 10;
    const variantLabel = input.isSeedanceFlash
      ? 'Seedance Flash'
      : 'Seedance Standard/Pro';
    let imgCount = 0;
    let vidCount = 0;
    let audCount = 0;
    for (const item of ordered) {
      if (item.type === 'image') {
        if (imgCount < maxImg) {
          kept.push(item);
          imgCount += 1;
        } else {
          warnings.push(
            `Pruned ${item.role} (image) to satisfy ${variantLabel} ${maxImg}-image cap.`
          );
        }
      } else if (item.type === 'video') {
        if (vidCount < maxVid) {
          kept.push(item);
          vidCount += 1;
        } else {
          warnings.push(
            `Pruned ${item.role} (video) to satisfy ${variantLabel} ${maxVid}-video cap.`
          );
        }
      } else {
        if (audCount < maxAud) {
          kept.push(item);
          audCount += 1;
        } else {
          warnings.push(
            `Pruned ${item.role} (audio) to satisfy ${variantLabel} ${maxAud}-audio cap.`
          );
        }
      }
    }
  } else {
    kept.push(...ordered);
  }

  // Re-index @Image1..N, @Video1..N, @Audio1..N sequentially after pruning.
  let imgIdx = 1;
  let vidIdx = 1;
  let audioIdx = 1;
  const indexedReferences: OdinCortexIndexedRef[] = kept.map((item) => {
    if (item.type === 'image') {
      const tag = `@Image${imgIdx}`;
      imgIdx += 1;
      return { tag, type: 'image', url: item.url, role: item.role };
    }
    if (item.type === 'video') {
      const tag = `@Video${vidIdx}`;
      vidIdx += 1;
      return { tag, type: 'video', url: item.url, role: item.role };
    }
    const tag = `@Audio${audioIdx}`;
    audioIdx += 1;
    return { tag, type: 'audio', url: item.url, role: item.role };
  });

  return { indexedReferences, prunedReferenceWarnings: warnings };
}

function isValidDraftTokenForProvider(
  rawId: string | null | undefined,
  forbiddenProviderKeyword: 'kling' | 'seedance'
): string | null {
  const trimmed = rawId?.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().includes(forbiddenProviderKeyword)) return null;
  if (EXPIRED_DRAFT_DAY_RE.test(trimmed)) return null;
  return trimmed.slice(0, 120);
}

function detectAlephMode(
  text: string
): RunwayAlephSurgicalDirective['mode'] {
  const lower = text.toLowerCase();
  if (/\bre[- ]angle\b/.test(lower)) return 're_angle';
  if (/\brelight\b/.test(lower)) return 'relight';
  if (/\bobject\s+replace|\breplace\b/.test(lower)) return 'object_replace';
  return 'in_place_refine';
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
  resolutionTier?: OdinResolutionTier;
  isDraftScout?: boolean;
  seriesGenres?: ReadonlyArray<string>;
  secondaryMixRigSlug?: string | null;
}): OdinCortexNativeExecutionPlan {
  const engineSlug = normalizeEngineKey(input.targetEngine);
  const rawTargetLower = input.targetEngine.trim().toLowerCase();
  const shotModelLower = (input.shot.target_model ?? '').trim().toLowerCase();
  const seedanceHint = `${rawTargetLower} ${shotModelLower}`;
  const isSeedanceFlash = /\b(?:2\.5[-_\s]*flash|2\.6[-_\s]*flash|flash)\b/i.test(
    seedanceHint
  );
  const isSeedance26 = !isSeedanceFlash && /\b2\.6\b/i.test(seedanceHint);
  const seedanceVariant: 'seedance_2_5' | 'seedance_2_6' | 'seedance_flash' =
    isSeedanceFlash
      ? 'seedance_flash'
      : isSeedance26
        ? 'seedance_2_6'
        : 'seedance_2_5';
  const isPureVeo =
    engineSlug === 'veo' &&
    (rawTargetLower.includes('veo') || shotModelLower.includes('veo')) &&
    !rawTargetLower.includes('omni') &&
    !rawTargetLower.includes('flow') &&
    !shotModelLower.includes('omni') &&
    !shotModelLower.includes('flow');

  const assetById = new Map<string, ForgeWorldAsset>(
    input.worldAssets.map((a) => [a.id, a])
  );
  const rawTaggedChars = input.shot.character_asset_ids
    .map((id) => assetById.get(id))
    .filter((a): a is ForgeWorldAsset => Boolean(a && a.asset_type === 'character'));

  const speakerLower = input.shot.speaker_name.trim().toLowerCase();
  const taggedChars = speakerLower
    ? [...rawTaggedChars].sort((a, b) => {
        const aSpeaks = a.name.trim().toLowerCase() === speakerLower ? 0 : 1;
        const bSpeaks = b.name.trim().toLowerCase() === speakerLower ? 0 : 1;
        return aSpeaks - bSpeaks;
      })
    : rawTaggedChars;

  const locationAsset = input.shot.location_asset_id
    ? assetById.get(input.shot.location_asset_id) ?? null
    : null;
  const lensAsset = input.shot.lens_asset_id
    ? assetById.get(input.shot.lens_asset_id) ?? null
    : null;

  const blueprint = input.motionBlueprint ?? null;
  const matchedDna = (input.matchedShotDna ?? [])
    .filter((d) => d.status === 'active')
    .slice(0, 2);

  const tempoPacing: ForgeTempoPacing =
    input.shot.tempo_pacing ?? blueprint?.recommendedTempo ?? 'balanced';
  const tempoMeta = TEMPO_PACING_MAP[tempoPacing] ?? TEMPO_PACING_MAP.balanced;

  const hasFirstFrame = Boolean(input.shot.first_frame_url?.trim());
  const hasLastFrame = Boolean(input.shot.last_frame_url?.trim());
  const hasStartAndEndFrames = hasFirstFrame && hasLastFrame;
  const densityMode = input.shot.prompt_density_mode ?? 'auto';
  const isCompactI2v =
    densityMode === 'compact_i2v' ||
    (densityMode === 'auto' && hasFirstFrame);
  const wordBudgetMax = isCompactI2v ? 90 : 185;

  const rawDuration =
    typeof input.shot.duration_seconds === 'number' &&
    Number.isFinite(input.shot.duration_seconds) &&
    input.shot.duration_seconds > 0
      ? input.shot.duration_seconds
      : blueprint?.defaultDurationSeconds ?? 5;

  const durationSeconds =
    engineSlug === 'seedance'
      ? Math.min(30, Math.max(3, Math.round(rawDuration)))
      : engineSlug === 'veo'
        ? Math.min(
            hasStartAndEndFrames || isPureVeo ? 10 : 15,
            Math.max(3, Math.round(rawDuration))
          )
        : engineSlug === 'kling'
          ? Math.min(45, Math.max(3, Math.round(rawDuration)))
          : engineSlug === 'runway' || engineSlug === 'luma'
            ? Math.min(10, Math.max(3, Math.round(rawDuration)))
            : Math.min(15, Math.max(3, Math.round(rawDuration)));

  const motionReferenceVideoUrl =
    blueprint?.previewClipUrl && /^https:\/\//i.test(blueprint.previewClipUrl)
      ? blueprint.previewClipUrl
      : null;
  const isKlingMultiPrompt = engineSlug === 'kling' && durationSeconds >= 8;

  // Pre-sanitize deprecated control tokens and shorthand tags before rune ranking & medium detection.
  const sanitizedRawVisual = sanitizeInputProse(input.shot.visual_prompt);
  let mediumTag: Exclude<OdinMediumTag, 'all'> = detectShotMediumTag({
    visualPrompt: stripExclusionSpans(sanitizedRawVisual),
    targetModel: input.targetEngine,
    seriesGenres: input.seriesGenres,
    lensPrompt: lensAsset?.visual_prompt ?? null,
  });

  // Rank the shot's actual top-3 visual Runes (never slice(0, 3)).
  const activeRunesInput = input.activeRunes ?? [];
  const runeRankResult =
    activeRunesInput.length > 0
      ? applyActiveOdinRunesToShot({
          positivePrompt: sanitizedRawVisual,
          negativePrompt: input.shot.negative_prompt ?? '',
          targetEngine: engineSlug,
          mediumTag,
          aspectRatio: input.shot.aspect_ratio,
          isCompactI2v,
          characters: taggedChars,
          characterStateMap: input.shot.character_state_map,
          fallbackWardrobeLabel: input.shot.wardrobe_variant_label,
          shotType: input.shot.shot_type,
          cameraMotion: input.shot.camera_motion,
          motionBlueprintSlug:
            blueprint?.slug ?? input.shot.motion_blueprint_slug ?? null,
          sfxAmbientNote: input.shot.sfx_ambient_note,
          dialogueDeliveryMode: input.shot.dialogue_delivery_mode ?? 'lip_sync',
          characterCount: taggedChars.length,
          visualPrompt: sanitizedRawVisual,
          activeRunes: activeRunesInput,
        })
      : null;

  const appliedRuneIds = runeRankResult
    ? runeRankResult.appliedRunes.map((r) => r.id)
    : [];
  let suppressTokens: string[] = [];
  if (appliedRuneIds.length > 0) {
    const matchedIds = new Set(appliedRuneIds);
    const collected: string[] = [];
    for (const rune of activeRunesInput) {
      if (!matchedIds.has(rune.id)) continue;
      const toks = rune.rule_payload.suppressPositiveTokens;
      if (!Array.isArray(toks)) continue;
      for (const tok of toks) {
        const clean = tok.trim();
        if (clean) collected.push(clean);
      }
    }
    suppressTokens = collected;
  }

  let baseVisual =
    suppressTokens.length > 0
      ? scrubSuppressedPositiveTokensRespectingQuotes(
          sanitizedRawVisual,
          suppressTokens
        ).cleanedText
      : sanitizedRawVisual;
  baseVisual = sanitizeInputProse(baseVisual);

  if (suppressTokens.length > 0) {
    mediumTag = detectShotMediumTag({
      visualPrompt: stripExclusionSpans(baseVisual),
      targetModel: input.targetEngine,
      seriesGenres: input.seriesGenres,
      lensPrompt: lensAsset?.visual_prompt ?? null,
    });
  }

  if (engineSlug === 'kling' && motionReferenceVideoUrl) {
    baseVisual = stripLocomotionVerbsRespectingQuotes(baseVisual);
  }

  const maxKlingElements =
    engineSlug === 'kling' && motionReferenceVideoUrl ? 4 : 7;
  const boundElements = buildBoundElements(taggedChars, maxKlingElements);

  const visualLower = sanitizedRawVisual.toLowerCase();
  const propAssets = input.worldAssets
    .filter((a) => a.asset_type === 'prop' && Boolean(a.reference_image_url))
    .sort((a, b) => {
      const aMatch = visualLower.includes(a.name.trim().toLowerCase()) ? 0 : 1;
      const bMatch = visualLower.includes(b.name.trim().toLowerCase()) ? 0 : 1;
      return aMatch - bMatch;
    });
  const propAndLookAssets: ForgeWorldAsset[] = [...propAssets];
  if (lensAsset?.reference_image_url) {
    propAndLookAssets.push(lensAsset);
  }

  const { indexedReferences, prunedReferenceWarnings } =
    buildIndexedReferencesForEngine({
      engineSlug,
      isPureVeo,
      isSeedanceFlash,
      isKlingMultiPrompt,
      shot: input.shot,
      elements: boundElements,
      taggedCharacters: taggedChars,
      locationAsset,
      propAndLookAssets,
      motionBlueprint: blueprint,
    });

  const isRunwayAleph =
    engineSlug === 'runway' &&
    (/\baleph\b/i.test(rawTargetLower) ||
      /\baleph\b/i.test(shotModelLower) ||
      RUNWAY_ALEPH_RE.test(baseVisual));

  const isDraftScoutResolved =
    input.isDraftScout ??
    (/\bdraft\b|\bscout\b/i.test(seedanceHint) ||
      input.resolutionTier === '480p' ||
      (engineSlug === 'veo' && input.resolutionTier === '360p'));
  const resolvedResolutionTier: OdinResolutionTier =
    input.resolutionTier ??
    (engineSlug === 'seedance'
      ? seedanceVariant === 'seedance_2_5' && isDraftScoutResolved
        ? '480p'
        : isSeedanceFlash
          ? '720p'
          : '1080p'
      : engineSlug === 'veo'
        ? isDraftScoutResolved && !isPureVeo
          ? '360p'
          : '1080p'
        : isDraftScoutResolved
          ? '480p'
          : '1080p');

  const dialogueTrimmed = input.shot.dialogue_line.trim();
  const deliveryMode = input.shot.dialogue_delivery_mode ?? 'lip_sync';

  // Only emit mouthLockClause when dialogue_line is non-empty; never clamp it down to 9 words.
  const mouthLockClause =
    dialogueTrimmed.length > 0
      ? deliveryMode === 'telepathy_closed_mouth'
        ? 'Keep mouth firmly closed with sealed lips during silent inner telepathy.'
        : deliveryMode === 'offscreen_vo'
          ? 'Off-screen narration; keep faces natural without forced lip-sync.'
          : ''
      : '';

  const speakerLabel =
    input.shot.speaker_name.trim() || taggedChars[0]?.name || 'Speaker';
  const spokenDialogueClause =
    dialogueTrimmed.length > 0 &&
    deliveryMode === 'lip_sync' &&
    AUDIO_CAPABLE_ENGINES.has(engineSlug) &&
    !baseVisual.includes(dialogueTrimmed)
      ? `${speakerLabel}: "${dialogueTrimmed}"`
      : '';

  // Prefix tag (@Element for Kling; ALL retained @Image/@Video/@Audio for Seedance).
  let prefixTag = '';
  if (engineSlug === 'kling' && boundElements.length > 0) {
    const tagList = boundElements
      .map((el) => `${el.elementTag} (${el.name})`)
      .join(', ');
    if (!baseVisual.includes('@Element1')) {
      prefixTag = `Bound cast: ${tagList}.`;
    }
  } else if (engineSlug === 'seedance' && indexedReferences.length > 0) {
    const allTags = indexedReferences.map((r) => r.tag);
    const missingTags = allTags.filter((tag) => !baseVisual.includes(tag));
    if (missingTags.length > 0) {
      prefixTag = `Refs: ${allTags.join(', ')}.`;
    }
  }

  const lockedTail = [spokenDialogueClause, mouthLockClause]
    .filter(Boolean)
    .join(' ');
  const reservedWords = countWords(prefixTag) + countWords(lockedTail);
  const bodyBudgetMax = Math.max(8, wordBudgetMax - reservedWords);

  const coreVisualCap = isCompactI2v
    ? Math.min(58, bodyBudgetMax)
    : Math.min(145, bodyBudgetMax);
  const coreVisual = baseVisual ? clampClauseSafe(baseVisual, coreVisualCap) : '';

  const bodyParts: string[] = [];
  if (coreVisual) bodyParts.push(coreVisual);
  let usedBodyWords = countWords(coreVisual);

  const tryAppendClause = (label: string, rawText: string, maxPartWords: number) => {
    const cleanText = sanitizeInputProse(rawText);
    if (!cleanText) return;
    const avail = bodyBudgetMax - usedBodyWords;
    const labelWords = label ? countWords(label) : 0;
    const allowedTextWords = Math.min(maxPartWords, avail - labelWords);
    if (allowedTextWords < 4) return;
    const clamped = clampClauseSafe(cleanText, allowedTextWords);
    if (!clamped) return;
    const segment = label ? `${label} ${clamped}` : clamped;
    bodyParts.push(segment);
    usedBodyWords += countWords(segment);
  };

  if (isCompactI2v) {
    if (blueprint) {
      tryAppendClause('', blueprint.trajectoryDirective, 22);
      tryAppendClause('', blueprint.secondaryPhysicsRule, 20);
    }
    tryAppendClause('', tempoMeta.promptModifier, 10);
    if (matchedDna[0]?.cameraBlockingRule) {
      tryAppendClause('', matchedDna[0].cameraBlockingRule, 14);
    }
  } else {
    if (blueprint) {
      tryAppendClause('Trajectory:', blueprint.trajectoryDirective, 28);
      tryAppendClause('Live tail motion:', blueprint.secondaryPhysicsRule, 26);
    }
    tryAppendClause('Tempo:', tempoMeta.promptModifier, 14);
    if (matchedDna[0]?.cameraBlockingRule) {
      tryAppendClause('Blocking DNA:', matchedDna[0].cameraBlockingRule, 20);
    }
  }

  let bodyText = bodyParts.join(' ').replace(/\s+/g, ' ').trim();
  if (engineSlug === 'kling' && motionReferenceVideoUrl) {
    bodyText = stripLocomotionVerbsRespectingQuotes(bodyText);
  }

  let compiledPrompt = [prefixTag, bodyText, lockedTail]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  compiledPrompt = sanitizeInputProse(compiledPrompt);

  if (countWords(compiledPrompt) > wordBudgetMax) {
    const reducedBodyMax = Math.max(
      0,
      wordBudgetMax - countWords(prefixTag) - countWords(lockedTail)
    );
    const trimmedBody = reducedBodyMax > 0 ? clampClauseSafe(bodyText, reducedBodyMax) : '';
    compiledPrompt = [prefixTag, trimmedBody, lockedTail]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (countWords(compiledPrompt) > wordBudgetMax) {
      compiledPrompt = clampClauseSafe(compiledPrompt, wordBudgetMax);
    }
  }

  // Arithmetic Seedance lip-sync tail buffer check (supports clips up to 30s).
  let seedanceLipSyncBufferNote: string | null = null;
  if (
    engineSlug === 'seedance' &&
    deliveryMode === 'lip_sync' &&
    dialogueTrimmed.length > 0
  ) {
    const spokenWords = countWords(dialogueTrimmed);
    const required = Number((spokenWords / 2.3 + 0.5 + 1.5).toFixed(2));
    seedanceLipSyncBufferNote =
      required > durationSeconds
        ? `Seedance lip-sync needs ${required}s (${spokenWords} words / 2.3 + 0.5s lead + 1.5s tail) vs ${durationSeconds}s clip — extend duration.`
        : `+1.5s tail buffer verified (${required}s required <= ${durationSeconds}s clip for ${spokenWords} words).`;
  }

  const { exemplarPromptTemplate, exemplarSourceTitle } =
    resolveExemplarPromptFromShotDna(matchedDna, engineSlug, input.targetEngine);

  const multiPrompt: OdinCortexMultiPromptBeat[] = [];
  if (isKlingMultiPrompt) {
    const firstHalf = Math.floor(durationSeconds / 2);
    const secondHalf = durationSeconds - firstHalf;
    const rawBeat1 = sanitizeInputProse(
      `${blueprint?.startPoseDirective ?? baseVisual} ${tempoMeta.promptModifier}`.trim()
    );
    const rawBeat2 = sanitizeInputProse(
      `${blueprint?.endPoseDirective ?? baseVisual} ${blueprint?.secondaryPhysicsRule ?? ''}`.trim()
    );
    multiPrompt.push(
      {
        index: 1,
        durationSeconds: firstHalf,
        prompt: clampClauseSafe(
          motionReferenceVideoUrl
            ? stripLocomotionVerbsRespectingQuotes(rawBeat1)
            : rawBeat1,
          60
        ),
      },
      {
        index: 2,
        durationSeconds: secondHalf,
        prompt: clampClauseSafe(
          motionReferenceVideoUrl
            ? stripLocomotionVerbsRespectingQuotes(rawBeat2)
            : rawBeat2,
          60
        ),
      }
    );
  }

  const appliedShotDnaSlugs = matchedDna.map((d) => d.slug);

  // Strict provider-isolated draftModeSupported & promotion tokens.
  let draftModeSupported = false;
  let promoteFromDraftId: string | null = null;
  const nativeExtras: CortexNativeExtras = {};
  if (prunedReferenceWarnings.length > 0) {
    nativeExtras.prunedReferenceWarnings = prunedReferenceWarnings;
  }

  if (engineSlug === 'kling') {
    draftModeSupported = true;
    promoteFromDraftId = isValidDraftTokenForProvider(
      input.promoteFromDraftId,
      'seedance'
    );
    nativeExtras.klingDraftPromotion = {
      model: 'kling_4_5',
      draftTaskId: promoteFromDraftId,
      ttlDays: 14,
    };
  } else if (engineSlug === 'seedance') {
    if (seedanceVariant === 'seedance_2_5') {
      draftModeSupported = true;
      promoteFromDraftId = isValidDraftTokenForProvider(
        input.promoteFromDraftId,
        'kling'
      );
      nativeExtras.seedanceDraftPromotion = {
        variant: 'seedance_2_5',
        draft: true,
        draft_id: promoteFromDraftId,
        ttlDays: 14,
      };
    } else {
      draftModeSupported = false;
      promoteFromDraftId = null;
      nativeExtras.seedanceDraftPromotion = {
        variant: seedanceVariant,
        draft: false,
        draft_id: null,
        ttlDays: 14,
      };
    }
  }

  let adapterLabel = 'Gemini Omni 1.2 Start+End Trajectory Lock';
  let supportStatus: OdinCortexNativeExecutionPlan['supportStatus'] = 'active_today';
  let nativePayload: Record<string, unknown> = {};
  let opticalPackage: HiggsfieldOpticalPackage | undefined;
  let keyframeSplines: LumaKeyframeSplinePoint[] | undefined;
  let multiShotSequenceSlot: RunwayMultiShotSequenceSlot | null | undefined;
  let alephSurgicalDirective: RunwayAlephSurgicalDirective | undefined;

  if (engineSlug === 'veo') {
    adapterLabel = isPureVeo
      ? 'Veo 3.1 Native Audio + Ingredients Packet'
      : 'Gemini Omni 1.2 Start+End Trajectory Lock';
    supportStatus = 'active_today';
    nativePayload = {
      model: isPureVeo ? 'veo-3.1-generate-001' : 'gemini-omni-1.2-flash',
      duration: `${durationSeconds}s`,
      aspect_ratio: input.shot.aspect_ratio === '9:16' ? '9:16' : '16:9',
      resolution: resolvedResolutionTier,
      has_start_frame: hasFirstFrame,
      has_end_frame: hasLastFrame,
      first_frame_url: input.shot.first_frame_url ?? null,
      last_frame_url: input.shot.last_frame_url ?? null,
      indexed_references: indexedReferences,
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
      shot_type: isKlingMultiPrompt ? 'customize' : 'single',
      audio: dialogueTrimmed.length > 0 && deliveryMode === 'lip_sync' ? 'on' : 'off',
      elements: boundElements.map((el) => ({
        tag: el.elementTag,
        name: el.name,
        frontal_image_url: el.frontalImageUrl,
        reference_image_urls: el.referenceImageUrls,
        voice_id: el.voiceId,
      })),
      indexed_references: indexedReferences,
      ...(motionReferenceVideoUrl
        ? { motion_reference_video_url: motionReferenceVideoUrl }
        : {}),
      ...(multiPrompt.length > 0 ? { multi_prompt: multiPrompt } : {}),
      ...(promoteFromDraftId ? { draft_task_id: promoteFromDraftId } : {}),
      ...(input.shot.first_frame_url ? { image_url: input.shot.first_frame_url } : {}),
      ...(input.shot.last_frame_url && !isKlingMultiPrompt
        ? { tail_image_url: input.shot.last_frame_url }
        : {}),
    };
  } else if (engineSlug === 'seedance') {
    adapterLabel = 'Seedance Indexed Reference Pool + Draft Promotion';
    supportStatus = 'multi_ref_ready';
    const isSeedanceDraftActive =
      draftModeSupported && Boolean(isDraftScoutResolved || promoteFromDraftId);
    const modelArkContent: Array<Record<string, unknown>> = [
      { type: 'text', text: compiledPrompt },
      ...indexedReferences.map((ref) => ({
        type:
          ref.type === 'image'
            ? 'image_url'
            : ref.type === 'video'
              ? 'video_url'
              : 'audio_url',
        role: ref.role,
        url: ref.url,
      })),
    ];
    nativePayload = {
      variant: seedanceVariant,
      prompt: compiledPrompt,
      content: modelArkContent,
      resolution: resolvedResolutionTier,
      draft: isSeedanceDraftActive,
      camera_fixed: input.shot.camera_motion === 'static',
      generate_audio:
        dialogueTrimmed.length > 0 || input.shot.sfx_ambient_note.trim().length > 0,
      duration: String(durationSeconds),
      aspect_ratio: input.shot.aspect_ratio === '2.35:1' ? '21:9' : input.shot.aspect_ratio,
      indexed_references: indexedReferences,
      draft_mode_supported: draftModeSupported,
      ...(promoteFromDraftId ? { draft_id: promoteFromDraftId } : {}),
      ...(input.shot.first_frame_url ? { image_url: input.shot.first_frame_url } : {}),
    };
  } else if (engineSlug === 'higgsfield') {
    adapterLabel = 'Higgsfield Cinema Studio 4.0 Optical & Rig Packet';
    supportStatus = 'multi_ref_ready';
    opticalPackage = parseOpticalPackageFromWorldAndShot({
      shot: { shot_type: input.shot.shot_type, visual_prompt: baseVisual },
      lensLut: lensAsset,
      mediumTag,
    });
    const persistentCastRefs: HiggsfieldPersistentCastRef[] = boundElements
      .slice(0, 4)
      .map((el, idx) => {
        const matchedChar = taggedChars.find((c) => c.id === el.characterId);
        return {
          slotIndex: idx + 1,
          characterId: el.characterId,
          name: el.name,
          primaryImageUrl: el.frontalImageUrl,
          angleImageUrls: el.referenceImageUrls.slice(1),
          soulIdLocked: Boolean(
            matchedChar?.seed_lock?.trim() || matchedChar?.lora_hash?.trim()
          ),
        };
      });
    const draftUpscalePipeline = isDraftScoutResolved
      ? mediumTag === '2d_anime' || mediumTag === '2_5d_illustrated'
        ? '480p_scout_to_line_clean_hd'
        : '480p_scout_to_cinema_hd'
      : 'native_hd';
    nativeExtras.higgsfield = {
      opticalPackage,
      primaryMotionRigSlug: blueprint?.slug ?? null,
      secondaryMixRigSlug: input.secondaryMixRigSlug ?? null,
      tempoMode: tempoPacing,
      persistentCastRefs,
      draftUpscalePipeline,
    };
    nativePayload = {
      engine: 'higgsfield',
      model: 'cinema-studio-4.0',
      opticalPackage,
      camera_rig: input.shot.camera_motion,
      shot_type: input.shot.shot_type,
      tempo_pacing: tempoPacing,
      primary_motion_rig_slug: blueprint?.slug ?? null,
      secondary_mix_rig_slug: input.secondaryMixRigSlug ?? null,
      persistent_cast_refs: persistentCastRefs,
      draft_upscale_pipeline: draftUpscalePipeline,
      resolution: resolvedResolutionTier,
      prompt: compiledPrompt,
    };
  } else if (engineSlug === 'luma') {
    adapterLabel = 'Luma Ray 3.2 Keyframe Spline Packet';
    supportStatus = 'multi_ref_ready';
    const lumaHint = `${seedanceHint} ${baseVisual}`.toLowerCase();
    const exrExportEnabled = /\bexr\b|\baces\s*2065[- ]?1\b/.test(lumaHint);
    const hdrEnabled = exrExportEnabled || /\bhdr\b/.test(lumaHint);
    const colorSpace: 'Rec.709' | 'HDR10_HLG' | 'ACES2065-1' = exrExportEnabled
      ? 'ACES2065-1'
      : hdrEnabled
        ? 'HDR10_HLG'
        : 'Rec.709';
    const creditMultiplier: 1 | 2 | 3 = exrExportEnabled ? 3 : hdrEnabled ? 2 : 1;
    const loopLocked =
      /\bloop(?:ed|ing)?\b/.test(lumaHint) &&
      !/\bloop\s*:\s*false\b|\bno\s+loop\b/.test(lumaHint);
    keyframeSplines = [
      {
        positionNormalized: 0,
        role: 'start_anchor',
        imageUri: input.shot.first_frame_url ?? null,
        spatialStateDirective: clampClauseSafe(
          sanitizeInputProse(blueprint?.startPoseDirective || baseVisual || 'Hold establishing composition.'),
          24
        ),
      },
      {
        positionNormalized: 0.5,
        role: 'mid_inflection',
        imageUri: null,
        spatialStateDirective: clampClauseSafe(
          sanitizeInputProse(blueprint?.trajectoryDirective || baseVisual || 'Smooth midpoint camera arc.'),
          24
        ),
      },
      {
        positionNormalized: 1,
        role: 'end_target',
        imageUri: input.shot.last_frame_url ?? null,
        spatialStateDirective: clampClauseSafe(
          sanitizeInputProse(blueprint?.endPoseDirective || baseVisual || 'Settle cleanly on final composition.'),
          24
        ),
      },
    ];
    const cutThroughPhysicsDirective = sanitizeInputProse(
      blueprint?.secondaryPhysicsRule ||
        'Maintain continuous physical inertia and matched axis across interpolated frames.'
    );
    nativeExtras.luma = {
      keyframeSplines,
      loopLocked,
      cutThroughPhysicsDirective,
      hdrEnabled,
      exrExportEnabled,
      colorSpace,
      creditMultiplier,
    };
    nativePayload = {
      engine: 'luma',
      model: 'ray-3.2',
      duration: `${durationSeconds}s`,
      aspect_ratio: input.shot.aspect_ratio,
      keyframeSplines,
      keyframes: keyframeSplines,
      loop: loopLocked,
      hdr: hdrEnabled,
      exr_export: exrExportEnabled,
      color_space: colorSpace,
      credit_multiplier: creditMultiplier,
      cut_through_physics_directive: cutThroughPhysicsDirective,
      prompt: compiledPrompt,
    };
  } else if (engineSlug === 'runway') {
    adapterLabel = isRunwayAleph
      ? 'Runway Aleph 2.0 Surgical V2V Packet'
      : 'Runway Gen-4.5 Multi-Shot & Director Packet';
    supportStatus = 'multi_ref_ready';
    const promptText = clampCharsSentenceSafe(compiledPrompt, 980);
    multiShotSequenceSlot = {
      slotIndex: Math.max(1, input.shot.shot_number),
      totalConnectedCuts: input.shot.links_from_prev_end_frame ? 2 : 1,
      axisContinuityLock: input.shot.links_from_prev_end_frame
        ? 'Preserve 180-degree axis and eyeline continuity from prior end frame'
        : 'Establish primary scene axis',
    };
    alephSurgicalDirective = isRunwayAleph
      ? {
          mode: detectAlephMode(`${rawTargetLower} ${shotModelLower} ${baseVisual}`),
          sourceTakeRef: input.shot.first_frame_url ?? null,
          preservePerformanceWindow: `0s–${durationSeconds}s`,
          editInstruction: clampCharsSentenceSafe(baseVisual, 280),
        }
      : { mode: 'none' };
    nativeExtras.runway = {
      multiShotSequenceSlot,
      alephSurgicalDirective,
    };
    nativePayload = {
      engine: 'runway',
      model: isRunwayAleph ? 'aleph-2.0' : 'gen-4.5',
      duration: `${durationSeconds}s`,
      aspect_ratio: input.shot.aspect_ratio,
      promptText,
      prompt: promptText,
      multiShotSequenceSlot,
      alephSurgicalDirective,
      ...(input.shot.first_frame_url ? { promptImage: input.shot.first_frame_url } : {}),
    };
  } else if (engineSlug === 'comfyui') {
    adapterLabel = 'ComfyUI Wan / Motion LoRA Rig JSON';
    supportStatus = 'rig_json';
    nativePayload = {
      engine: 'comfyui',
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
  } else {
    adapterLabel = 'Studio Camera Rig JSON';
    supportStatus = 'rig_json';
    nativePayload = {
      engine: engineSlug,
      camera_rig: input.shot.camera_motion,
      shot_type: input.shot.shot_type,
      tempo_pacing: tempoPacing,
      motion_blueprint: blueprint?.slug ?? null,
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
    nativeExtras: Object.keys(nativeExtras).length > 0 ? nativeExtras : undefined,
    resolutionTier: resolvedResolutionTier,
    isDraftScout: isDraftScoutResolved,
    ...(opticalPackage ? { opticalPackage } : {}),
    ...(keyframeSplines ? { keyframeSplines } : {}),
    ...(multiShotSequenceSlot !== undefined ? { multiShotSequenceSlot } : {}),
    ...(alephSurgicalDirective ? { alephSurgicalDirective } : {}),
  };
}
