import type { OdinShotDnaEntry } from '@/lib/forge/odin-cortex-adapters';
import {
  applyActiveOdinRunesToShot,
  collectMatchingRuneSuppressTokens,
  detectShotMediumTag,
  scrubSuppressedPositiveTokensRespectingQuotes,
  type OdinAppliedRuneBadge,
  type OdinKnowledgeRune,
  type OdinMediumTag,
} from '@/lib/forge/odin-directory-guardrails';
import {
  applyBeatRoleVfxEnvelope,
  EXTREME_ACTION_ANGLE_MAP,
  pruneCharacterAnatomyForFraming,
} from '@/lib/forge/odin-sequence-compiler';
import {
  TEMPO_PACING_MAP,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';
import {
  buildCompactI2vMotionPrompt,
  buildVocalDeliveryDirective,
  pruneCharacterPromptForFraming,
  resolveCharacterVariantForShot,
  sanitizeMergedNegativePrompt,
  scrubPrematureClimaxFromLook,
} from '@/lib/forge/odin-semantic-linter';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeDialogueDeliveryMode,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeShotType,
  ForgeTempoPacing,
  ForgeWorldAsset,
  StrippedNegativeClause,
} from '@/lib/types/phase5-episodic-forge.types';

export interface ScriptRuntimeEstimate {
  scriptEstimatedSeconds: number;
  storyboardTotalSeconds: number;
  wordCount: number;
  dialogueLineCount: number;
}

export interface ParsedScreenplayDialogue {
  speaker: string;
  spoken: string;
  deliveryMode: ForgeDialogueDeliveryMode;
}

export interface ParseScriptToShotsParams {
  scriptMarkdown: string;
  defaultAspectRatio: AspectRatio;
  worldAssets: ForgeWorldAsset[];
  maxShots?: number;
  preferredPlatform?: string;
  connectedProviders?: ReadonlyArray<string>;
}

export interface AssembleMasterPromptParams {
  shot: Pick<
    ForgeShotCard,
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'target_model'
    | 'visual_prompt'
    | 'negative_prompt'
    | 'scene_slugline'
    | 'wardrobe_variant_label'
    | 'seed_used'
    | 'links_from_prev_end_frame'
    | 'character_state_map'
    | 'dialogue_delivery_mode'
    | 'prompt_density_mode'
    | 'first_frame_url'
    | 'dialogue_line'
    | 'speaker_name'
    | 'sfx_ambient_note'
    | 'motion_blueprint_slug'
    | 'tempo_pacing'
  >;
  characters: ForgeWorldAsset[];
  location?: ForgeWorldAsset | null;
  lensLut?: ForgeWorldAsset | null;
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
  seriesGenres?: ReadonlyArray<string>;
  motionBlueprint?: OdinMotionBlueprint | null;
  matchedShotDna?: ReadonlyArray<OdinShotDnaEntry>;
  tempoPacing?: ForgeTempoPacing;
  mediumTagOverride?: Exclude<OdinMediumTag, 'all'> | null;
}

export interface AssembledShotPrompt {
  positivePrompt: string;
  negativePrompt: string;
  continuityHeader: string;
  strippedNegativeClauses?: StrippedNegativeClause[];
  suppressedLookTokens?: string[];
  isCompactI2vMode?: boolean;
  appliedRunes?: OdinAppliedRuneBadge[];
}

const SHOT_TYPE_PROMPT_MAP: Record<ForgeShotType, string> = {
  establishing: 'Sweeping wide establishing shot, architectural environmental scale',
  wide: 'Wide master shot capturing full figure and surrounding terrain',
  medium: 'Medium cinematic framing from waist up, balanced negative space',
  two_shot: 'Two-shot framing balancing both subjects across the frame with clear eye-line separation',
  medium_close_up: 'Medium close-up framing from chest up capturing posture and facial nuance',
  close_up: 'Intimate close-up framing focusing on micro-expressions and eyes',
  extreme_close_up: 'Extreme macro close-up isolating critical tactile detail',
  insert: 'Tight insert cut-in focusing on prop or diegetic interface',
  over_shoulder: 'Over-the-shoulder two-shot anchoring spatial eye-line',
  pov: 'First-person optical POV perspective with organic parallax depth',
};

const CAMERA_MOTION_PROMPT_MAP: Record<ForgeCameraMotion, string> = {
  static: 'locked-off tripod composure',
  slow_push_in: 'imperceptibly slow forward push-in dolly',
  pull_back: 'deliberate reveal pull-back crane movement',
  pan_left: 'measured horizontal pan left',
  pan_right: 'measured horizontal pan right',
  tracking_dolly: 'smooth lateral tracking dolly glide',
  handheld: 'tactile cinema-verite handheld micro-breath motion',
  crane_up: 'sweeping vertical crane elevation',
  whip_pan: 'kinetic whip-pan transition sweep',
};

const SLUGLINE_RE = /^(?:INT\.|EXT\.|INT\.\/EXT\.|EXT\.\/INT\.|SCENE\b|#{1,3}\s+)/i;
const SHOT_MARKER_RE =
  /^(?:\[SHOT\]|\*\s*SHOT|\d+\.(?=\s)|(?:Shot|Sh\.|Beat)\s*#?\d+(?:\s*[:.\-\u2013\u2014]\s*|\s+))\s*(.+)$/i;
const CUT_TRANSITION_RE =
  /^(?:(?:MATCH|SMASH|JUMP|HARD)\s+)?CUT\s+TO\s*:\s*(.*)$/i;
const SFX_LINE_RE = /^(?:SFX|SOUND|AUDIO):\s*(.+)$/i;
const PARENTHETICAL_LINE_RE = /^\([^)]{1,120}\)$/;
const DIALOGUE_LINE_RE = /^([A-Z][A-Z0-9 _.'-]{1,28}?)(?:\s*\(([A-Za-z0-9 .\/'-]{1,32})\))?\s*:\s*(.+)$/;
const STANDALONE_SPEAKER_CUE_RE = /^([A-Za-z][A-Za-z0-9 _.'-]{1,28}?)\s*\(([A-Za-z0-9 .\/'-]{1,32})\)$/;
const VOCAL_CUE_RE =
  /(?:TELEPATH|INTERNAL|CLOSED[\s-]*MOUTH|V\.?\s*O\.?|O\.?\s*S\.?|VOICEOVER|COMMS|OFF[\s-]*SCREEN)/i;
const METADATA_PREFIX_RE = /^(?:shot|beat|cut|scene|act|take|panel)\s*#?\d+/i;
const NUMERIC_RATIO_OR_TIME_RE = /\d\s*[.:]\s*\d|\b\d+(?:\.\d+)?s\b/i;

const NON_SHOT_META_PREFIX_RE =
  /^(?:budget|finops|delivery(?:\s+spec)?|take\s*#?\d+\s*[:\-\u2013\u2014]|take\s*#\d+\b|audio\s+spec|cost\s+cap|connected\s+providers?|pricing|billing|spark\s+cap|rate\s+card|render\s+budget|spend\s+cap|model\s+routing)\s*[:\-\u2013\u2014]?/i;
const NON_SHOT_PRICE_META_RE =
  /\$\s*\d+(?:\.\d+)?\s*\/\s*(?:req|sec|s|min|clip|shot|gen|frame|image|token|call)\b/i;
const SCENE_ACTION_HINT_RE =
  /\b(?:walks?|runs?|steps?|turns?|looks?|stares?|holds?|reaches?|opens?|closes?|leans?|enters?|exits?|sits?|stands?|whispers?|speaks?|pushes?|pulls?|tilts?|tracks?|dolly|pan(?:s|ning)?|crane|close[- ]?up|wide\s+shot|medium\s+shot|insert|establishing|over[- ]?the[- ]?shoulder|two[- ]?shot)\b/i;
const INLINE_QUOTED_SPEECH_RE =
  /\b[A-Za-z][A-Za-z0-9_.'-]{1,28}(?:\s+[A-Za-z][A-Za-z0-9_.'-]{1,20})?\s+(?:whispers?|says?|asks?|replies?|murmurs?|mutters?|calls?(?:\s+out)?|shouts?|yells?|responds?|answers?|adds?|continues?|announces?|reports?|breathes?|states?|speaks?|tells?\s+[A-Za-z]+|notes?|warns?|reads?)\s*(?:,\s*|\s*:\s*|\s+)["\u201C]([^"\u201D]{2,400})["\u201D]/gi;
const SHOT_DURATION_RANGE_RE =
  /\b(\d+(?:\.\d+)?)\s*[-\u2013\u2014]\s*(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?\b/i;
const SHOT_DURATION_SINGLE_RE =
  /(?:\(\s*(\d+(?:\.\d+)?)\s*s(?:ec(?:onds?)?)?\s*\)|\b(\d+(?:\.\d+)?)\s*s\b)/i;

const DIALOGUE_METADATA_LABELS = new Set<string>([
  'sfx', 'sound', 'audio', 'look', 'lens', 'avoid', 'negative', 'note', 'notes',
  'camera', 'lighting', 'grade', 'lut', 'palette', 'tempo', 'duration', 'aspect',
  'ratio', 'model', 'engine', 'finops', 'budget', 'cost', 'spark', 'sparks', 'seed',
  'style', 'continuity', 'wardrobe', 'location', 'setting', 'references', 'refs',
  'prompt', 'frame', 'shot', 'beat', 'scene', 'act', 'title', 'format', 'fps',
  'resolution', 'keyframe', 'motion', 'rig', 'take', 'delivery', 'pricing', 'billing',
]);

function stripBalancedQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    const inner = trimmed.slice(1, -1);
    if (
      (first === '"' && last === '"' && !inner.includes('"')) ||
      (first === "'" && last === "'" && !inner.includes("'")) ||
      (first === '\u201C' && last === '\u201D' && !inner.includes('\u201C') && !inner.includes('\u201D')) ||
      (first === '\u2018' && last === '\u2019' && !inner.includes('\u2018') && !inner.includes('\u2019'))
    ) {
      return inner.trim();
    }
  }
  return trimmed;
}

function inferDeliveryModeFromCue(cue: string): ForgeDialogueDeliveryMode {
  const upper = cue.toUpperCase();
  if (/(?:TELEPATH|INTERNAL|CLOSED[\s-]*MOUTH)/.test(upper)) {
    return 'telepathy_closed_mouth';
  }
  if (/(?:V\.?\s*O\.?|O\.?\s*S\.?|VOICEOVER|COMMS|OFF[\s-]*SCREEN)/.test(upper)) {
    return 'offscreen_vo';
  }
  return 'lip_sync';
}

function isDisallowedSpeakerPrefix(prefix: string): boolean {
  const normalized = prefix.trim();
  if (!normalized) return true;
  if (NUMERIC_RATIO_OR_TIME_RE.test(normalized)) return true;
  if (DIALOGUE_METADATA_LABELS.has(normalized.toLowerCase())) return true;
  if (METADATA_PREFIX_RE.test(normalized)) return true;
  return false;
}

function isMetadataColonLine(line: string): boolean {
  const colonIdx = line.indexOf(':');
  if (colonIdx <= 0) return false;
  const prefix = line.slice(0, colonIdx).trim();
  return isDisallowedSpeakerPrefix(prefix);
}

export function parseScreenplayDialogueLine(line: string): ParsedScreenplayDialogue | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const match = DIALOGUE_LINE_RE.exec(trimmed);
  if (!match) return null;

  const baseSpeaker = (match[1] ?? '').trim();
  const cue = (match[2] ?? '').trim();
  const rawSpoken = (match[3] ?? '').trim();
  if (!baseSpeaker || !rawSpoken) return null;
  if (isDisallowedSpeakerPrefix(baseSpeaker)) return null;

  // Reject colon attached directly between digits (e.g. "ASPECT 16:9: ...", "TIME 00:04: ...")
  const colonPos = trimmed.indexOf(':');
  if (colonPos > 0) {
    const beforeColon = trimmed.slice(0, colonPos).trim();
    const afterChar = trimmed[colonPos + 1];
    if (isDisallowedSpeakerPrefix(beforeColon)) return null;
    if (/\d$/.test(baseSpeaker) && afterChar !== undefined && /\d/.test(afterChar)) {
      return null;
    }
  }

  const spoken = stripBalancedQuotes(rawSpoken);
  if (!spoken) return null;
  return {
    speaker: baseSpeaker,
    spoken,
    deliveryMode: cue ? inferDeliveryModeFromCue(cue) : 'lip_sync',
  };
}

function parseStandaloneSpeakerCue(line: string): {
  speaker: string;
  deliveryMode: ForgeDialogueDeliveryMode;
} | null {
  const trimmed = line.trim();
  const match = STANDALONE_SPEAKER_CUE_RE.exec(trimmed);
  if (!match) return null;
  const baseSpeaker = (match[1] ?? '').trim();
  const cue = (match[2] ?? '').trim();
  if (!baseSpeaker || !cue || !VOCAL_CUE_RE.test(cue)) return null;
  if (isDisallowedSpeakerPrefix(baseSpeaker)) return null;
  return {
    speaker: baseSpeaker,
    deliveryMode: inferDeliveryModeFromCue(cue),
  };
}

function isParentheticalLine(line: string): boolean {
  return PARENTHETICAL_LINE_RE.test(line.trim());
}

function isNonShotMetaParagraph(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (NON_SHOT_META_PREFIX_RE.test(trimmed)) return true;
  if (NON_SHOT_PRICE_META_RE.test(trimmed) && !SCENE_ACTION_HINT_RE.test(trimmed)) {
    return true;
  }
  return false;
}

function parseExplicitShotDurationSeconds(line: string): number | null {
  const rangeMatch = SHOT_DURATION_RANGE_RE.exec(line);
  if (rangeMatch) {
    const start = Number(rangeMatch[1]);
    const end = Number(rangeMatch[2]);
    if (Number.isFinite(start) && Number.isFinite(end)) {
      const span = end - start;
      if (span >= 0.5 && span <= 30) {
        return Number(span.toFixed(1));
      }
    }
  }
  const singleMatch = SHOT_DURATION_SINGLE_RE.exec(line);
  if (singleMatch) {
    const val = Number(singleMatch[1] ?? singleMatch[2]);
    if (Number.isFinite(val) && val >= 0.5 && val <= 30) {
      return Number(val.toFixed(1));
    }
  }
  return null;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
}

function isSpokenContinuationLine(line: string): boolean {
  if (!line) return false;
  if (SLUGLINE_RE.test(line)) return false;
  if (SHOT_MARKER_RE.test(line)) return false;
  if (CUT_TRANSITION_RE.test(line)) return false;
  if (SFX_LINE_RE.test(line)) return false;
  if (isParentheticalLine(line)) return false;
  if (isNonShotMetaParagraph(line)) return false;
  if (isMetadataColonLine(line)) return false;
  if (parseScreenplayDialogueLine(line)) return false;
  if (parseStandaloneSpeakerCue(line)) return false;
  return true;
}

function findNextSpokenLineIndex(lines: ReadonlyArray<string>, afterIndex: number): number {
  let idx = afterIndex + 1;
  while (idx < lines.length) {
    const candidate = lines[idx].trim();
    if (!candidate || isParentheticalLine(candidate)) {
      idx += 1;
      continue;
    }
    return isSpokenContinuationLine(candidate) ? idx : -1;
  }
  return -1;
}

export function estimateScriptRuntimeSeconds(
  scriptText: string,
  shotCards?: ReadonlyArray<Pick<ForgeShotCard, 'duration_seconds'>>
): ScriptRuntimeEstimate {
  const normalized = scriptText.trim();
  const rawLines = scriptText.split(/\r?\n/);
  const wordCount = countWords(normalized);

  let dialogueLineCount = 0;
  let dialogueWords = 0;
  let shotMarkerCount = 0;
  let explicitShotDurationTotal = 0;
  let explicitShotDurationCount = 0;
  let sluglineCount = 0;
  let actionParagraphCount = 0;
  let activeParagraphLines: string[] = [];

  const flushActionParagraph = () => {
    if (activeParagraphLines.length === 0) return;
    const joined = activeParagraphLines.join(' ').trim();
    activeParagraphLines = [];
    if (!joined || isNonShotMetaParagraph(joined)) return;
    actionParagraphCount += 1;
  };

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i].trim();
    if (!line) {
      flushActionParagraph();
      continue;
    }
    if (SLUGLINE_RE.test(line)) {
      flushActionParagraph();
      sluglineCount += 1;
      continue;
    }
    const shotMatch = SHOT_MARKER_RE.exec(line);
    if (shotMatch) {
      flushActionParagraph();
      shotMarkerCount += 1;
      const body = shotMatch[1].trim();
      const explicitSec = parseExplicitShotDurationSeconds(body);
      if (explicitSec !== null) {
        explicitShotDurationTotal += explicitSec;
        explicitShotDurationCount += 1;
      }
      INLINE_QUOTED_SPEECH_RE.lastIndex = 0;
      let inlineMatch: RegExpExecArray | null;
      while ((inlineMatch = INLINE_QUOTED_SPEECH_RE.exec(body)) !== null) {
        const spokenCount = countWords(inlineMatch[1]);
        if (spokenCount >= 2) {
          dialogueLineCount += 1;
          dialogueWords += spokenCount;
        }
      }
      continue;
    }
    const cutMatch = CUT_TRANSITION_RE.exec(line);
    if (cutMatch) {
      flushActionParagraph();
      const body = cutMatch[1].trim();
      if (body) {
        shotMarkerCount += 1;
        const explicitSec = parseExplicitShotDurationSeconds(body);
        if (explicitSec !== null) {
          explicitShotDurationTotal += explicitSec;
          explicitShotDurationCount += 1;
        }
      }
      continue;
    }
    if (SFX_LINE_RE.test(line)) {
      flushActionParagraph();
      continue;
    }
    if (isNonShotMetaParagraph(line)) {
      flushActionParagraph();
      continue;
    }
    const parsedDialogue = parseScreenplayDialogueLine(line);
    if (parsedDialogue) {
      flushActionParagraph();
      dialogueLineCount += 1;
      dialogueWords += countWords(parsedDialogue.spoken);
      continue;
    }
    const cue = parseStandaloneSpeakerCue(line);
    if (cue) {
      const spokenIdx = findNextSpokenLineIndex(rawLines, i);
      if (spokenIdx !== -1) {
        flushActionParagraph();
        const spoken = stripBalancedQuotes(rawLines[spokenIdx].trim());
        dialogueLineCount += 1;
        dialogueWords += countWords(spoken);
        i = spokenIdx;
        continue;
      }
    }

    INLINE_QUOTED_SPEECH_RE.lastIndex = 0;
    let inlineMatch: RegExpExecArray | null;
    while ((inlineMatch = INLINE_QUOTED_SPEECH_RE.exec(line)) !== null) {
      const spokenCount = countWords(inlineMatch[1]);
      if (spokenCount >= 2) {
        dialogueLineCount += 1;
        dialogueWords += spokenCount;
      }
    }

    activeParagraphLines.push(line);
  }
  flushActionParagraph();

  const spokenSeconds = dialogueWords / 2.5 + dialogueLineCount * 0.8;
  const visualBeats =
    shotMarkerCount > 0
      ? shotMarkerCount
      : actionParagraphCount > 0
        ? actionParagraphCount
        : sluglineCount;

  let scriptEstimatedSeconds = 0;
  if (wordCount > 0) {
    if (explicitShotDurationCount > 0) {
      const unannotatedBeats = Math.max(0, visualBeats - explicitShotDurationCount);
      const fromExplicitAndBeats = explicitShotDurationTotal + unannotatedBeats * 3.5;
      scriptEstimatedSeconds = Math.max(
        1,
        Math.round(Math.max(fromExplicitAndBeats, spokenSeconds))
      );
    } else {
      const beatSeconds = visualBeats * 3.5;
      scriptEstimatedSeconds = Math.max(1, Math.round(spokenSeconds + beatSeconds));
    }
  }

  const storyboardTotalSeconds = shotCards
    ? Number(
        shotCards
          .reduce((acc, s) => acc + (Number.isFinite(Number(s.duration_seconds)) ? Number(s.duration_seconds) : 0), 0)
          .toFixed(1)
      )
    : 0;

  return {
    scriptEstimatedSeconds,
    storyboardTotalSeconds,
    wordCount,
    dialogueLineCount,
  };
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMentionedAssets(
  text: string,
  worldAssets: ForgeWorldAsset[]
): {
  characterIds: string[];
  locationId: string | null;
  lensId: string | null;
} {
  const characterIds: string[] = [];
  let locationId: string | null = null;
  let lensId: string | null = null;

  for (const asset of worldAssets) {
    if (asset.asset_type === 'lens_lut' && !lensId) {
      lensId = asset.id;
    }

    const nameTrimmed = asset.name.trim();
    if (nameTrimmed.length < 2) continue;

    const firstToken = nameTrimmed.split(/\s+/)[0] ?? nameTrimmed;
    const matchFull = new RegExp(`\\b${escapeRegExp(nameTrimmed)}\\b`, 'i').test(text);
    const matchFirst =
      firstToken.length >= 3 &&
      new RegExp(`\\b${escapeRegExp(firstToken)}\\b`, 'i').test(text);

    if (matchFull || matchFirst) {
      if (asset.asset_type === 'character') {
        characterIds.push(asset.id);
      } else if (asset.asset_type === 'location' && !locationId) {
        locationId = asset.id;
      }
    }
  }

  return { characterIds, locationId, lensId };
}

function inferShotType(rawText: string, isSluglineOpener: boolean, hasDialogue: boolean): ForgeShotType {
  if (/\b(?:extreme\s+close[- ]?up|extreme\s+close|macro\s+close[- ]?up|ecu)\b/i.test(rawText)) {
    return 'extreme_close_up';
  }
  if (/\b(?:over[- ]?the[- ]?shoulder|over[- ]?shoulder|ots)\b/i.test(rawText)) {
    return 'over_shoulder';
  }
  if (/\b(?:two[- ]?shot|2[- ]?shot)\b/i.test(rawText)) {
    return 'two_shot';
  }
  if (/\b(?:medium\s+close[- ]?up|mcu)\b/i.test(rawText)) {
    return 'medium_close_up';
  }
  if (/\b(?:close[- ]?up|eyes)\b/i.test(rawText)) {
    return 'close_up';
  }
  if (/\bpov\b/i.test(rawText)) {
    return 'pov';
  }
  if (/\b(?:macro\s+insert|prop\s+insert|cut[- ]?in|insert)\b/i.test(rawText)) {
    return 'insert';
  }
  if (/\b(?:wide\s+establishing|establishing)\b/i.test(rawText) || isSluglineOpener) {
    return 'establishing';
  }
  if (/\bwide\b/i.test(rawText)) {
    return 'wide';
  }
  if (hasDialogue) return 'close_up';
  return 'medium';
}

function inferCameraMotion(rawText: string, shotType: ForgeShotType): ForgeCameraMotion {
  if (/\b(?:tracking\s+dolly|lateral\s+track|dolly\s+track)\b/i.test(rawText)) {
    return 'tracking_dolly';
  }
  if (/\b(?:dolly\s+out|pull\s+out|pull[- ]?back|reveal)\b/i.test(rawText)) {
    return 'pull_back';
  }
  if (/\b(?:push[- ]?in|dolly\s+in)\b/i.test(rawText)) {
    return 'slow_push_in';
  }
  if (/\bpan\s+left\b/i.test(rawText)) return 'pan_left';
  if (/\bpan\s+right\b/i.test(rawText)) return 'pan_right';
  if (/\b(?:dolly|tracks|follows)\b/i.test(rawText)) {
    return 'tracking_dolly';
  }
  if (/\b(?:handheld|runs|chaos)\b/i.test(rawText)) {
    return 'handheld';
  }
  if (/\b(?:crane|tilt[-_\s]+up|pedestal[-_\s]+up|boom[-_\s]+up)\b/i.test(rawText)) {
    return 'crane_up';
  }
  if (/\bwhip[- ]?pan\b/i.test(rawText)) return 'whip_pan';
  if (shotType === 'establishing') return 'slow_push_in';
  return 'static';
}

function canonicalizeEngineLabel(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes('veo') || lower.includes('gemini') || lower.includes('google') || lower.includes('omni')) return 'Veo';
  if (lower.includes('seedance') || lower.includes('bytedance')) return 'Seedance';
  if (lower.includes('kling')) return 'Kling';
  if (lower.includes('higgsfield')) return 'Higgsfield';
  if (lower.includes('luma')) return 'Luma';
  if (lower.includes('runway') || lower.includes('aleph')) return 'Runway';
  if (lower.includes('flux') || lower.includes('comfy')) return 'ComfyUI / Flux';
  if (lower.includes('midjourney')) return 'Midjourney';
  return null;
}

const NEGATED_ENGINE_HINT_RE =
  /\b(?:do\s+not\s+use|never\s+use|avoid|exclude|excluding|without|instead\s+of|rather\s+than|not)\s+(?:the\s+)?(?:veo(?:\s*3(?:\.\d+)?)?|gemini\s+omni|omni(?:\s*1\.\d+)?|google\s+flow|seedance(?:\s*2\.\d+)?|kling(?:\s*[34](?:\.\d+)?)?|luma(?:\s*ray\s*3(?:\.\d+)?)?|ray\s*3(?:\.\d+)?|runway(?:\s*(?:gen[- ]?4(?:\.\d+)?|aleph(?:\s*2(?:\.\d+)?)?))?|aleph(?:\s*2(?:\.\d+)?)?|gen[- ]?4(?:\.\d+)?|higgsfield|comfyui|comfy|flux)\b/gi;

const ENGINE_HINT_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'Veo', regex: /\b(?:veo(?:\s*3(?:\.\d+)?)?|gemini\s+omni|omni(?:\s*1\.\d+)?|google\s+flow)\b/i },
  { label: 'Seedance', regex: /\bseedance(?:\s*2\.\d+)?\b/i },
  { label: 'Kling', regex: /\bkling(?:\s*[34](?:\.\d+)?)?\b/i },
  { label: 'Luma', regex: /\b(?:luma|ray\s*3(?:\.\d+)?)\b/i },
  { label: 'Runway', regex: /\b(?:runway|aleph(?:\s*2(?:\.\d+)?)?|gen[- ]?4(?:\.\d+)?)\b/i },
  { label: 'Higgsfield', regex: /\bhiggsfield\b/i },
  { label: 'ComfyUI / Flux', regex: /\b(?:comfyui|comfy|flux)\b/i },
];

function detectExplicitBeatEngineHints(text: string): string[] {
  if (!text.trim()) return [];
  const positiveText = text.replace(NEGATED_ENGINE_HINT_RE, ' ');
  const hits: Array<{ label: string; index: number }> = [];
  for (const spec of ENGINE_HINT_PATTERNS) {
    const match = spec.regex.exec(positiveText);
    if (match) {
      hits.push({ label: spec.label, index: match.index });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  return hits.map((h) => h.label);
}

function pickDefaultModelFromAssets(worldAssets: ForgeWorldAsset[]): string {
  for (const asset of worldAssets) {
    if (asset.model_checkpoint && asset.model_checkpoint.trim()) {
      const mapped = canonicalizeEngineLabel(asset.model_checkpoint);
      if (mapped) return mapped;
    }
  }
  return 'Kling';
}

function pickRoutedModelForBeat(input: {
  preferredPlatform?: string;
  connectedCanonical: ReadonlyArray<string>;
  defaultModel: string;
  hasDialogue: boolean;
  deliveryMode: ForgeDialogueDeliveryMode;
  sfxNote: string;
  visualText: string;
  slugline: string;
  cameraMotion: ForgeCameraMotion;
}): string {
  const explicitPlatform = input.preferredPlatform?.trim();
  if (explicitPlatform && explicitPlatform.toLowerCase() !== 'auto') {
    return explicitPlatform;
  }

  const explicitHints = detectExplicitBeatEngineHints(input.visualText);
  if (explicitHints.length > 0) {
    if (input.connectedCanonical.length > 0) {
      const allowedSet = new Set(input.connectedCanonical);
      const allowedHint = explicitHints.find((hint) => allowedSet.has(hint));
      if (allowedHint) return allowedHint;
    } else {
      return explicitHints[0];
    }
  }

  const traitBlob = `${input.slugline} ${input.visualText} ${input.sfxNote}`;
  const isDualKeyframeOrMorph =
    /\b(?:dual[- ]?keyframe|start[- ]?to[- ]?end|first[- ]?last|keyframe\s+bridge|morph\w*|spline|match[- ]?cut|seamless\s+transition)\b/i.test(
      traitBlob
    );
  const isStylized2d =
    /\b(?:2d|2\.5d|anime|sakuga|gouache|cel[- ]shad\w*|ink\s+linework|painterly|manga)\b/i.test(
      traitBlob
    );
  const isKinetic =
    input.cameraMotion === 'whip_pan' ||
    input.cameraMotion === 'tracking_dolly' ||
    input.cameraMotion === 'handheld' ||
    /\b(?:kinetic|clash|sprint|chase|smear|action|fight|slash|leap|burst|sakuga)\b/i.test(
      traitBlob
    );
  const isLipSyncFoley =
    input.hasDialogue &&
    input.deliveryMode === 'lip_sync' &&
    (input.sfxNote.trim().length > 0 ||
      /\b(?:foley|footsteps|rain|hum|echo|whisper|creak|buzz|sfx|audio|sound)\b/i.test(
        traitBlob
      ));
  const isArchivalOrSubtle =
    /\b(?:archival|16mm|super[- ]?8|kodachrome|documentary|vhs|betacam|micro[- ]?expression|subtle\s+acting|restrained|quiet\s+reaction|blink|breath|stillness)\b/i.test(
      traitBlob
    );
  const isOpticalDollyCrane =
    input.cameraMotion === 'tracking_dolly' ||
    input.cameraMotion === 'crane_up' ||
    /\b(?:anamorphic|35mm|50mm|85mm|24mm|f\/\d+(?:\.\d+)?|cooke|panavision|alexa|arri|lens|optical|rack\s+focus|shallow\s+dof|bokeh)\b/i.test(
      traitBlob
    );

  let rankedCandidates: string[];
  if (isDualKeyframeOrMorph) {
    rankedCandidates = ['Luma', 'Runway', 'Kling', input.defaultModel];
  } else if (isLipSyncFoley || (input.hasDialogue && input.deliveryMode === 'lip_sync')) {
    rankedCandidates = ['Veo', 'Kling', 'Runway', input.defaultModel];
  } else if (isStylized2d) {
    rankedCandidates = isKinetic
      ? ['Seedance', 'Kling', 'Runway', input.defaultModel]
      : ['Kling', 'Seedance', 'Runway', input.defaultModel];
  } else if (isArchivalOrSubtle) {
    rankedCandidates = ['Runway', 'Veo', 'Kling', input.defaultModel];
  } else if (isOpticalDollyCrane) {
    rankedCandidates = ['Higgsfield', 'Kling', 'Veo', input.defaultModel];
  } else {
    rankedCandidates = [input.defaultModel, 'Kling', 'Veo', 'Runway'];
  }

  if (input.connectedCanonical.length > 0) {
    const allowedSet = new Set(input.connectedCanonical);
    for (const candidate of rankedCandidates) {
      if (allowedSet.has(candidate)) {
        return candidate;
      }
    }
    return input.connectedCanonical[0];
  }

  return rankedCandidates[0] ?? input.defaultModel;
}

function buildDialogueVisualText(
  speaker: string,
  spoken: string,
  deliveryMode: ForgeDialogueDeliveryMode
): string {
  if (deliveryMode === 'telepathy_closed_mouth') {
    return `${speaker} remains still, lips closed in silent internal monologue: "${spoken}"`;
  }
  if (deliveryMode === 'offscreen_vo') {
    return `${speaker} voiceover narration plays off-camera: "${spoken}"`;
  }
  return `${speaker} speaks with restrained intensity: "${spoken}"`;
}

export function parseScriptToShotDrafts({
  scriptMarkdown,
  defaultAspectRatio,
  worldAssets,
  maxShots,
  preferredPlatform,
  connectedProviders,
}: ParseScriptToShotsParams): ForgeShotDraft[] {
  const lines = scriptMarkdown.split(/\r?\n/);
  const defaultModel = pickDefaultModelFromAssets(worldAssets);
  const firstLensAsset = worldAssets.find((a) => a.asset_type === 'lens_lut') ?? null;

  const connectedCanonical: string[] = [];
  if (Array.isArray(connectedProviders) && connectedProviders.length > 0) {
    const seen = new Set<string>();
    for (const provider of connectedProviders) {
      const mapped = canonicalizeEngineLabel(provider);
      if (mapped && !seen.has(mapped)) {
        seen.add(mapped);
        connectedCanonical.push(mapped);
      }
    }
  }

  let currentSlugline = 'SCENE 01 · OPENING';
  let currentLocationId: string | null = null;
  let pendingOpener = false;

  interface RawBeatBlock {
    slugline: string;
    locationId: string | null;
    isOpener: boolean;
    visualText: string;
    dialogueLine: string;
    speakerName: string;
    deliveryMode: ForgeDialogueDeliveryMode;
    sfxNote: string;
  }

  const blocks: RawBeatBlock[] = [];
  let activeParagraph: string[] = [];

  const flushParagraph = () => {
    const joined = activeParagraph.join(' ').trim();
    activeParagraph = [];
    if (!joined || isNonShotMetaParagraph(joined)) return;
    blocks.push({
      slugline: currentSlugline,
      locationId: currentLocationId,
      isOpener: pendingOpener,
      visualText: joined,
      dialogueLine: '',
      speakerName: '',
      deliveryMode: 'lip_sync',
      sfxNote: '',
    });
    pendingOpener = false;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) {
      flushParagraph();
      continue;
    }

    if (SLUGLINE_RE.test(line)) {
      flushParagraph();
      currentSlugline = line.replace(/^#{1,3}\s+/, '').trim().slice(0, 120);
      const matched = findMentionedAssets(currentSlugline, worldAssets);
      currentLocationId = matched.locationId;
      pendingOpener = true;
      continue;
    }

    const shotMatch = SHOT_MARKER_RE.exec(line);
    if (shotMatch) {
      flushParagraph();
      const shotBody = shotMatch[1].trim();
      if (shotBody && !isNonShotMetaParagraph(shotBody)) {
        activeParagraph.push(shotBody);
      }
      continue;
    }

    const cutMatch = CUT_TRANSITION_RE.exec(line);
    if (cutMatch) {
      flushParagraph();
      const cutBody = cutMatch[1].trim();
      if (cutBody && !isNonShotMetaParagraph(cutBody)) {
        activeParagraph.push(cutBody);
      }
      continue;
    }

    const sfxMatch = SFX_LINE_RE.exec(line);
    if (sfxMatch) {
      flushParagraph();
      const prev = blocks[blocks.length - 1];
      if (prev && !prev.sfxNote) {
        prev.sfxNote = sfxMatch[1].trim();
      } else {
        blocks.push({
          slugline: currentSlugline,
          locationId: currentLocationId,
          isOpener: pendingOpener,
          visualText: `Atmospheric reaction beat keyed to ${sfxMatch[1].trim()}`,
          dialogueLine: '',
          speakerName: '',
          deliveryMode: 'lip_sync',
          sfxNote: sfxMatch[1].trim(),
        });
        pendingOpener = false;
      }
      continue;
    }

    if (isNonShotMetaParagraph(line)) {
      flushParagraph();
      continue;
    }

    const parsedDialogue = parseScreenplayDialogueLine(line);
    if (parsedDialogue) {
      flushParagraph();
      blocks.push({
        slugline: currentSlugline,
        locationId: currentLocationId,
        isOpener: pendingOpener,
        visualText: buildDialogueVisualText(
          parsedDialogue.speaker,
          parsedDialogue.spoken,
          parsedDialogue.deliveryMode
        ),
        dialogueLine: parsedDialogue.spoken,
        speakerName: parsedDialogue.speaker,
        deliveryMode: parsedDialogue.deliveryMode,
        sfxNote: '',
      });
      pendingOpener = false;
      continue;
    }

    const standaloneCue = parseStandaloneSpeakerCue(line);
    if (standaloneCue) {
      const spokenIdx = findNextSpokenLineIndex(lines, i);
      if (spokenIdx !== -1) {
        flushParagraph();
        const spoken = stripBalancedQuotes(lines[spokenIdx].trim());
        blocks.push({
          slugline: currentSlugline,
          locationId: currentLocationId,
          isOpener: pendingOpener,
          visualText: buildDialogueVisualText(
            standaloneCue.speaker,
            spoken,
            standaloneCue.deliveryMode
          ),
          dialogueLine: spoken,
          speakerName: standaloneCue.speaker,
          deliveryMode: standaloneCue.deliveryMode,
          sfxNote: '',
        });
        pendingOpener = false;
        i = spokenIdx;
        continue;
      }
    }

    activeParagraph.push(line);
  }
  flushParagraph();

  if (
    blocks.length === 0 &&
    scriptMarkdown.trim().length > 0 &&
    !isNonShotMetaParagraph(scriptMarkdown.trim())
  ) {
    blocks.push({
      slugline: currentSlugline,
      locationId: currentLocationId,
      isOpener: true,
      visualText: scriptMarkdown.trim().slice(0, 400),
      dialogueLine: '',
      speakerName: '',
      deliveryMode: 'lip_sync',
      sfxNote: '',
    });
  }

  const cappedBlocks =
    typeof maxShots === 'number' && maxShots > 0 ? blocks.slice(0, maxShots) : blocks;

  return cappedBlocks.map((block, index) => {
    const contextText = `${block.slugline} ${block.speakerName} ${block.visualText} ${block.dialogueLine}`;
    const mentions = findMentionedAssets(contextText, worldAssets);
    const hasDialogue = block.dialogueLine.length > 0;
    const shotType = inferShotType(block.visualText, block.isOpener, hasDialogue);
    const cameraMotion = inferCameraMotion(block.visualText, shotType);
    const targetModel = pickRoutedModelForBeat({
      preferredPlatform,
      connectedCanonical,
      defaultModel,
      hasDialogue,
      deliveryMode: block.deliveryMode,
      sfxNote: block.sfxNote,
      visualText: block.visualText,
      slugline: block.slugline,
      cameraMotion,
    });

    const explicitDuration = parseExplicitShotDurationSeconds(block.visualText);
    const wordCount = block.visualText.split(/\s+/).filter(Boolean).length;
    const dialogueWords = block.dialogueLine.split(/\s+/).filter(Boolean).length;
    const estimatedDuration =
      explicitDuration !== null
        ? explicitDuration
        : hasDialogue
          ? Math.min(10, Math.max(3.5, Number((dialogueWords * 0.42 + 2.0).toFixed(1))))
          : shotType === 'establishing'
            ? 6.0
            : Math.min(8, Math.max(3.5, Number((wordCount * 0.25 + 2.5).toFixed(1))));

    return {
      shot_number: index + 1,
      scene_slugline: block.slugline,
      shot_type: shotType,
      camera_motion: cameraMotion,
      aspect_ratio: defaultAspectRatio,
      duration_seconds: estimatedDuration,
      target_model: targetModel,
      visual_prompt: block.visualText.slice(0, 1200),
      negative_prompt: 'blurry, low contrast, watermark, frame border, extra limbs',
      seed_used: null,
      sampler_cfg: null,
      dialogue_line: block.dialogueLine,
      speaker_name: block.speakerName,
      dialogue_delivery_mode: block.deliveryMode,
      sfx_ambient_note: block.sfxNote,
      first_frame_url: null,
      last_frame_url: null,
      links_from_prev_end_frame: false,
      character_asset_ids: mentions.characterIds,
      wardrobe_variant_label: null,
      location_asset_id: mentions.locationId ?? block.locationId,
      lens_asset_id: mentions.lensId ?? firstLensAsset?.id ?? null,
      human_craft_note: block.isOpener
        ? 'Authored opening scene establishing beat and framing.'
        : 'Authored screenplay beat mapped for sequential generation.',
      render_status: 'planned',
    };
  });
}

const DEPRECATED_CONTROL_TAG_RE =
  /<\/?(?:FIRST_FRAME|LAST_FRAME|IMAGE_REF_\d+)>/gi;
const SHORTHAND_IMG_RE = /(^|[^A-Za-z0-9_])@Img(\d+)\b/gi;
const SHORTHAND_VID_RE = /(^|[^A-Za-z0-9_])@Vid(\d+)\b/gi;
const SHORTHAND_AUD_RE = /(^|[^A-Za-z0-9_])@Aud(\d+)\b/gi;

function sanitizePromptControlTagsRespectingQuotes(rawText: string): string {
  if (!rawText || (!rawText.includes('<') && !rawText.includes('@'))) {
    return rawText;
  }

  let quotePrefix = '__FF_CTQ_';
  while (rawText.includes(quotePrefix)) {
    quotePrefix += '_';
  }
  const maskedQuotes: string[] = [];
  const working = rawText.replace(/"[^"]*"|“[^”]*”/g, (match) => {
    const token = `${quotePrefix}${maskedQuotes.length}__`;
    maskedQuotes.push(match);
    return token;
  });

  let anyModified = false;
  const cleanedLines = working.split('\n').map((origLine) => {
    let line = origLine;
    let tagStripped = false;
    let refNormalized = false;

    if (line.includes('<')) {
      DEPRECATED_CONTROL_TAG_RE.lastIndex = 0;
      if (DEPRECATED_CONTROL_TAG_RE.test(line)) {
        DEPRECATED_CONTROL_TAG_RE.lastIndex = 0;
        line = line.replace(DEPRECATED_CONTROL_TAG_RE, ' ');
        tagStripped = true;
      }
    }

    if (line.includes('@')) {
      const normalized = line
        .replace(SHORTHAND_IMG_RE, '$1@Image$2')
        .replace(SHORTHAND_VID_RE, '$1@Video$2')
        .replace(SHORTHAND_AUD_RE, '$1@Audio$2');
      if (normalized !== line) {
        line = normalized;
        refNormalized = true;
      }
    }

    if (!tagStripped && !refNormalized) return origLine;
    anyModified = true;
    if (!tagStripped) return line;

    return line
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\(\s*\)/g, '')
      .replace(/\[\s*\]/g, '')
      .replace(/\(\s*[,;:]+\s*/g, '(')
      .replace(/\s*[,;:]+\s*\)/g, ')')
      .replace(/[ \t]+([,.;:!?])/g, '$1')
      .replace(/(?:,[ \t]*){2,}/g, ', ')
      .replace(/(?:;[ \t]*){2,}/g, '; ')
      .replace(/([,;])[ \t]*([.!?])/g, '$2')
      .replace(/^[ \t]*[,;][ \t]*/g, '')
      .replace(/[ \t]*[,;][ \t]*$/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  });

  if (!anyModified) return rawText;
  const joined = cleanedLines.join('\n');
  if (maskedQuotes.length === 0) return joined;
  const escapedPrefix = quotePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return joined.replace(
    new RegExp(`${escapedPrefix}(\\d+)__`, 'g'),
    (_full, idxRaw: string) => maskedQuotes[Number(idxRaw)] ?? ''
  );
}

export function assembleMasterShotPrompt({
  shot,
  characters,
  location,
  lensLut,
  activeRunes,
  seriesGenres,
  motionBlueprint,
  matchedShotDna,
  tempoPacing,
  mediumTagOverride,
}: AssembleMasterPromptParams): AssembledShotPrompt {
  const parts: string[] = [];
  const baseNegativeParts: string[] = [];
  const suppressedLookTokens: string[] = [];

  const maybeCharIds = (shot as Partial<ForgeShotCard>).character_asset_ids;
  const effectiveCharacters =
    Array.isArray(maybeCharIds) && maybeCharIds.length === 0 ? [] : characters;

  if (location?.negative_prompt.trim()) {
    baseNegativeParts.push(location.negative_prompt.trim());
  }
  if (lensLut?.negative_prompt.trim()) {
    baseNegativeParts.push(lensLut.negative_prompt.trim());
  }
  if (shot.negative_prompt.trim()) {
    baseNegativeParts.push(shot.negative_prompt.trim());
  }

  const sanitizedNeg = sanitizeMergedNegativePrompt({
    baseNegatives: baseNegativeParts,
    taggedCharacters: effectiveCharacters,
    characterStateMap: shot.character_state_map,
    fallbackWardrobeLabel: shot.wardrobe_variant_label,
  });

  const hasActiveRunes = Boolean(activeRunes && activeRunes.length > 0);
  const densityMode = shot.prompt_density_mode ?? 'auto';
  const hasStartFrame = Boolean(shot.first_frame_url?.trim());
  const isCompactI2vMode =
    densityMode === 'compact_i2v' || (densityMode === 'auto' && hasStartFrame);

  let mediumTag: Exclude<OdinMediumTag, 'all'> =
    mediumTagOverride ?? 'live_action_cinema';
  let scrubbedVisualPrompt = shot.visual_prompt;
  let preSuppressTokens: string[] = [];

  // Phase 23: Beat-Role VFX envelope (strictly no-op when beat_role is 'standard' or unset).
  const shotBeatRole = (shot as Partial<ForgeShotCard>).beat_role;
  const beatRoleResult =
    shotBeatRole && shotBeatRole !== 'standard'
      ? applyBeatRoleVfxEnvelope(
          scrubbedVisualPrompt,
          shotBeatRole,
          effectiveCharacters[0]?.beat_vfx_rules_json?.[shotBeatRole] ?? null
        )
      : null;
  if (beatRoleResult) {
    scrubbedVisualPrompt = beatRoleResult.cleanedText;
    for (const tok of beatRoleResult.suppressedTokens) {
      if (!suppressedLookTokens.includes(tok)) {
        suppressedLookTokens.push(tok);
      }
    }
  }

  if (hasActiveRunes && activeRunes) {
    if (!mediumTagOverride) {
      mediumTag = detectShotMediumTag({
        visualPrompt: shot.visual_prompt,
        targetModel: shot.target_model,
        seriesGenres,
        lensPrompt: lensLut?.visual_prompt ?? null,
      });
    }
    preSuppressTokens = collectMatchingRuneSuppressTokens({
      targetEngine: shot.target_model,
      mediumTag,
      aspectRatio: shot.aspect_ratio,
      shotType: shot.shot_type,
      cameraMotion: shot.camera_motion,
      motionBlueprintSlug: shot.motion_blueprint_slug ?? motionBlueprint?.slug ?? null,
      sfxAmbientNote: shot.sfx_ambient_note,
      dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
      characterCount: effectiveCharacters.length,
      visualPrompt: shot.visual_prompt,
      activeRunes,
    });
    if (preSuppressTokens.length > 0) {
      const scrubbed = scrubSuppressedPositiveTokensRespectingQuotes(
        shot.visual_prompt,
        preSuppressTokens
      );
      scrubbedVisualPrompt = scrubbed.cleanedText;
      for (const token of scrubbed.suppressedTokens) {
        if (!suppressedLookTokens.includes(token)) {
          suppressedLookTokens.push(token);
        }
      }
      if (!mediumTagOverride && scrubbed.suppressedTokens.length > 0) {
        mediumTag = detectShotMediumTag({
          visualPrompt: scrubbedVisualPrompt,
          targetModel: shot.target_model,
          seriesGenres,
          lensPrompt: lensLut?.visual_prompt ?? null,
        });
      }
    }
  }

  scrubbedVisualPrompt = sanitizePromptControlTagsRespectingQuotes(scrubbedVisualPrompt);

  if (isCompactI2vMode) {
    const compactShot =
      scrubbedVisualPrompt !== shot.visual_prompt
        ? { ...shot, visual_prompt: scrubbedVisualPrompt }
        : shot;
    const compactPrompt = buildCompactI2vMotionPrompt({
      shot: compactShot,
      characters: effectiveCharacters,
      maxWords: 74,
      ...(preSuppressTokens.length > 0 ? { suppressPositiveTokens: preSuppressTokens } : {}),
    });
    const continuityHeader = [
      `Engine: ${shot.target_model}`,
      `AR: ${shot.aspect_ratio}`,
      'Compact I2V Motion Mode',
      effectiveCharacters.length > 0 ? `${effectiveCharacters.length} World Character(s) Locked` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    if (!hasActiveRunes) {
      return {
        positivePrompt: compactPrompt,
        negativePrompt: sanitizedNeg.sanitizedNegativePrompt,
        continuityHeader,
        strippedNegativeClauses: sanitizedNeg.strippedClauses,
        suppressedLookTokens: [],
        isCompactI2vMode: true,
        appliedRunes: [],
      };
    }

    const withRunes = applyActiveOdinRunesToShot({
      positivePrompt: compactPrompt,
      negativePrompt: sanitizedNeg.sanitizedNegativePrompt,
      targetEngine: shot.target_model,
      mediumTag,
      aspectRatio: shot.aspect_ratio,
      isCompactI2v: true,
      characters: effectiveCharacters,
      characterStateMap: shot.character_state_map,
      fallbackWardrobeLabel: shot.wardrobe_variant_label,
      shotType: shot.shot_type,
      cameraMotion: shot.camera_motion,
      motionBlueprintSlug: shot.motion_blueprint_slug ?? motionBlueprint?.slug ?? null,
      sfxAmbientNote: shot.sfx_ambient_note,
      dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
      characterCount: effectiveCharacters.length,
      visualPrompt: shot.visual_prompt,
      activeRunes,
    });

    for (const token of withRunes.suppressedTokens) {
      if (!suppressedLookTokens.includes(token)) {
        suppressedLookTokens.push(token);
      }
    }

    return {
      positivePrompt: withRunes.positivePrompt,
      negativePrompt: withRunes.negativePrompt,
      continuityHeader,
      strippedNegativeClauses: sanitizedNeg.strippedClauses,
      suppressedLookTokens,
      isCompactI2vMode: true,
      appliedRunes: withRunes.appliedRunes,
    };
  }

  const shotFraming = SHOT_TYPE_PROMPT_MAP[shot.shot_type] ?? SHOT_TYPE_PROMPT_MAP.medium;
  const cameraMove = CAMERA_MOTION_PROMPT_MAP[shot.camera_motion] ?? CAMERA_MOTION_PROMPT_MAP.static;
  parts.push(`${shotFraming}, ${cameraMove}`);

  if (shot.scene_slugline.trim()) {
    parts.push(`Setting cue: ${shot.scene_slugline.trim()}`);
  }

  for (const char of effectiveCharacters) {
    const variant = resolveCharacterVariantForShot(char, shot);
    const hasCustomAnatomyTiers = Boolean(
      char.anatomy_tiers_json &&
        (char.anatomy_tiers_json.head?.trim() ||
          char.anatomy_tiers_json.upperTorso?.trim() ||
          char.anatomy_tiers_json.fullBody?.trim())
    );
    const prunedVisual = hasCustomAnatomyTiers
      ? pruneCharacterAnatomyForFraming(char, shot.shot_type)
      : pruneCharacterPromptForFraming(
          char.visual_prompt,
          shot.shot_type,
          shot.camera_motion,
          shot.visual_prompt
        );

    const charSegments = [
      `${char.name}${char.role_tag ? ` (${char.role_tag})` : ''}`,
      prunedVisual,
      variant?.promptDelta ? `State/Wardrobe [${variant.label}]: ${variant.promptDelta.trim()}` : '',
      char.seed_lock ? `Consistency token: ${char.seed_lock.trim()}` : '',
    ].filter(Boolean);

    if (charSegments.length > 0) {
      parts.push(charSegments.join(' — '));
    }
  }

  if (location) {
    const locSegs = [
      `Location [${location.name}]`,
      location.visual_prompt.trim(),
      location.seed_lock ? `Plate seed: ${location.seed_lock.trim()}` : '',
    ].filter(Boolean);
    parts.push(locSegs.join(' — '));
  }

  const anglePresetKey = (shot as Partial<ForgeShotCard>).extreme_angle_preset;
  if (
    anglePresetKey &&
    anglePresetKey in EXTREME_ACTION_ANGLE_MAP
  ) {
    const angle = EXTREME_ACTION_ANGLE_MAP[anglePresetKey as keyof typeof EXTREME_ACTION_ANGLE_MAP];
    parts.push(`Extreme Angle (${angle.label} · ${angle.focalHint}): ${angle.framingDirective}`);
  }

  if (scrubbedVisualPrompt.trim()) {
    parts.push(`Action: ${scrubbedVisualPrompt.trim()}`);
  }

  if (beatRoleResult?.directive) {
    parts.push(`Beat Envelope: ${beatRoleResult.directive}`);
  }

  if (shot.dialogue_line?.trim()) {
    const speaker = shot.speaker_name?.trim() || effectiveCharacters[0]?.name || 'Speaker';
    const vocalCue = buildVocalDeliveryDirective({
      speaker,
      dialogueLine: shot.dialogue_line,
      mode: shot.dialogue_delivery_mode ?? 'lip_sync',
    });
    if (vocalCue) {
      parts.push(vocalCue);
    }
  }

  if (lensLut) {
    const rules = lensLut.camera_lut_rules;
    const rawLookVisual = scrubPrematureClimaxFromLook(
      lensLut.visual_prompt,
      shot.visual_prompt,
      shot.sfx_ambient_note ?? ''
    );
    const rawLight = scrubPrematureClimaxFromLook(
      rules.lightingPalette ?? '',
      shot.visual_prompt,
      shot.sfx_ambient_note ?? ''
    );
    const rawLut = scrubPrematureClimaxFromLook(
      rules.colorLut ?? '',
      shot.visual_prompt,
      shot.sfx_ambient_note ?? ''
    );
    const rawGrain = scrubPrematureClimaxFromLook(
      rules.filmGrain ?? '',
      shot.visual_prompt,
      shot.sfx_ambient_note ?? ''
    );

    for (const token of [
      ...rawLookVisual.suppressedTokens,
      ...rawLight.suppressedTokens,
      ...rawLut.suppressedTokens,
      ...rawGrain.suppressedTokens,
    ]) {
      if (!suppressedLookTokens.includes(token)) {
        suppressedLookTokens.push(token);
      }
    }

    const ruleTokens = [
      rawLookVisual.cleanedLookText,
      rules.lensStock ? `Optics: ${rules.lensStock}` : '',
      rawGrain.cleanedLookText ? `Texture: ${rawGrain.cleanedLookText}` : '',
      rawLight.cleanedLookText ? `Lighting: ${rawLight.cleanedLookText}` : '',
      rawLut.cleanedLookText ? `Grade/LUT: ${rawLut.cleanedLookText}` : '',
    ].filter(Boolean);
    if (ruleTokens.length > 0) {
      parts.push(ruleTokens.join(', '));
    }
  }

  const ratioToken =
    shot.target_model.toLowerCase().includes('midjourney')
      ? `--ar ${shot.aspect_ratio.replace('.', ':') === '2:35:1' ? '21:9' : shot.aspect_ratio}`
      : `Aspect ratio ${shot.aspect_ratio}`;

  const seedToken = shot.seed_used?.trim() ? `Seed ${shot.seed_used.trim()}` : '';
  const effectiveTempo = tempoPacing ?? shot.tempo_pacing ?? motionBlueprint?.recommendedTempo;
  if (motionBlueprint) {
    parts.push(`Motion Rig (${motionBlueprint.title}): ${motionBlueprint.trajectoryDirective}`);
    parts.push(`Live tail motion: ${motionBlueprint.secondaryPhysicsRule}`);
  }
  if (effectiveTempo && TEMPO_PACING_MAP[effectiveTempo]) {
    parts.push(`Pacing: ${TEMPO_PACING_MAP[effectiveTempo].promptModifier}`);
  }
  const topDna = matchedShotDna?.[0];
  if (topDna?.cameraBlockingRule?.trim()) {
    parts.push(`Shot DNA blocking: ${topDna.cameraBlockingRule.trim().slice(0, 160)}`);
  }
  const tailTokens = [ratioToken, seedToken].filter(Boolean);
  if (tailTokens.length > 0) {
    parts.push(tailTokens.join(' · '));
  }

  const continuityHeader = [
    `Engine: ${shot.target_model}`,
    `AR: ${shot.aspect_ratio}`,
    shot.links_from_prev_end_frame ? 'Match-Cut Bridge from Previous End-Frame' : null,
    effectiveCharacters.length > 0 ? `${effectiveCharacters.length} World Character(s) Locked` : null,
    sanitizedNeg.strippedClauses.length > 0
      ? `${sanitizedNeg.strippedClauses.length} Neg. Collision(s) Auto-Stripped`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  if (!hasActiveRunes) {
    return {
      positivePrompt: parts.filter(Boolean).join('. '),
      negativePrompt: sanitizedNeg.sanitizedNegativePrompt,
      continuityHeader,
      strippedNegativeClauses: sanitizedNeg.strippedClauses,
      suppressedLookTokens,
      isCompactI2vMode: false,
      appliedRunes: [],
    };
  }

  const withRunes = applyActiveOdinRunesToShot({
    positivePrompt: parts.filter(Boolean).join('. '),
    negativePrompt: sanitizedNeg.sanitizedNegativePrompt,
    targetEngine: shot.target_model,
    mediumTag,
    aspectRatio: shot.aspect_ratio,
    isCompactI2v: false,
    characters: effectiveCharacters,
    characterStateMap: shot.character_state_map,
    fallbackWardrobeLabel: shot.wardrobe_variant_label,
    shotType: shot.shot_type,
    cameraMotion: shot.camera_motion,
    motionBlueprintSlug: shot.motion_blueprint_slug ?? motionBlueprint?.slug ?? null,
    sfxAmbientNote: shot.sfx_ambient_note,
    dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
    characterCount: effectiveCharacters.length,
    visualPrompt: shot.visual_prompt,
    activeRunes,
  });

  for (const token of withRunes.suppressedTokens) {
    if (!suppressedLookTokens.includes(token)) {
      suppressedLookTokens.push(token);
    }
  }

  return {
    positivePrompt: withRunes.positivePrompt,
    negativePrompt: withRunes.negativePrompt,
    continuityHeader,
    strippedNegativeClauses: sanitizedNeg.strippedClauses,
    suppressedLookTokens,
    isCompactI2vMode: false,
    appliedRunes: withRunes.appliedRunes,
  };
}
