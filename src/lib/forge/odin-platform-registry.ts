import {
  applyActiveOdinRunesToShot,
  collectMatchingRuneSuppressTokens,
  detectShotMediumTag,
  scrubSuppressedPositiveTokensRespectingQuotes,
  type OdinKnowledgeRune,
  type OdinMediumTag,
} from '@/lib/forge/odin-directory-guardrails';
import {
  buildCompactI2vMotionPrompt,
  buildVocalDeliveryDirective,
  pruneCharacterPromptForFraming,
  resolveCharacterVariantForShot,
  sanitizeMergedNegativePrompt,
  scrubPrematureClimaxFromLook,
} from '@/lib/forge/odin-semantic-linter';
import type {
  ForgeDialogueDeliveryMode,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  EconomyTierOverride,
  EconomyWaterfallEvaluation,
  HiggsfieldOpticalPackage,
  NidavellirPassType,
  OdinCostEstimationOptions,
  OdinDialectPacket,
  OdinPlatformSlug,
  OdinPlatformSpec,
  OdinResolutionTier,
  OdinShotPlatformRecommendation,
} from '@/lib/types/phase6-odin-bridge.types';

const NEGATED_EXCLUSION_SPAN_RE =
  /\b(?:avoid|negative(?:\s+prompt)?|exclude|excluding|without|zero|no|not|never|do\s+not|don['’]t|cannot|can['’]t|instead\s+of|rather\s+than|deprecated|blocked|disabled)\b(?!-)[^.;\n]*/gi;
const DEPRECATED_CONTROL_TAG_RE =
  /<\/?(?:FIRST_FRAME|LAST_FRAME|IMAGE_REF_\d+)>/gi;
const SHORTHAND_IMG_RE = /(^|[^A-Za-z0-9_])@Img(\d+)\b/gi;
const SHORTHAND_VID_RE = /(^|[^A-Za-z0-9_])@Vid(\d+)\b/gi;
const SHORTHAND_AUD_RE = /(^|[^A-Za-z0-9_])@Aud(\d+)\b/gi;
const AUDIO_REF_CUE_RE = /@aud(?:io)?\d+\b/i;
const FOCAL_LENGTH_RE =
  /\b(?:1[2-9]|[2-9]\d|1\d{2}|200)\s*mm(?:\s*[–-]\s*(?:1[2-9]|[2-9]\d|1\d{2}|200)\s*mm)?\b(?!\s+(?:film|reversal|archival|photochemical|stock|celluloid|newsreel|grain|negative|print))/i;
const APERTURE_COMPOUND_RE =
  /\bf\s*\/\s*\d+(?:\.\d+)?\s*\(\s*T\s*\d+(?:\.\d+)?(?:\s+(?:cinema\s+)?lock)?\s*\)/i;
const APERTURE_SIMPLE_RE =
  /\b(?:deep[- ]focus\s+)?(?:T\s*(?:\d+\.\d+|(?:4|8|11|16|22)\b)|f\s*\/\s*\d+(?:\.\d+)?)/i;
const OPTICAL_STOCK_RE =
  /\b(?:(?:vintage\s+)?cel\s+layout|(?:16|35|65|70)\s*mm\s+(?:archival\s+)?(?:reversal|photochemical|film(?:\s+stock)?|celluloid|negative)|anamorphic(?:\s+(?:prime|lens|glass|scope))?|spherical(?:\s+(?:prime|lens|glass))?|digital\s+cinema\s+sensor|large[- ]format\s+(?:sensor|digital)|super\s+35|macro\s+telephoto|prime\s+lens|telephoto\s+compression|vintage\s+glass|cooke\s+\w+|panavision\s+\w+|arri\s+\w+)\b/i;
const ALEPH_SURGICAL_PROMPT_RE =
  /\b(?:aleph|v2v|surgical(?:\s+edit)?|in[- ]place(?:\s+refine)?|re[- ]angle|relight|object\s+replace|restore\s+(?:\w+\s+){0,2}(?:frame|plate|detail|lighting|film|signage|logo|prop)|remove\s+(?:\w+\s+){0,2}(?:object|cone|prop|logo|reflection|wire|rig|sign|cable|boom|mic|shadow|artifact|dust|scratch|blemish))\b/i;
const RUNWAY_BAD_BONES_BLOCK_RE =
  /\b(?:bad\s+bones?|broken\s+bones?|early\s+rig\s+collapse|(?:five[- ]finger\s+)?hand[- ]?grip\s+morph)\b/i;
const RUNWAY_RESHOOT_GEN45_RE =
  /\b(?:reshoot|gen[- ]?4\.5\b|stage\s*a\b|regenerate|do\s+not\s+(?:use\s+)?aleph|block(?:s|ed|ing)?\s+(?:[a-z0-9-]+\s+){0,2}aleph|no\s+aleph)\b/i;
const ABBREV_END_RE =
  /\b(?:Dr|Mr|Mrs|Ms|Prof|St|Mt|Lt|Capt|Sgt|Gen|No|Jr|Sr|vs|e\.g|i\.e|etc)\.$/i;
const PROTECTED_NUMERIC_DOT_RE =
  /(?:(?:f\/\d+|T\d+)\.\d*|\d+\.\d+(?:[dD]|:\d+)?)$/i;
const FOCAL_STEP_DELIMITER_RE = /\s*(?:->|→|\/|\||,|;|\bthen\b)\s*/i;
const DUP_SFX_PREFIX_RE = /^(?:sfx\s*:\s*)+/i;
const INLINE_DUP_SFX_RE = /\bSFX:\s*(?:SFX:\s*)+/gi;
const BARE_SFX_TAIL_RE = /(?:^|\n|\s+)SFX[.:]?\s*$/i;
const DANGLING_CLAUSE_WORD_RE =
  /\s+\b(?:a|an|the|and|or|of|on|in|to|for|with|from|into|at|by|while|under|without)\b$/i;

function isProtectedPeriodBreak(beforeIncludingDot: string): boolean {
  if (ABBREV_END_RE.test(beforeIncludingDot)) return true;
  if (PROTECTED_NUMERIC_DOT_RE.test(beforeIncludingDot.slice(0, -1))) return true;
  return false;
}

function evaluateRunwayAlephFlag(input: {
  targetModelLower: string;
  rawVisual: string;
  rawCraftNote: string;
}): boolean {
  const visualNoNeg = stripExclusionSpans(input.rawVisual);
  const craftNoNeg = stripExclusionSpans(input.rawCraftNote);
  const rawFull = `${input.targetModelLower} ${input.rawVisual} ${input.rawCraftNote}`;
  const blocked =
    /\b(?:do\s+not\s+(?:use\s+)?aleph|block(?:s|ed|ing)?\s+(?:[a-z0-9-]+\s+){0,2}aleph|no\s+aleph|aleph\s+blocked)\b/i.test(
      rawFull
    ) ||
    (RUNWAY_BAD_BONES_BLOCK_RE.test(rawFull) &&
      RUNWAY_RESHOOT_GEN45_RE.test(rawFull));
  if (blocked) return false;
  const explicitAlephTarget = /\baleph\b/i.test(input.targetModelLower);
  const explicitGen45Only =
    /\bgen[- ]?4\.5\b/i.test(input.targetModelLower) &&
    !/\baleph\b/i.test(input.targetModelLower);
  const positiveBlob = `${input.targetModelLower} ${visualNoNeg} ${craftNoNeg}`;
  if (
    explicitGen45Only &&
    !ALEPH_SURGICAL_PROMPT_RE.test(visualNoNeg) &&
    !ALEPH_SURGICAL_PROMPT_RE.test(craftNoNeg)
  ) {
    return false;
  }
  return explicitAlephTarget || ALEPH_SURGICAL_PROMPT_RE.test(positiveBlob);
}

function evaluateLumaFlags(rawText: string): {
  lumaHdrMode: 'sdr' | 'hdr' | 'hdr_exr';
  loopLocked: boolean;
} {
  const lower = rawText.toLowerCase();
  const hasExplicitLoopOff =
    /\bloop\s*[:=]?\s*false\b|\bno\s+loop\b|\bnon[- ]looping\b|\blinear\s+cut[- ]through\b/i.test(
      lower
    );
  const hasExplicitExrOff =
    /\bexr(?:_export)?\s*[:=]?\s*false\b|\bno\s+exr\b|\bnon[- ]exr\b|\bdisable\s+exr\b|\bwithout\s+exr\b/i.test(
      lower
    );
  const hasExplicitHdrOff =
    /\bhdr(?:10)?\s*[:=]?\s*false\b|\bno\s+hdr(?:10)?\b|\bnon[- ]hdr(?:10)?\b|\bdisable\s+hdr(?:10)?\b|\bwithout\s+hdr(?:10)?\b|\bsdr\s+only\b|\brec\.?709\s+only\b/i.test(
      lower
    );
  const positiveOnly = lower
    .replace(
      /\b(?:loop|hdr(?:10)?|exr(?:_export)?)\s*[:=]?\s*false\b|\b(?:no|non[- ]?|disable|without)\s+(?:loop(?:ing)?|hdr(?:10)?|exr)\b|\blinear\s+cut[- ]through\b|\bsdr\s+only\b|\brec\.?709\s+only\b/gi,
      ' '
    )
    .replace(NEGATED_EXCLUSION_SPAN_RE, ' ');
  const loopLocked = !hasExplicitLoopOff && /\bloop(?:ed|ing)?\b/i.test(positiveOnly);
  const exrEnabled =
    !hasExplicitExrOff && /\bexr\b|\baces\s*2065[- ]?1\b/i.test(positiveOnly);
  const hdrEnabled =
    exrEnabled || (!hasExplicitHdrOff && /\bhdr(?:10)?\b/i.test(positiveOnly));
  return {
    lumaHdrMode: exrEnabled ? 'hdr_exr' : hdrEnabled ? 'hdr' : 'sdr',
    loopLocked,
  };
}

function computeKlingDialectBeatDurations(
  durationSeconds: number,
  hintText: string
): number[] {
  const explicitGridMatch = /\b([2-6])\s*[x×]\s*([3-6])\s*s\b/i.exec(hintText);
  if (explicitGridMatch) {
    const reqCount = Number(explicitGridMatch[1]);
    const reqPerBeat = Number(explicitGridMatch[2]);
    if (reqCount * reqPerBeat === durationSeconds) {
      return Array.from({ length: reqCount }, () => reqPerBeat);
    }
    if (durationSeconds >= reqCount * 3) {
      const base = Math.floor(durationSeconds / reqCount);
      const rem = durationSeconds % reqCount;
      return Array.from({ length: reqCount }, (_, idx) => base + (idx < rem ? 1 : 0));
    }
  }
  if (durationSeconds >= 16) {
    const count = durationSeconds >= 24 ? Math.min(6, Math.round(durationSeconds / 5)) : 4;
    const clampedCount = Math.min(count, Math.floor(durationSeconds / 3));
    const base = Math.floor(durationSeconds / clampedCount);
    const rem = durationSeconds % clampedCount;
    return Array.from({ length: clampedCount }, (_, idx) => base + (idx < rem ? 1 : 0));
  }
  if (durationSeconds >= 15) return [4, 4, 4, 3];
  if (durationSeconds >= 9) {
    const base = Math.floor(durationSeconds / 3);
    const rem = durationSeconds % 3;
    return [base + (rem > 0 ? 1 : 0), base + (rem > 1 ? 1 : 0), base];
  }
  if (durationSeconds >= 6) {
    const first = Math.ceil(durationSeconds / 2);
    return [first, durationSeconds - first];
  }
  return [durationSeconds];
}

function pickSteppedFocalLength(
  text: string,
  shotType: ForgeShotCard['shot_type']
): string | null {
  if (!text) return null;
  const globalRe = new RegExp(FOCAL_LENGTH_RE.source, 'gi');
  const matches = Array.from(text.matchAll(globalRe));
  if (matches.length === 0) return null;
  if (matches.length === 1) {
    return matches[0][0].replace(/\s+/g, ' ').trim();
  }
  // Check if multiple focal tokens form a progression (e.g. "35mm -> 50mm -> 75mm" or "35mm / 50mm / 75mm").
  const betweenFirstTwo = text.slice(
    (matches[0].index ?? 0) + matches[0][0].length,
    matches[1].index ?? 0
  );
  if (!FOCAL_STEP_DELIMITER_RE.test(betweenFirstTwo)) {
    return matches[0][0].replace(/\s+/g, ' ').trim();
  }
  const byMm = new Map<number, string>();
  for (const m of matches) {
    const label = m[0].replace(/\s+/g, ' ').trim();
    const numMatch = /\d+/.exec(label);
    const mm = numMatch ? Number(numMatch[0]) : 0;
    if (mm > 0 && !byMm.has(mm)) {
      byMm.set(mm, label);
    }
  }
  const ordered = Array.from(byMm.entries())
    .sort((a, b) => a[0] - b[0])
    .map((entry) => entry[1]);
  if (ordered.length === 0) return null;
  if (ordered.length === 1) return ordered[0];
  if (shotType === 'establishing' || shotType === 'wide') {
    return ordered[0];
  }
  if (
    shotType === 'close_up' ||
    shotType === 'extreme_close_up' ||
    shotType === 'insert'
  ) {
    return ordered[ordered.length - 1];
  }
  return ordered[Math.floor((ordered.length - 1) / 2)];
}

function stripExclusionSpans(text: string): string {
  if (!text) return '';
  return text.replace(NEGATED_EXCLUSION_SPAN_RE, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeShorthandRefTags(text: string): string {
  if (!text) return '';
  if (!text.includes('@')) return text;
  return text
    .replace(SHORTHAND_IMG_RE, '$1@Image$2')
    .replace(SHORTHAND_VID_RE, '$1@Video$2')
    .replace(SHORTHAND_AUD_RE, '$1@Audio$2');
}

function stripDeprecatedControlTags(text: string): string {
  if (!text || !text.includes('<')) return text;
  return text
    .replace(DEPRECATED_CONTROL_TAG_RE, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function cleanSfxClause(raw: string): string {
  const trimmed = raw.trim().replace(DUP_SFX_PREFIX_RE, '').trim();
  if (!trimmed || /^sfx[.:]?$/i.test(trimmed)) return '';
  return trimmed;
}

function clampSentenceClean(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  let cut = -1;
  for (let i = slice.length - 1; i >= Math.floor(maxChars * 0.45); i -= 1) {
    const ch = slice[i];
    if ((ch === '.' || ch === ';' || ch === '!' || ch === '?' || ch === '\n') && (i === slice.length - 1 || /\s/.test(slice[i + 1]))) {
      if (ch === '.' && isProtectedPeriodBreak(slice.slice(0, i + 1))) continue;
      cut = ch === '\n' ? i : i + 1;
      break;
    }
  }
  if (cut === -1) {
    cut = slice.lastIndexOf(' ');
  }
  let result = (cut > 0 ? slice.slice(0, cut) : slice).trim();
  result = result.replace(/[,;:—–-]+$/, '').trim();
  while (DANGLING_CLAUSE_WORD_RE.test(result)) {
    result = result.replace(DANGLING_CLAUSE_WORD_RE, '').replace(/[,;:—–-]+$/, '').trim();
  }
  const quoteCount = (result.match(/"/g) ?? []).length;
  if (quoteCount % 2 === 1) {
    result = `${result}"`;
  }
  return result;
}

function cleanDialectOutputArtifacts(text: string): string {
  let out = normalizeShorthandRefTags(stripDeprecatedControlTags(text));
  if (out.includes('SFX:') || out.includes('sfx:')) {
    out = out.replace(INLINE_DUP_SFX_RE, 'SFX: ');
  }
  out = out.replace(BARE_SFX_TAIL_RE, '').trim();
  // Strip an unclosed trailing bracket fragment (keep complete [Odin Rune — ...: ...] tags untouched).
  const lastOpen = out.lastIndexOf('[');
  const lastClose = out.lastIndexOf(']');
  if (lastOpen > lastClose) {
    const tail = out.slice(lastOpen);
    if (!tail.includes('\n')) {
      out = out.slice(0, lastOpen).trimEnd();
    }
  }
  return out;
}

function inferResolutionFromHint(hint: string): OdinResolutionTier | undefined {
  if (!hint) return undefined;
  if (/\b4k\b/i.test(hint)) return '4k';
  if (/\b1080p\b/i.test(hint)) return '1080p';
  if (/\b720p\b/i.test(hint)) return '720p';
  if (/\b480p\b/i.test(hint)) return '480p';
  if (/\b360p\b/i.test(hint)) return '360p';
  return undefined;
}

export const ODIN_PLATFORM_SPECS: Record<OdinPlatformSlug, OdinPlatformSpec> = {
  seedance: {
    slug: 'seedance',
    displayName: 'ByteDance Seedance',
    targetModelLabel: 'Seedance',
    shortTagline: '2D/2.5D Anime, Kinetic Action & Multi-Beat Motion',
    strengths: [
      'Fluid multi-beat choreography & kinetic action pacing',
      'Stylized 2D, 2.5D cel, painterly & anime visual locks',
      'Pro/Lite tiers with camera-fixed or dynamic motion + I2V',
    ],
    maxDurationSeconds: 30,
    supportedAspectRatios: ['16:9', '9:16', '4:3', '1:1', '2.35:1'],
    supportsNativeDialogueAudio: true,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'seedance',
    byokProviderSlug: 'fal_ai',
    typicalUsdPerSecond: 0.05,
  },
  kling: {
    slug: 'kling',
    displayName: 'Kling AI',
    targetModelLabel: 'Kling',
    shortTagline: 'Multi-Element & Long-Take Motion',
    strengths: [
      '@Element / @Image character consistency',
      'Extended fluid action takes up to 10–15s',
      'First/Last frame trajectory bridging',
    ],
    maxDurationSeconds: 15,
    supportedAspectRatios: ['16:9', '9:16', '1:1', '4:3', '2.35:1'],
    supportsNativeDialogueAudio: true,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'kling',
    byokProviderSlug: 'fal_ai',
    typicalUsdPerSecond: 0.07,
  },
  higgsfield: {
    slug: 'higgsfield',
    displayName: 'Higgsfield Cinema Studio',
    targetModelLabel: 'Higgsfield',
    shortTagline: 'Physical Camera Rig, Lens & Aperture',
    strengths: [
      'Explicit focal length, aperture & optical stock separation',
      'Orbital dolly, crane-up & whip-pan camera choreography',
      'High tactile film lighting discipline',
    ],
    maxDurationSeconds: 10,
    supportedAspectRatios: ['2.35:1', '16:9', '9:16', '4:3'],
    supportsNativeDialogueAudio: true,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'higgsfield',
    byokProviderSlug: 'higgsfield',
    typicalUsdPerSecond: 0.09,
  },
  veo: {
    slug: 'veo',
    displayName: 'Google Veo / Flow',
    targetModelLabel: 'Veo',
    shortTagline: 'Veo 3.1 Native Dialogue, SFX & Foley',
    strengths: [
      'Quoted lip-synced dialogue in native generation',
      'Synchronized foley, ambience & score beds',
      'Ingredients & first/last frame transitions in Flow',
    ],
    maxDurationSeconds: 8,
    supportedAspectRatios: ['16:9', '9:16'],
    supportsNativeDialogueAudio: true,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'veo',
    byokProviderSlug: 'gemini_veo',
    typicalUsdPerSecond: 0.12,
  },
  runway: {
    slug: 'runway',
    displayName: 'Runway Gen-4.5',
    targetModelLabel: 'Runway',
    shortTagline: 'Performance Acting & Video Restyle',
    strengths: [
      'Nuanced subtle facial acting & micro-expressions',
      'Act-One & video-to-video restyling passes',
      'Clean photographic coherence',
    ],
    maxDurationSeconds: 10,
    supportedAspectRatios: ['16:9', '9:16', '2.35:1', '4:3', '1:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'runway',
    byokProviderSlug: 'runway',
    typicalUsdPerSecond: 0.08,
  },
  luma: {
    slug: 'luma',
    displayName: 'Luma Dream Machine',
    targetModelLabel: 'Luma',
    shortTagline: 'Start/End Keyframe Match-Cut Morphing',
    strengths: [
      'Smooth Ray start-to-end keyframe interpolation',
      'Natural physics continuity across match-cuts',
      'Fast iterative look exploration',
    ],
    maxDurationSeconds: 9,
    supportedAspectRatios: ['16:9', '9:16', '4:3', '1:1', '2.35:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: false,
    affiliateToolSlug: 'luma',
    byokProviderSlug: 'fal_ai',
    typicalUsdPerSecond: 0.06,
  },
  hailuo: {
    slug: 'hailuo',
    displayName: 'Hailuo & Wan',
    targetModelLabel: 'Hailuo / Wan',
    shortTagline: 'Expressive Motion & Stylized Value Drafts',
    strengths: [
      'Fast pre-vis motion blocking & physics energy',
      'Low per-second draft cost via fal.ai Multi-Engine Hub',
      'Expressive atmospheric movement before hero passes',
    ],
    maxDurationSeconds: 10,
    supportedAspectRatios: ['16:9', '9:16', '1:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: false,
    supportsMultiCharacterRefs: false,
    affiliateToolSlug: 'hailuo',
    byokProviderSlug: 'fal_ai',
    typicalUsdPerSecond: 0.045,
  },
  comfyui: {
    slug: 'comfyui',
    displayName: 'ComfyUI / Flux Local',
    targetModelLabel: 'ComfyUI / Flux',
    shortTagline: 'Custom LoRAs, ControlNet & Seed Locks',
    strengths: [
      'Exact LoRA weights, ControlNet depth & IP-Adapter locks',
      'Zero marginal cloud cost on local GPU workflows',
      'Deterministic seed/CFG metadata stamped into PNG',
    ],
    maxDurationSeconds: 12,
    supportedAspectRatios: ['16:9', '2.35:1', '4:3', '9:16', '1:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: false,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'comfyui',
    byokProviderSlug: null,
    typicalUsdPerSecond: 0.0,
  },
  elevenlabs: {
    slug: 'elevenlabs',
    displayName: 'ElevenLabs Soundstage',
    targetModelLabel: 'ElevenLabs',
    shortTagline: 'Voice ADR, Narration & Foley Stems',
    strengths: [
      'Character voice clones with emotional direction tags',
      'Crisp foley stems & ambient bed separation',
      'Zero audio drift across multi-take video cuts',
    ],
    maxDurationSeconds: 60,
    supportedAspectRatios: ['16:9', '2.35:1', '4:3', '9:16', '1:1'],
    supportsNativeDialogueAudio: true,
    supportsCameraRigControls: false,
    supportsMultiCharacterRefs: false,
    affiliateToolSlug: 'elevenlabs',
    byokProviderSlug: null,
    typicalUsdPerSecond: 0.02,
  },
};

export const ODIN_PLATFORM_LIST: OdinPlatformSpec[] = [
  ODIN_PLATFORM_SPECS.seedance,
  ODIN_PLATFORM_SPECS.kling,
  ODIN_PLATFORM_SPECS.higgsfield,
  ODIN_PLATFORM_SPECS.veo,
  ODIN_PLATFORM_SPECS.runway,
  ODIN_PLATFORM_SPECS.luma,
  ODIN_PLATFORM_SPECS.hailuo,
  ODIN_PLATFORM_SPECS.comfyui,
  ODIN_PLATFORM_SPECS.elevenlabs,
];

export function normalizeTargetModelToPlatformSlug(
  targetModel: string | null | undefined
): OdinPlatformSlug {
  const lower = (targetModel ?? '').toLowerCase();
  if (
    lower.includes('seedance') ||
    lower.includes('bytedance') ||
    lower.includes('byteplus') ||
    lower.includes('jimeng')
  ) {
    return 'seedance';
  }
  if (lower.includes('hailuo') || lower.includes('minimax') || lower.includes('wan')) {
    return 'hailuo';
  }
  if (lower.includes('higgs')) return 'higgsfield';
  if (lower.includes('veo') || lower.includes('flow') || lower.includes('gemini')) {
    return 'veo';
  }
  if (lower.includes('runway')) return 'runway';
  if (lower.includes('luma') || lower.includes('ray')) return 'luma';
  if (lower.includes('comfy') || lower.includes('flux') || lower.includes('lora')) {
    return 'comfyui';
  }
  if (lower.includes('eleven')) return 'elevenlabs';
  return 'kling';
}

export function platformSlugToTargetModelLabel(slug: OdinPlatformSlug): string {
  return ODIN_PLATFORM_SPECS[slug].targetModelLabel;
}

export function estimateShotCostForPlatform(
  platform: OdinPlatformSlug,
  durationSeconds: number,
  options?: OdinCostEstimationOptions
): number {
  const safeDuration =
    Number.isFinite(durationSeconds) && durationSeconds > 0
      ? durationSeconds
      : 5;
  const modelHint = (options?.targetModelHint ?? '').toLowerCase();
  const rawPromptHint = (options?.visualPromptHint ?? '').toLowerCase();
  const rawCraftHint = (options?.humanCraftNoteHint ?? '').toLowerCase();
  const promptHint = stripExclusionSpans(rawPromptHint);
  const craftHint = stripExclusionSpans(rawCraftHint);
  const combinedHint = `${modelHint} ${promptHint} ${craftHint}`.trim();
  const rawCombinedHint = `${modelHint} ${rawPromptHint} ${rawCraftHint}`.trim();
  const inferredResolution =
    options?.resolutionTier ??
    inferResolutionFromHint(modelHint) ??
    inferResolutionFromHint(craftHint) ??
    inferResolutionFromHint(promptHint);
  const isLiteOrFlash = /\b(?:lite|flash)\b/i.test(modelHint);
  const isAlephSurgical =
    options?.runwayAlephSurgical ??
    (platform === 'runway'
      ? evaluateRunwayAlephFlag({
          targetModelLower: modelHint,
          rawVisual: rawPromptHint,
          rawCraftNote: rawCraftHint,
        })
      : /\baleph\b/i.test(modelHint));
  const lumaHdrMode =
    options?.lumaHdrMode ?? evaluateLumaFlags(rawCombinedHint).lumaHdrMode;
  const lyriaAddUsd = options?.includeLyriaCueUsd === true ? 0.1 : 0;

  let rate = ODIN_PLATFORM_SPECS[platform].typicalUsdPerSecond;
  const useWaterfall = Boolean(
    (options as (OdinCostEstimationOptions & { economyWaterfall?: boolean }) | undefined)
      ?.economyWaterfall
  );
  if (useWaterfall && platform === 'veo') {
    rate = inferredResolution === '360p' ? 0.023 : inferredResolution === '1080p' ? 0.05 : 0.03;
    return Number((rate * safeDuration + lyriaAddUsd).toFixed(2));
  }
  if (useWaterfall && platform === 'seedance') {
    rate = inferredResolution === '1080p' ? 0.07 : 0.035;
    return Number((rate * safeDuration + lyriaAddUsd).toFixed(2));
  }
  if (useWaterfall && platform === 'kling') {
    rate = inferredResolution === '480p' ? 0.035 : 0.07;
    return Number((rate * safeDuration + lyriaAddUsd).toFixed(2));
  }
  if (platform === 'veo') {
    if (
      inferredResolution === '360p' ||
      (options?.isDraftScout === true && /\b(?:omni|flash)\b/i.test(combinedHint))
    ) {
      rate = 0.0225;
    } else if (inferredResolution === '720p' || /\blite\b/i.test(combinedHint)) {
      rate = 0.06;
    } else if (inferredResolution === '4k') {
      rate = 0.24;
    } else {
      rate = 0.12;
    }
  } else if (platform === 'seedance') {
    if (
      inferredResolution === '480p' ||
      (options?.isDraftScout === true && !/\b(?:2\.6|flash)\b/i.test(modelHint))
    ) {
      rate = 0.025;
    } else if (inferredResolution === '720p' || isLiteOrFlash) {
      rate = 0.035;
    } else {
      rate = 0.05;
    }
  } else if (platform === 'kling') {
    if (inferredResolution === '480p' || options?.isDraftScout === true) {
      rate = 0.035;
    } else if (inferredResolution === '720p') {
      rate = 0.05;
    } else {
      rate = 0.07;
    }
  } else if (platform === 'runway') {
    if (isAlephSurgical) {
      rate = 0.28;
    } else if (inferredResolution === '480p' || options?.isDraftScout === true) {
      rate = 0.05;
    } else {
      rate = 0.08;
    }
  } else if (platform === 'luma') {
    if (lumaHdrMode === 'hdr_exr') {
      rate = 0.18;
    } else if (lumaHdrMode === 'hdr') {
      rate = 0.12;
    } else {
      rate = 0.06;
    }
  } else if (platform === 'higgsfield') {
    if (inferredResolution === '480p' || options?.isDraftScout === true) {
      rate = 0.045;
    } else if (inferredResolution === '720p') {
      rate = 0.065;
    } else {
      rate = 0.09;
    }
  } else if (platform === 'hailuo') {
    rate = 0.045;
  } else if (platform === 'comfyui') {
    rate = 0.0;
  } else if (platform === 'elevenlabs') {
    rate = 0.02;
  }

  return Number((rate * safeDuration + lyriaAddUsd).toFixed(2));
}

export function rankAllPlatformsForShot(
  shot: Pick<
    ForgeShotCard,
    | 'id'
    | 'shot_number'
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'duration_seconds'
    | 'target_model'
    | 'visual_prompt'
    | 'dialogue_line'
    | 'sfx_ambient_note'
    | 'first_frame_url'
    | 'last_frame_url'
    | 'links_from_prev_end_frame'
    | 'character_asset_ids'
  >,
  characters: ForgeWorldAsset[],
  location?: ForgeWorldAsset | null,
  lensLut?: ForgeWorldAsset | null
): Array<{
  platform: OdinPlatformSlug;
  score: number;
  shortReason: string;
  rationale: string;
}> {
  const hasDialogue = shot.dialogue_line.trim().length > 0;
  const hasSfx = shot.sfx_ambient_note.trim().length > 0;
  const hasDynamicRig =
    shot.camera_motion === 'tracking_dolly' ||
    shot.camera_motion === 'crane_up' ||
    shot.camera_motion === 'whip_pan' ||
    shot.camera_motion === 'slow_push_in' ||
    shot.camera_motion === 'pull_back';
  const hasAnamorphicOptics =
    Boolean(lensLut?.camera_lut_rules?.lensStock) ||
    shot.aspect_ratio === '2.35:1';
  const hasBothKeyframes = Boolean(
    shot.first_frame_url && shot.last_frame_url
  );
  const hasLora = characters.some((c) => Boolean(c.lora_hash?.trim())) ||
    Boolean(location?.lora_hash?.trim());
  const duration = Number(shot.duration_seconds) || 5;

  const scores: Record<OdinPlatformSlug, { score: number; reason: string; rationale: string }> = {
    seedance: {
      score: 54,
      reason: 'Multi-Beat Motion',
      rationale: 'Balanced stylized fidelity, kinetic pacing, and flexible Pro/Lite I2V motion control.',
    },
    veo: {
      score: 52,
      reason: 'Native Audio Ready',
      rationale: 'Supports native synchronized audio and atmospheric foley cues.',
    },
    higgsfield: {
      score: 54,
      reason: 'Cinema Optics Rig',
      rationale: 'Separates lens stock, aperture, lighting, and physical camera move cleanly.',
    },
    kling: {
      score: 56,
      reason: 'Multi-Element Lock',
      rationale: 'Reliable character @Element tagging and extended smooth motion beats.',
    },
    runway: {
      score: 50,
      reason: 'Nuanced Performance',
      rationale: 'Strong close-up facial subtlety and director motion coherence.',
    },
    luma: {
      score: 48,
      reason: 'Keyframe Bridge',
      rationale: 'Clean start/end keyframe interpolation across shot transitions.',
    },
    hailuo: {
      score: 44,
      reason: 'Fast Pre-Vis Motion',
      rationale: 'Cost-effective expressive motion drafts via fal.ai Multi-Engine Hub.',
    },
    comfyui: {
      score: 40,
      reason: 'Custom LoRA Control',
      rationale: 'Honors custom checkpoints, LoRA weights, and deterministic seed locks.',
    },
    elevenlabs: {
      score: 25,
      reason: 'ADR & Foley Stem',
      rationale: 'Dedicated voice narration, dialogue ADR, and atmospheric foley stem.',
    },
  };

  const promptLower = shot.visual_prompt.toLowerCase();
  const isStylizedOr2d =
    /\b(2d|2\.5d|anime|cel[- ]shad|painterly|illustrated|illustration|storyboard|graphic novel|manga|watercolor|inked)\b/i.test(
      promptLower
    );
  const isKineticAction =
    /\b(fight|chase|sprint|leap|sword|combat|explode|explosion|acrobat|parkour|battle|kinetic|multi[- ]beat|dodge|dash|strike|duel|stunt)\b/i.test(
      promptLower
    );
  const hasAudioRef =
    AUDIO_REF_CUE_RE.test(shot.visual_prompt) ||
    Boolean((shot as Partial<ForgeShotCard>).override_dialogue_audio_url?.trim());
  const isMultiRef = characters.length >= 2;
  if (isStylizedOr2d) {
    scores.seedance.score += 34;
    scores.seedance.reason = '2D/2.5D Style Lock';
    scores.seedance.rationale =
      'Stylized 2D/2.5D, anime, or painterly visual direction plays directly to Seedance motion aesthetics.';
  }
  if (isKineticAction || shot.camera_motion === 'whip_pan') {
    scores.seedance.score += 30;
    if (!isStylizedOr2d) {
      scores.seedance.reason = 'Kinetic Action Flow';
      scores.seedance.rationale =
        'High-energy action choreography and multi-beat camera momentum excel on ByteDance Seedance.';
    }
  }
  if (hasDialogue && hasAudioRef && (isStylizedOr2d || isMultiRef)) {
    scores.seedance.score += 18;
    if (!isStylizedOr2d && !isKineticAction) {
      scores.seedance.reason = 'Audio-Ref Multi-Cast';
      scores.seedance.rationale =
        'Native spoken dialogue paired with @Audio reference stems and multi-ref assets excels on Seedance.';
    }
  }
  if (duration > 10 && isStylizedOr2d) {
    scores.seedance.score += 24;
    scores.seedance.reason = 'Extended Stylized Take';
    scores.seedance.rationale =
      `Extended ${duration}s stylized take stays coherent inside Seedance 30s multi-ref generation.`;
  } else if (duration > 10 && isMultiRef && !hasLora) {
    scores.seedance.score += 14;
  }

  if (hasDialogue && hasSfx) {
    scores.veo.score += 42;
    scores.veo.reason = 'Native Dialogue';
    scores.veo.rationale =
      'Shot combines spoken dialogue and ambient SFX, making Veo 3.1 native audio-visual sync ideal.';
  } else if (hasDialogue) {
    scores.veo.score += 34;
    scores.veo.reason = 'Spoken Lip-Sync';
    scores.veo.rationale =
      'Spoken dialogue line benefits directly from Veo 3.1 native quoted speech generation.';
  } else if (hasSfx && !hasDynamicRig) {
    scores.veo.score += 20;
    scores.veo.reason = 'Synchronized Foley';
  }

  if (
    shot.camera_motion === 'tracking_dolly' ||
    shot.camera_motion === 'crane_up' ||
    shot.camera_motion === 'whip_pan'
  ) {
    scores.higgsfield.score += 34;
    scores.higgsfield.reason = 'Rig Orbit & Move';
    scores.higgsfield.rationale =
      'Dynamic rig choreography pairs best with Higgsfield Cinema Studio focal/motion rig controls.';
  } else if (hasDynamicRig && hasAnamorphicOptics) {
    scores.higgsfield.score += 28;
    scores.higgsfield.reason = 'Anamorphic Optics';
    scores.higgsfield.rationale =
      'Anamorphic / Virtual Lens rules translate into dedicated Higgsfield camera & lighting fields.';
  } else if (lensLut) {
    scores.higgsfield.score += 14;
  }

  if (duration >= 10) {
    scores.kling.score += 32;
    scores.kling.reason = 'Long Take Flow';
    scores.kling.rationale =
      `Extended ${duration}s take exceeds short-clip caps and leverages Kling long-duration coherence.`;
  }
  if (characters.length >= 2) {
    scores.kling.score += 22;
    scores.kling.reason = 'Multi-Element Cast';
    scores.kling.rationale =
      `${characters.length} World Vault characters map cleanly to Kling @Element1..N continuity anchors.`;
  } else if (characters.length === 1 && !hasDialogue && !hasDynamicRig) {
    scores.kling.score += 16;
  }

  if (hasLora) {
    scores.comfyui.score += 42;
    scores.comfyui.reason = 'LoRA Hash Locked';
    scores.comfyui.rationale =
      'Tagged asset carries a custom LoRA hash suited for deterministic ComfyUI/Flux node graphs.';
  }

  if (hasBothKeyframes || shot.links_from_prev_end_frame) {
    scores.luma.score += 28;
    scores.luma.reason = 'Start/End Morph';
    scores.luma.rationale =
      'Dual frame anchors / match-cut links benefit from Luma Dream Machine keyframe interpolation.';
  }

  if (
    (shot.shot_type === 'close_up' || shot.shot_type === 'extreme_close_up') &&
    !hasDialogue &&
    !hasBothKeyframes
  ) {
    scores.runway.score += 26;
    scores.runway.reason = 'Micro-Acting';
    scores.runway.rationale =
      'Silent close-up emotional beat excels on Runway Gen-4.5 expressive facial fidelity.';
  }

  // Soft tie-breaker favoring explicit user engine selection only on near-ties
  const userCurrent = normalizeTargetModelToPlatformSlug(shot.target_model);
  if (scores[userCurrent]) {
    scores[userCurrent].score += 4;
  }

  return (Object.keys(scores) as OdinPlatformSlug[])
    .map((platform) => ({
      platform,
      score: Math.min(99, scores[platform].score),
      shortReason: scores[platform].reason,
      rationale: scores[platform].rationale,
    }))
    .sort((a, b) => b.score - a.score);
}

const CODE_CANVAS_PLATE_RE =
  /\b(?:title\s+card|chapter\s+slate|episode\s+title|lore\s+map|hud\s+readout|tactical\s+hud|telemetry\s+overlay|kinetic\s+ink\s+plate|manga\s+impact\s+caption|intertitle|credits\s+slate|on[- ]screen\s+caption)\b/i;

const STATIC_LANDSCAPE_PLATE_RE =
  /\b(?:establishing|landscape|skyline|horizon|exterior\s+wide|empty\s+room|corridor|courtyard|ruins|mountains?|ocean|desert|forest|cityscape|temple|bridge|tower|street\s+plate|background\s+plate|matte\s+painting)\b/i;

const DEFORMING_ACTION_RE =
  /\b(?:run(?:s|ning)?|walk(?:s|ing)?|fight(?:s|ing)?|leap(?:s|ing)?|sprint(?:s|ing)?|dance(?:s|ing)?|punch|kick|slash|dodge|chase|talk(?:s|ing)?|scream|cry|crowd|soldiers?|villagers?|animals?)\b/i;

export interface EconomyWaterfallOptions {
  hasVertexVeoConnected?: boolean;
  hasRunwareConnected?: boolean;
  hasGeminiAiStudioConnected?: boolean;
  hasLockedA1VoiceStem?: boolean;
  isDraftScout?: boolean;
  resolutionTier?: OdinResolutionTier;
  mediumTag?: OdinMediumTag;
}

export interface EpisodeEconomyWaterfallSummary {
  totalEstimatedCostUsd: number;
  allHdBaselineCostUsd: number;
  estimatedSavingsUsd: number;
  savingsPercent: number;
  tierCounts: Record<0 | 1 | 2 | 3 | 4, number>;
  byShotId: Record<string, EconomyWaterfallEvaluation>;
}

/**
 * Evaluates a shot against the 5-Tier FinOps Economy Waterfall (`<1ms`, `$0`):
 *   Tier 0 ($0.00): Deterministic Browser Code-Canvas motion plates
 *   Tier 1 ($0.00): Modal T4 2.5D Depth Parallax (Depth-Anything-V2-Base-hf)
 *   Tier 2 ($0.023–$0.05/s): Google Workhorse (360p draft scout / Vertex Veo 3.1 Lite silent HD)
 *   Tier 3 ($0.035–$0.112/s): Wholesale Multi-Shot & >3 @Element Hub (Runware Flash / fal.ai / MAGI-2)
 *   Tier 4 ($0.00): Chained Modal T4/L40S Post-Passes (MuseTalk 1.5 lip-sync + Real-CUGAN / SeedVR2 4K)
 */
export function evaluateEconomyWaterfallForShot(
  shot: Pick<
    ForgeShotCard,
    | 'id'
    | 'shot_number'
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'duration_seconds'
    | 'target_model'
    | 'visual_prompt'
    | 'dialogue_line'
    | 'sfx_ambient_note'
    | 'first_frame_url'
    | 'last_frame_url'
    | 'links_from_prev_end_frame'
    | 'character_asset_ids'
  > & {
    dialogue_delivery_mode?: ForgeShotCard['dialogue_delivery_mode'];
    dialogue_audio_mode?: ForgeShotCard['dialogue_audio_mode'];
    override_dialogue_audio_url?: string | null;
    economy_tier_override?: EconomyTierOverride | null;
  },
  options?: EconomyWaterfallOptions
): EconomyWaterfallEvaluation {
  const duration =
    Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
      ? Number(shot.duration_seconds)
      : 5;
  const allHdBaselineCostUsd = Number((duration * 0.24).toFixed(2));
  const promptText = `${shot.visual_prompt ?? ''} ${shot.dialogue_line ?? ''}`.trim();
  const hasDialogue = (shot.dialogue_line ?? '').trim().length > 0;
  const hasLockedVoice =
    Boolean(options?.hasLockedA1VoiceStem) ||
    Boolean(shot.override_dialogue_audio_url?.trim()) ||
    shot.dialogue_audio_mode === 'tts_replace_audio' ||
    shot.dialogue_audio_mode === 'tts_overlay_keep_sfx';
  const charCount = shot.character_asset_ids?.length ?? 0;
  const override = shot.economy_tier_override ?? null;
  const usedOverride = Boolean(override && override !== 'auto');
  const res = options?.resolutionTier ?? '720p';

  const makePostPasses = (needsUpscale: boolean): NidavellirPassType[] => {
    const passes: NidavellirPassType[] = [];
    if (
      hasDialogue &&
      (shot.dialogue_delivery_mode ?? 'lip_sync') === 'lip_sync' &&
      (hasLockedVoice || !options?.hasGeminiAiStudioConnected)
    ) {
      passes.push('lipsync_dub');
    }
    if (needsUpscale && res !== '4k') {
      passes.push('upscale_4k');
    }
    return passes;
  };

  // Tier 0: Deterministic Browser Code-Canvas ($0.00)
  if (
    override === 'code_canvas_plate' ||
    (!usedOverride && CODE_CANVAS_PLATE_RE.test(shot.visual_prompt ?? ''))
  ) {
    return {
      tier: 0,
      tierSlug: 'code_canvas_plate',
      badgeLabel: '$0 Canvas',
      engineLabel: 'Browser Code-Canvas 24fps',
      recommendedPlatform: 'comfyui',
      estimatedRateUsdPerSec: 0,
      estimatedCostUsd: 0,
      allHdBaselineCostUsd,
      estimatedSavingsUsd: allHdBaselineCostUsd,
      chainedPostPasses: [],
      rationale:
        'Title slate, HUD overlay, lore map, or kinetic ink plate renders deterministically at 1080p 24fps for $0.00 directly into R2.',
      silentAudioOptimized: true,
      usedOverride,
    };
  }

  // Tier 1: Static establishing landscape / 2D plate -> Modal T4 2.5D Depth Parallax ($0.00)
  const isActorFreeStaticPlate =
    charCount === 0 &&
    !hasDialogue &&
    duration <= 5 &&
    (shot.shot_type === 'establishing' ||
      shot.shot_type === 'wide' ||
      STATIC_LANDSCAPE_PLATE_RE.test(shot.visual_prompt ?? '')) &&
    !DEFORMING_ACTION_RE.test(promptText);

  if (override === 'parallax_2_5d' || (!usedOverride && isActorFreeStaticPlate)) {
    return {
      tier: 1,
      tierSlug: 'parallax_2_5d',
      badgeLabel: '$0 2.5D',
      engineLabel: 'Modal T4 Depth Parallax (Ken-Burns fallback)',
      recommendedPlatform: 'comfyui',
      estimatedRateUsdPerSec: 0,
      estimatedCostUsd: 0,
      allHdBaselineCostUsd,
      estimatedSavingsUsd: allHdBaselineCostUsd,
      chainedPostPasses: res === '1080p' ? ['upscale_4k'] : [],
      rationale:
        'Static establishing landscape plate (0 actors, <=5s) routes to free-tier Depth-Anything-V2-Base 2.5D parallax instead of burning diffusion credits.',
      silentAudioOptimized: true,
      usedOverride,
    };
  }

  // Tier 3: Wholesale Multi-Shot (12–45s) & >3 @Element Cast Hub -> Runware Flash first
  const isWholesaleCandidate =
    duration >= 12 || charCount > 3 || (charCount >= 3 && duration >= 10);

  if (override === 'wholesale_hub' || (!usedOverride && isWholesaleCandidate)) {
    const rate = hasLockedVoice || !hasDialogue ? 0.035 : 0.07;
    const cost = Number((duration * rate).toFixed(2));
    const platform: OdinPlatformSlug =
      charCount > 3 ? 'kling' : 'seedance';
    return {
      tier: 3,
      tierSlug: 'wholesale_hub',
      badgeLabel: 'Runware Flash',
      engineLabel:
        platform === 'kling'
          ? 'Runware Kling Audio-OFF / Multi-Element'
          : 'Runware Seedance 2.6 Flash',
      recommendedPlatform: platform,
      estimatedRateUsdPerSec: rate,
      estimatedCostUsd: cost,
      allHdBaselineCostUsd,
      estimatedSavingsUsd: Number(Math.max(0, allHdBaselineCostUsd - cost).toFixed(2)),
      chainedPostPasses: makePostPasses(true),
      rationale:
        charCount > 3
          ? `${charCount} @Element cast locks route to Runware wholesale multi-element hub with audio muted when locked A1 stems exist.`
          : `Extended ${duration}s multi-cut sequence routes to Runware Seedance 2.6 Flash wholesale tariff ($${rate.toFixed(3)}/s).`,
      silentAudioOptimized: hasLockedVoice || !hasDialogue,
      usedOverride,
    };
  }

  // Tier 2: Google Credit Workhorse (360p draft scout / Vertex Veo 3.1 Lite silent HD)
  const useDraftScout = options?.isDraftScout === true || res === '360p';
  const rate = useDraftScout ? 0.023 : res === '1080p' ? 0.05 : 0.03;
  const cost = Number((duration * rate).toFixed(2));
  const useAiStudioFallback =
    options?.hasVertexVeoConnected === false &&
    options?.hasGeminiAiStudioConnected === true;

  return {
    tier: 2,
    tierSlug: 'vertex_veo_lite',
    badgeLabel: useDraftScout ? '$0.02/s Scout' : '$0.03/s Veo Lite',
    engineLabel: useDraftScout
      ? 'Gemini Omni 1.2 Flash 360p Scout'
      : useAiStudioFallback
        ? 'Gemini Omni 1.2 Flash (AI Studio fallback)'
        : 'Vertex AI Veo 3.1 Lite (Silent HD)',
    recommendedPlatform: 'veo',
    estimatedRateUsdPerSec: rate,
    estimatedCostUsd: cost,
    allHdBaselineCostUsd,
    estimatedSavingsUsd: Number(Math.max(0, allHdBaselineCostUsd - cost).toFixed(2)),
    chainedPostPasses: makePostPasses(!useDraftScout),
    rationale: useDraftScout
      ? 'Rough scout routes to 360p Gemini Omni 1.2 Flash ($0.023/s) before committing HD renders.'
      : 'Standard 4–8s shot routes to silent Vertex AI Veo 3.1 Lite ($0.03/s 720p, $0.05/s 1080p) with free Modal post-passes for voice & 4K polish.',
    silentAudioOptimized: !useDraftScout,
    usedOverride,
  };
}

export function evaluateEpisodeEconomyWaterfallSummary(
  shots: ReadonlyArray<ForgeShotCard>,
  worldAssets: ReadonlyArray<ForgeWorldAsset>,
  options?: EconomyWaterfallOptions
): EpisodeEconomyWaterfallSummary {
  const byShotId: Record<string, EconomyWaterfallEvaluation> = {};
  const tierCounts: Record<0 | 1 | 2 | 3 | 4, number> = {
    0: 0,
    1: 0,
    2: 0,
    3: 0,
    4: 0,
  };
  let totalEstimatedCostUsd = 0;
  let allHdBaselineCostUsd = 0;
  const mediumTag =
    options?.mediumTag ??
    (worldAssets.some((a) => /\b(?:2d|anime|cel)\b/i.test(a.visual_prompt))
      ? '2d_anime'
      : undefined);

  for (const shot of shots) {
    const evaluation = evaluateEconomyWaterfallForShot(shot, {
      ...options,
      mediumTag,
    });
    byShotId[shot.id] = evaluation;
    tierCounts[evaluation.tier] += 1;
    totalEstimatedCostUsd += evaluation.estimatedCostUsd;
    allHdBaselineCostUsd += evaluation.allHdBaselineCostUsd;
  }

  const roundedTotal = Number(totalEstimatedCostUsd.toFixed(2));
  const roundedBaseline = Number(allHdBaselineCostUsd.toFixed(2));
  const roundedSavings = Number(Math.max(0, roundedBaseline - roundedTotal).toFixed(2));
  const savingsPercent =
    roundedBaseline > 0
      ? Math.round((roundedSavings / roundedBaseline) * 100)
      : 0;

  return {
    totalEstimatedCostUsd: roundedTotal,
    allHdBaselineCostUsd: roundedBaseline,
    estimatedSavingsUsd: roundedSavings,
    savingsPercent,
    tierCounts,
    byShotId,
  };
}

export function recommendPlatformForShot(
  shot: Pick<
    ForgeShotCard,
    | 'id'
    | 'shot_number'
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'duration_seconds'
    | 'target_model'
    | 'visual_prompt'
    | 'dialogue_line'
    | 'sfx_ambient_note'
    | 'first_frame_url'
    | 'last_frame_url'
    | 'links_from_prev_end_frame'
    | 'character_asset_ids'
  > & {
    economy_tier_override?: EconomyTierOverride | null;
    dialogue_delivery_mode?: ForgeShotCard['dialogue_delivery_mode'];
    dialogue_audio_mode?: ForgeShotCard['dialogue_audio_mode'];
    override_dialogue_audio_url?: string | null;
  },
  characters: ForgeWorldAsset[],
  location?: ForgeWorldAsset | null,
  lensLut?: ForgeWorldAsset | null,
  options?: { economyWaterfall?: boolean } & EconomyWaterfallOptions
): OdinShotPlatformRecommendation {
  if (options?.economyWaterfall) {
    const wf = evaluateEconomyWaterfallForShot(shot, options);
    const ranked = rankAllPlatformsForShot(shot, characters, location, lensLut);
    return {
      shotId: shot.id,
      shotNumber: shot.shot_number,
      recommendedPlatform: wf.recommendedPlatform,
      targetModelLabel: wf.engineLabel,
      confidence: 0.94,
      shortReason: wf.badgeLabel,
      detailedRationale: wf.rationale,
      estimatedCostUsd: wf.estimatedCostUsd,
      alternatePlatforms: ranked
        .filter((item) => item.platform !== wf.recommendedPlatform)
        .slice(0, 3)
        .map((item) => ({
          platform: item.platform,
          score: item.score,
          note: item.shortReason,
        })),
    };
  }
  const ranked = rankAllPlatformsForShot(shot, characters, location, lensLut);
  const top = ranked[0];
  const spec = ODIN_PLATFORM_SPECS[top.platform];
  return {
    shotId: shot.id,
    shotNumber: shot.shot_number,
    recommendedPlatform: top.platform,
    targetModelLabel: spec.targetModelLabel,
    confidence: Math.min(0.98, Number((top.score / 100).toFixed(2))),
    shortReason: top.shortReason,
    detailedRationale: top.rationale,
    estimatedCostUsd: estimateShotCostForPlatform(top.platform, shot.duration_seconds),
    alternatePlatforms: ranked.slice(1, 4).map((item) => ({
      platform: item.platform,
      score: item.score,
      note: item.shortReason,
    })),
  };
}

export interface ConnectedEngineRecommendationResult {
  bestOverall: OdinShotPlatformRecommendation;
  bestConnected: OdinShotPlatformRecommendation | null;
  effectiveRecommendation: OdinShotPlatformRecommendation;
  isConnectedReady: boolean;
  usedPreferredOverride: boolean;
}

export function recommendConnectedEngineForShot(
  shot: Parameters<typeof recommendPlatformForShot>[0],
  connectedSlugs: ReadonlySet<OdinPlatformSlug>,
  preferredSlug?: 'odin_auto_connected' | OdinPlatformSlug | null,
  context?: {
    characters?: ForgeWorldAsset[];
    location?: ForgeWorldAsset | null;
    lensLut?: ForgeWorldAsset | null;
  }
): ConnectedEngineRecommendationResult {
  const characters = context?.characters ?? [];
  const location = context?.location ?? null;
  const lensLut = context?.lensLut ?? null;

  const ranked = rankAllPlatformsForShot(shot, characters, location, lensLut);
  const buildRecFromItem = (
    top: (typeof ranked)[number],
    reasonOverride?: string
  ): OdinShotPlatformRecommendation => {
    const spec = ODIN_PLATFORM_SPECS[top.platform];
    return {
      shotId: shot.id,
      shotNumber: shot.shot_number,
      recommendedPlatform: top.platform,
      targetModelLabel: spec.targetModelLabel,
      confidence: Math.min(0.98, Number((top.score / 100).toFixed(2))),
      shortReason: reasonOverride ?? top.shortReason,
      detailedRationale: top.rationale,
      estimatedCostUsd: estimateShotCostForPlatform(top.platform, shot.duration_seconds),
      alternatePlatforms: ranked
        .filter((item) => item.platform !== top.platform)
        .slice(0, 3)
        .map((item) => ({
          platform: item.platform,
          score: item.score,
          note: item.shortReason,
        })),
    };
  };

  const bestOverall = buildRecFromItem(ranked[0]);
  const topConnected = ranked.find((item) => connectedSlugs.has(item.platform)) ?? null;
  const bestConnected = topConnected ? buildRecFromItem(topConnected) : null;

  if (
    preferredSlug &&
    preferredSlug !== 'odin_auto_connected' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, preferredSlug) &&
    connectedSlugs.has(preferredSlug)
  ) {
    const preferredRanked =
      ranked.find((item) => item.platform === preferredSlug) ?? {
        platform: preferredSlug,
        score: 80,
        shortReason: 'Pinned Default',
        rationale: `Using your pinned Bifrost default engine (${ODIN_PLATFORM_SPECS[preferredSlug].displayName}).`,
      };
    const effective = buildRecFromItem(preferredRanked, 'Pinned Default');
    return {
      bestOverall,
      bestConnected: bestConnected ?? effective,
      effectiveRecommendation: effective,
      isConnectedReady: true,
      usedPreferredOverride: true,
    };
  }

  if (bestConnected) {
    return {
      bestOverall,
      bestConnected,
      effectiveRecommendation: bestConnected,
      isConnectedReady: true,
      usedPreferredOverride: false,
    };
  }

  return {
    bestOverall,
    bestConnected: null,
    effectiveRecommendation: bestOverall,
    isConnectedReady: false,
    usedPreferredOverride: false,
  };
}

function humanizeShotType(shotType: ForgeShotCard['shot_type']): string {
  return shotType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function humanizeCameraMotion(motion: ForgeShotCard['camera_motion']): string {
  return motion.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function buildReferenceChecklist(
  shot: Pick<ForgeShotCard, 'first_frame_url' | 'last_frame_url'>,
  characters: ForgeWorldAsset[],
  location?: ForgeWorldAsset | null
): string[] {
  const list: string[] = [];
  if (shot.first_frame_url) {
    list.push(`Start / First Frame Keyframe: ${shot.first_frame_url}`);
  }
  if (shot.last_frame_url) {
    list.push(`End / Last Frame Keyframe: ${shot.last_frame_url}`);
  }
  characters.forEach((char, idx) => {
    const label = `@Element${idx + 1} ${char.name}`;
    if (char.reference_image_url) {
      list.push(`${label} Sheet: ${char.reference_image_url}`);
    } else if (char.seed_lock) {
      list.push(`${label} Seed/Sref: ${char.seed_lock}`);
    } else {
      list.push(`${label} (Visual description embedded)`);
    }
  });
  if (location?.reference_image_url) {
    list.push(`Location Plate [${location.name}]: ${location.reference_image_url}`);
  }
  if (list.length === 0) {
    list.push('Text-to-Video ready (no external image plates attached yet).');
  }
  return list;
}

function buildCharacterDescriptor(
  char: ForgeWorldAsset,
  shot: Pick<
    ForgeShotCard,
    | 'character_state_map'
    | 'wardrobe_variant_label'
    | 'shot_type'
    | 'camera_motion'
    | 'visual_prompt'
  >
): string {
  const variant = resolveCharacterVariantForShot(char, shot);
  const prunedVisual = pruneCharacterPromptForFraming(
    char.visual_prompt,
    shot.shot_type,
    shot.camera_motion,
    shot.visual_prompt
  );
  return [
    char.name,
    prunedVisual,
    variant?.promptDelta ? `[${variant.label}]: ${variant.promptDelta.trim()}` : '',
    char.seed_lock ? `seed:${char.seed_lock.trim()}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

export interface CompileDialectParams {
  platform: OdinPlatformSlug;
  shot: Pick<
    ForgeShotCard,
    | 'shot_number'
    | 'scene_slugline'
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'duration_seconds'
    | 'target_model'
    | 'visual_prompt'
    | 'negative_prompt'
    | 'seed_used'
    | 'sampler_cfg'
    | 'dialogue_line'
    | 'speaker_name'
    | 'sfx_ambient_note'
    | 'first_frame_url'
    | 'last_frame_url'
    | 'links_from_prev_end_frame'
    | 'wardrobe_variant_label'
    | 'character_state_map'
    | 'dialogue_delivery_mode'
    | 'prompt_density_mode'
  > &
    Partial<
      Pick<
        ForgeShotCard,
        | 'character_asset_ids'
        | 'motion_blueprint_slug'
        | 'human_craft_note'
        | 'dialogue_audio_mode'
      >
    >;
  seriesSlug?: string;
  creatorHandle?: string;
  characters: ForgeWorldAsset[];
  location?: ForgeWorldAsset | null;
  lensLut?: ForgeWorldAsset | null;
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
  seriesGenres?: ReadonlyArray<string>;
  motionBlueprintSlug?: string | null;
  mediumTagOverride?: Exclude<OdinMediumTag, 'all'> | null;
  costOptions?: OdinCostEstimationOptions;
}

function resolveAspectRatioLabel(aspectRatio: string): string {
  switch (aspectRatio) {
    case '9:16':
      return '9:16 Vertical';
    case '16:9':
      return '16:9 Widescreen';
    case '2.35:1':
      return '2.35:1 Anamorphic Scope';
    case '4:3':
      return '4:3 Academy / OVA';
    case '1:1':
      return '1:1 Square';
    default:
      return aspectRatio;
  }
}

function resolveDefaultOpticalFinishForMedium(
  mediumTag: Exclude<OdinMediumTag, 'all'>
): string {
  switch (mediumTag) {
    case '2d_anime':
      return 'Spotless zero-grain 2D cel broadcast finish';
    case '2_5d_illustrated':
      return 'Matte gouache & ink painterly planes, zero optical motion blur';
    case '3d_cgi':
      return 'Tactile stylized 3D surface shading & grounded contact occlusion';
    case 'archival_documentary':
      return 'Authentic 16mm archival reversal grain & subtle gate weave';
    case 'live_action_cinema':
    default:
      return 'Fine 35mm photochemical texture';
  }
}

function resolveFocalLengthForShotType(shotType: ForgeShotCard['shot_type']): string {
  switch (shotType) {
    case 'establishing':
    case 'wide':
      return '24mm Wide Anamorphic';
    case 'extreme_close_up':
    case 'insert':
      return '85mm–100mm Macro Telephoto';
    case 'two_shot':
      return '40mm–50mm Two-Shot Prime';
    case 'medium_close_up':
      return '65mm Chest-Up Prime';
    case 'close_up':
      return '75mm–85mm Portrait Prime';
    case 'over_shoulder':
      return '50mm–65mm Over-Shoulder Prime';
    case 'pov':
      return '28mm Naturalist Eyeline';
    case 'medium':
    default:
      return '40mm–50mm Cinema Prime';
  }
}

function matchApertureToken(text: string): string | null {
  if (!text) return null;
  const compound = APERTURE_COMPOUND_RE.exec(text);
  if (compound) return compound[0].replace(/\s+/g, ' ').trim();
  const simple = APERTURE_SIMPLE_RE.exec(text);
  if (simple) return simple[0].replace(/\s+/g, ' ').trim();
  return null;
}

export function parseOpticalPackageFromWorldAndShot(input: {
  shot: Pick<ForgeShotCard, 'shot_type' | 'visual_prompt'> & {
    human_craft_note?: string | null;
  };
  lensLut?: ForgeWorldAsset | null;
  mediumTag: Exclude<OdinMediumTag, 'all'>;
}): HiggsfieldOpticalPackage {
  const { shot, lensLut, mediumTag } = input;
  const shotSources = [
    stripExclusionSpans(shot.visual_prompt),
    stripExclusionSpans(shot.human_craft_note ?? ''),
  ];
  const lensSources = [
    lensLut?.camera_lut_rules?.lensStock ?? '',
    stripExclusionSpans(lensLut?.visual_prompt ?? ''),
    lensLut?.camera_lut_rules?.filmGrain ?? '',
  ];

  let focalLengthMm: string | null = null;
  let apertureTStop: string | null = null;
  let sensorOrLensStock: string | null = null;
  let derivedFromWorldCard = false;

  // Shot-level optical tokens take precedence over World lensLut defaults.
  for (const src of shotSources) {
    if (!src) continue;
    if (!focalLengthMm) {
      const match = FOCAL_LENGTH_RE.exec(src);
      if (match) {
        focalLengthMm = match[0].replace(/\s+/g, ' ').trim();
      }
    }
    if (!apertureTStop) {
      apertureTStop = matchApertureToken(src);
    }
    if (!sensorOrLensStock) {
      const match = OPTICAL_STOCK_RE.exec(src);
      if (match) {
        sensorOrLensStock = match[0].replace(/\s+/g, ' ').trim();
      }
    }
  }

  // Fall back to World lensLut only for fields not specified on the shot.
  for (const src of lensSources) {
    if (!src) continue;
    if (!focalLengthMm) {
      const stepped = pickSteppedFocalLength(src, shot.shot_type);
      if (stepped) {
        focalLengthMm = stepped;
        derivedFromWorldCard = true;
      }
    }
    if (!apertureTStop) {
      const match = matchApertureToken(src);
      if (match) {
        apertureTStop = match;
        derivedFromWorldCard = true;
      }
    }
    if (!sensorOrLensStock) {
      const match = OPTICAL_STOCK_RE.exec(src);
      if (match) {
        sensorOrLensStock = match[0].replace(/\s+/g, ' ').trim();
        derivedFromWorldCard = true;
      }
    }
  }

  return {
    focalLengthMm: focalLengthMm ?? resolveFocalLengthForShotType(shot.shot_type),
    apertureTStop:
      apertureTStop ??
      (shot.shot_type === 'close_up' || shot.shot_type === 'extreme_close_up'
        ? 'T1.8 Shallow Bokeh'
        : 'T2.8 Cinema Balance'),
    sensorOrLensStock:
      sensorOrLensStock ?? resolveDefaultOpticalFinishForMedium(mediumTag),
    derivedFromWorldCard,
  };
}

export function compilePlatformDialectPacket({
  platform,
  shot,
  seriesSlug,
  creatorHandle,
  characters,
  location,
  lensLut,
  activeRunes,
  seriesGenres,
  motionBlueprintSlug,
  mediumTagOverride,
  costOptions,
}: CompileDialectParams): OdinDialectPacket {
  const spec = ODIN_PLATFORM_SPECS[platform];
  const framingLabel = humanizeShotType(shot.shot_type);
  const motionLabel = humanizeCameraMotion(shot.camera_motion);
  const activeCharacters =
    Array.isArray(shot.character_asset_ids) &&
    shot.character_asset_ids.length === 0
      ? []
      : characters;
  const checklists = buildReferenceChecklist(shot, activeCharacters, location);
  const effectiveMotionBlueprintSlug =
    shot.motion_blueprint_slug ?? motionBlueprintSlug ?? null;

  const outParams = new URLSearchParams({ tool: spec.affiliateToolSlug });
  if (seriesSlug) outParams.set('series', seriesSlug);
  if (creatorHandle) outParams.set('creator', creatorHandle);
  const launchpadOutUrl = `/api/out?${outParams.toString()}`;

  const sanitizedNeg = sanitizeMergedNegativePrompt({
    baseNegatives: [
      shot.negative_prompt.trim(),
      location?.negative_prompt.trim() ?? '',
      lensLut?.negative_prompt.trim() ?? '',
    ],
    taggedCharacters: activeCharacters,
    characterStateMap: shot.character_state_map,
    fallbackWardrobeLabel: shot.wardrobe_variant_label,
  });
  const negativePrompt = sanitizedNeg.sanitizedNegativePrompt;

  const deliveryMode: ForgeDialogueDeliveryMode =
    shot.dialogue_delivery_mode ?? 'lip_sync';
  const densityMode = shot.prompt_density_mode ?? 'auto';
  const isCompactI2vMode =
    platform !== 'elevenlabs' &&
    (densityMode === 'compact_i2v' ||
      (densityMode === 'auto' && Boolean(shot.first_frame_url?.trim())));

  const normalizedShotVisual = normalizeShorthandRefTags(
    stripDeprecatedControlTags(shot.visual_prompt)
  );
  const cleanedSfx = cleanSfxClause(shot.sfx_ambient_note);
  const targetModelLower = (shot.target_model ?? '').toLowerCase();
  const rawCraftNote = shot.human_craft_note ?? '';

  // Evaluate Runway Aleph 2.0 BEFORE positive token scrubbing so surgical cues remain intact.
  const isRunwayAleph =
    platform === 'runway' &&
    evaluateRunwayAlephFlag({
      targetModelLower,
      rawVisual: normalizedShotVisual,
      rawCraftNote,
    });

  let mediumTag: Exclude<OdinMediumTag, 'all'> =
    mediumTagOverride ??
    detectShotMediumTag({
      visualPrompt: stripExclusionSpans(normalizedShotVisual),
      targetModel: platform,
      seriesGenres,
      lensPrompt: lensLut?.visual_prompt ?? null,
    });

  let scrubbedVisualPrompt = normalizedShotVisual;
  let preSuppressTokens: string[] = [];
  if (
    activeRunes &&
    activeRunes.length > 0 &&
    activeRunes.some(
      (r) =>
        Array.isArray(r.rule_payload.suppressPositiveTokens) &&
        r.rule_payload.suppressPositiveTokens.length > 0
    )
  ) {
    const candidateTokens = collectMatchingRuneSuppressTokens({
      targetEngine: platform,
      mediumTag,
      aspectRatio: shot.aspect_ratio,
      shotType: shot.shot_type,
      cameraMotion: shot.camera_motion,
      motionBlueprintSlug: effectiveMotionBlueprintSlug,
      sfxAmbientNote: cleanedSfx,
      dialogueDeliveryMode: deliveryMode,
      characterCount: activeCharacters.length,
      visualPrompt: normalizedShotVisual,
      activeRunes,
    });
    if (candidateTokens.length > 0) {
      preSuppressTokens = candidateTokens;
      scrubbedVisualPrompt = scrubSuppressedPositiveTokensRespectingQuotes(
        normalizedShotVisual,
        candidateTokens
      ).cleanedText;
      if (!mediumTagOverride) {
        mediumTag = detectShotMediumTag({
          visualPrompt: stripExclusionSpans(scrubbedVisualPrompt),
          targetModel: platform,
          seriesGenres,
          lensPrompt: lensLut?.visual_prompt ?? null,
        });
      }
    }
  }

  const actionCore =
    scrubbedVisualPrompt.trim() ||
    `${framingLabel} capturing grounded character action in scene.`;

  const rawLensSpec =
    lensLut?.camera_lut_rules?.lensStock ||
    resolveFocalLengthForShotType(shot.shot_type);
  const rawLighting = scrubPrematureClimaxFromLook(
    lensLut?.camera_lut_rules?.lightingPalette || 'Motivated cinema contrast',
    scrubbedVisualPrompt,
    cleanedSfx
  );
  const rawGrain = scrubPrematureClimaxFromLook(
    lensLut?.camera_lut_rules?.filmGrain ||
      resolveDefaultOpticalFinishForMedium(mediumTag),
    scrubbedVisualPrompt,
    cleanedSfx
  );
  const rawLut = scrubPrematureClimaxFromLook(
    lensLut?.camera_lut_rules?.colorLut || 'Rich archival print palette',
    scrubbedVisualPrompt,
    cleanedSfx
  );
  const suppressedLookTokens = Array.from(
    new Set([
      ...rawLighting.suppressedTokens,
      ...rawGrain.suppressedTokens,
      ...rawLut.suppressedTokens,
    ])
  );
  const lensSpec = rawLensSpec;
  const lightingSpec = rawLighting.cleanedLookText || 'Motivated cinema contrast';
  const grainSpec = rawGrain.cleanedLookText || 'Clean optical finish';
  const lutSpec = rawLut.cleanedLookText || 'Rich archival print palette';

  const speakerLabel =
    shot.speaker_name.trim() || activeCharacters[0]?.name || 'Speaker';
  const vocalDirective = shot.dialogue_line.trim()
    ? platform !== 'elevenlabs' && deliveryMode === 'telepathy_closed_mouth'
      ? `Telepathy Beat (CLOSED MOUTH LOCK): ${speakerLabel}'s lips remain strictly closed and motionless; mouth does not move during silent internal telepathy.`
      : buildVocalDeliveryDirective({
          speaker: speakerLabel,
          dialogueLine: shot.dialogue_line,
          mode: deliveryMode,
        })
    : '';

  const safeDuration =
    Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
      ? shot.duration_seconds
      : 5;
  const lumaEval = evaluateLumaFlags(
    `${targetModelLower} ${scrubbedVisualPrompt} ${rawCraftNote}`
  );
  const lumaHdrMode = lumaEval.lumaHdrMode;
  const lumaLoopLocked = lumaEval.loopLocked;

  let formattedPrompt = '';
  const structuredParameters: Record<string, string> = {};

  if (platform === 'seedance') {
    const castLine =
      activeCharacters.length > 0
        ? activeCharacters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join('; ')
        : '';
    const clampedDuration = Math.min(30, Math.max(3, Math.round(safeDuration)));
    const splitMid = Math.max(1, Math.round(clampedDuration / 2));
    const cameraDirective =
      shot.camera_motion === 'static'
        ? 'Camera fixed on tripod, subtle subject motion only'
        : `Dynamic ${motionLabel.toLowerCase()} tracking shot with expressive motion inertia`;
    const styleLine = `Style & Optics: ${lensSpec}, ${lightingSpec}, ${lutSpec}.`;
    const hasStartWorkflow =
      Boolean(shot.first_frame_url?.trim()) ||
      Boolean(shot.links_from_prev_end_frame) ||
      isCompactI2vMode;
    const continuityLine = shot.first_frame_url
      ? 'Start-Frame Lock: Animate continuously from attached First Frame preserving silhouette, palette, and pose.'
      : shot.links_from_prev_end_frame
        ? 'Match-Cut Bridge: Continue eyeline, direction of travel, and palette from previous end frame.'
        : '';
    const isFlashOr26 =
      /\b(?:2\.6|2\.5[-_\s]*flash|flash)\b/i.test(targetModelLower) ||
      /\b(?:seedance[-_\s]*2\.[56][-_\s]*flash|seedance[-_\s]*2\.6|2\.[56][-_\s]*flash)\b/i.test(
        `${stripExclusionSpans(scrubbedVisualPrompt)} ${stripExclusionSpans(rawCraftNote)}`
      );
    const seedanceScoutBlob = `${targetModelLower} ${stripExclusionSpans(scrubbedVisualPrompt)} ${stripExclusionSpans(rawCraftNote)}`;
    const isDraftMode =
      !isFlashOr26 &&
      Boolean(
        costOptions?.isDraftScout ||
          /\bdraft\b|\bscout\b|\b480p\b/i.test(targetModelLower) ||
          /\b(?:480p|360p)\b|\b(?:draft|scout)\s+(?:mode|pass|tier|render|pre[- ]?vis|upscale)\b|\b(?:480p|360p)[-_\s]*(?:draft|scout)\b/i.test(
            seedanceScoutBlob
          )
      );
    const resolvedResolution =
      costOptions?.resolutionTier ??
      inferResolutionFromHint(targetModelLower) ??
      inferResolutionFromHint(seedanceScoutBlob) ??
      (isDraftMode ? '480p' : isFlashOr26 ? '720p' : '1080p');
    const includeMultiBeat =
      !(shot.camera_motion === 'static' && clampedDuration <= 6 && activeCharacters.length === 0);

    formattedPrompt = [
      `[${framingLabel} · ${motionLabel}] ${actionCore}`,
      castLine ? `Cast Anchor: ${castLine}` : '',
      location ? `Set: ${location.name} — ${location.visual_prompt.trim()}` : '',
      includeMultiBeat
        ? `Multi-Beat Action: Beat 1 (0s–${splitMid}s) establish silhouette and momentum -> Beat 2 (${splitMid}s–${clampedDuration}s) execute peak action & settle framing.`
        : '',
      `Camera: ${cameraDirective}.`,
      vocalDirective,
      styleLine,
      continuityLine,
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Model Family'] = 'ByteDance Seedance 2.5 / 2.6 (Pro / Lite)';
    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
    structuredParameters['Duration'] = `${clampedDuration}s`;
    structuredParameters['Resolution'] = resolvedResolution;
    structuredParameters['Camera Mode'] =
      shot.camera_motion === 'static' ? 'Camera Fixed' : 'Dynamic Camera';
    structuredParameters['camera_fixed'] =
      shot.camera_motion === 'static' ? 'true' : 'false';
    const seedanceAudioControlBlob = `${targetModelLower} ${normalizedShotVisual} ${rawCraftNote} ${cleanedSfx}`;
    const explicitSilentSeedance =
      /\bgenerate_audio\s*[:=]?\s*false\b|\baudio\s*[:=]\s*off\b|\bsilent\s+(?:visual\s+)?plate\b|\bpure\s+visual\s+plate\b|\bno\s+audio\b(?!\s+drift)/i.test(
        seedanceAudioControlBlob
      );
    const isTtsReplaceNoSfx =
      shot.dialogue_audio_mode === 'tts_replace_audio' &&
      cleanedSfx.length === 0;
    const seedanceGenerateAudio =
      !explicitSilentSeedance &&
      !isTtsReplaceNoSfx &&
      (shot.dialogue_line.trim().length > 0 || cleanedSfx.length > 0);
    structuredParameters['generate_audio'] = seedanceGenerateAudio
      ? 'true'
      : 'false';
    structuredParameters['draft'] = isDraftMode ? 'true' : 'false';
    structuredParameters['Workflow'] = hasStartWorkflow
      ? 'Image-to-Video (Start Frame)'
      : 'Text-to-Video';
    if (shot.seed_used?.trim()) structuredParameters['Seed'] = shot.seed_used.trim();
  } else if (platform === 'hailuo') {
    const clampedDuration = Math.min(10, Math.max(3, Math.round(safeDuration)));
    formattedPrompt = [
      `${framingLabel}, ${motionLabel.toLowerCase()} — ${actionCore}`,
      location ? `Setting: ${location.name}, ${location.visual_prompt.trim()}` : '',
      vocalDirective,
      `Look: ${lensSpec}, ${lightingSpec}, fluid natural motion physics.`,
    ]
      .filter(Boolean)
      .join(' ');

    structuredParameters['Model'] = 'Hailuo / Wan (via fal.ai Hub)';
    structuredParameters['Aspect Ratio'] =
      shot.aspect_ratio === '2.35:1' ? '16:9' : shot.aspect_ratio;
    structuredParameters['Duration'] = `${clampedDuration}s`;
    structuredParameters['Workflow'] = shot.first_frame_url
      ? 'Image-to-Video'
      : 'Text-to-Video';
  } else if (platform === 'kling') {
    const elementTags: string[] = [];
    if (shot.first_frame_url) {
      elementTags.push('@Image1 (Anchor First Frame)');
    }
    activeCharacters.forEach((char, index) => {
      elementTags.push(
        `@Element${index + 1} (${buildCharacterDescriptor(char, shot)})`
      );
    });
    const locLine = location
      ? `Set: ${location.name} — ${location.visual_prompt.trim()}`
      : shot.scene_slugline.trim()
        ? `Set: ${shot.scene_slugline.trim()}`
        : '';

    const clampedDuration = Math.min(45, Math.max(3, Math.round(safeDuration)));
    const klingHintText = `${targetModelLower} ${stripExclusionSpans(normalizedShotVisual)} ${stripExclusionSpans(rawCraftNote)}`;
    const hasExplicitMpCue =
      /\bmulti[_-]?prompt\b|\bcustomize\b/i.test(klingHintText) ||
      /\b[2-6]\s*[x×]\s*[3-6]\s*s\b/i.test(klingHintText) ||
      (/\bbeat\s*1\b/i.test(klingHintText) && /\bbeat\s*2\b/i.test(klingHintText));
    const isCustomize = clampedDuration >= 8 || hasExplicitMpCue;
    const beatDurations = computeKlingDialectBeatDurations(
      clampedDuration,
      klingHintText
    );
    let cursorSec = 0;
    const beatSegments = beatDurations.map((dur, idx) => {
      const startSec = cursorSec;
      cursorSec += dur;
      const role =
        idx === 0
          ? 'establish composure'
          : idx === beatDurations.length - 1
            ? `resolve ${motionLabel.toLowerCase()}`
            : `develop ${motionLabel.toLowerCase()}`;
      return `Beat ${idx + 1} (${startSec}s–${cursorSec}s) ${role}`;
    });
    const timingLine = `Timing: ${beatSegments.join(' -> ')}.`;

    formattedPrompt = [
      elementTags.length > 0 ? `References: ${elementTags.join(' + ')}` : '',
      `Framing & Move: ${framingLabel}, ${motionLabel}`,
      locLine,
      `Motion Action: ${actionCore}`,
      vocalDirective,
      `Optics: ${lensSpec}, ${lightingSpec}`,
      timingLine,
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
    structuredParameters['Duration'] = `${clampedDuration}s`;
    structuredParameters['shot_type'] = isCustomize ? 'customize' : 'single';
    structuredParameters['audio'] =
      shot.dialogue_line.trim().length > 0 && deliveryMode === 'lip_sync'
        ? 'on'
        : 'off';
    structuredParameters['Mode'] = 'Professional / Multi-Element';
    structuredParameters['Camera Vector'] = motionLabel;
    if (shot.seed_used?.trim()) structuredParameters['Seed'] = shot.seed_used.trim();
  } else if (platform === 'higgsfield') {
    const opticalPackage = parseOpticalPackageFromWorldAndShot({
      shot: {
        shot_type: shot.shot_type,
        visual_prompt: stripExclusionSpans(scrubbedVisualPrompt),
        human_craft_note: stripExclusionSpans(
          preSuppressTokens.length > 0
            ? scrubSuppressedPositiveTokensRespectingQuotes(rawCraftNote, preSuppressTokens).cleanedText
            : rawCraftNote
        ),
      },
      lensLut,
      mediumTag,
    });
    const castLine =
      activeCharacters.length > 0
        ? activeCharacters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join('; ')
        : '';
    formattedPrompt = [
      `${framingLabel}: ${actionCore}`,
      castLine ? `Subject Lock: ${castLine}` : '',
      location ? `Environment: ${location.name} — ${location.visual_prompt.trim()}` : '',
      vocalDirective,
      shot.links_from_prev_end_frame
        ? 'Match-Cut Bridge: Preserve eyeline, wardrobe silhouette, and lighting temperature from previous end-frame.'
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Lens'] = opticalPackage.focalLengthMm;
    structuredParameters['Aperture'] = opticalPackage.apertureTStop;
    structuredParameters['Optical Stock'] = opticalPackage.sensorOrLensStock;
    structuredParameters['Camera Move'] = motionLabel;
    structuredParameters['Lighting'] = lightingSpec;
    structuredParameters['Film Stock / LUT'] = `${grainSpec} · ${lutSpec}`;
    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
  } else if (platform === 'veo') {
    const castLine =
      activeCharacters.length > 0
        ? activeCharacters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join('; ')
        : '';
    const sfxCue = cleanedSfx
      ? `SFX & Foley: ${cleanedSfx}`
      : 'SFX & Foley: Natural room tone, subtle footsteps and atmospheric air.';
    const isOmniFlash =
      targetModelLower.includes('omni') || targetModelLower.includes('flow');
    const clampedDuration = Math.min(10, Math.max(3, Math.round(safeDuration)));
    const veoHintBlob = `${targetModelLower} ${stripExclusionSpans(scrubbedVisualPrompt)} ${stripExclusionSpans(rawCraftNote)}`;
    const veoIsScout =
      Boolean(costOptions?.isDraftScout) ||
      /\bdraft\b|\bscout\b|\b360p\b/i.test(veoHintBlob);
    const veoResolution: OdinResolutionTier =
      costOptions?.resolutionTier ??
      inferResolutionFromHint(targetModelLower) ??
      inferResolutionFromHint(veoHintBlob) ??
      (veoIsScout ? '360p' : '1080p');

    formattedPrompt = [
      `${framingLabel} (${motionLabel}): ${actionCore}`,
      castLine ? `Characters: ${castLine}` : '',
      location ? `Location: ${location.name} — ${location.visual_prompt.trim()}` : '',
      `Look & Grade: ${lensSpec}, ${lightingSpec}, ${lutSpec}`,
      vocalDirective,
      sfxCue,
      'Audio Rule: Crisp diegetic audio mix, zero background music wash unless cued.',
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Model Target'] = isOmniFlash
      ? 'Gemini Omni 1.2 Flash'
      : 'Veo 3.1 (Audio + Video)';
    structuredParameters['Aspect Ratio'] = resolveAspectRatioLabel(shot.aspect_ratio);
    structuredParameters['Resolution'] = veoResolution;
    structuredParameters['Duration'] = `${clampedDuration}s`;
    structuredParameters['Audio Mode'] = shot.dialogue_line.trim()
      ? deliveryMode === 'telepathy_closed_mouth'
        ? 'Telepathy VO (Mouth Closed)'
        : deliveryMode === 'offscreen_vo'
          ? 'Off-Screen Narration / VO'
          : 'Native Quoted Dialogue + SFX'
      : 'Ambient Bed + Foley';
  } else if (platform === 'runway') {
    const castLine =
      activeCharacters.length > 0
        ? activeCharacters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join('; ')
        : '';
    const clampedDuration = Math.min(10, Math.max(3, Math.round(safeDuration)));
    formattedPrompt = [
      `${framingLabel} with ${motionLabel.toLowerCase()}.`,
      actionCore,
      castLine ? `Subject continuity: ${castLine}.` : '',
      location ? `Setting: ${location.name}, ${location.visual_prompt.trim()}.` : '',
      vocalDirective,
      `Cinematography: ${lensSpec}, ${lightingSpec}, ${grainSpec}.`,
    ]
      .filter(Boolean)
      .join(' ');
    if (isRunwayAleph && formattedPrompt.length > 980) {
      formattedPrompt = clampSentenceClean(formattedPrompt, 980);
    }

    structuredParameters['Model'] = isRunwayAleph
      ? 'Runway Aleph 2.0 (V2V Surgical)'
      : 'Runway Gen-4.5 (Multi-Shot / Director)';
    structuredParameters['Motion Control'] = motionLabel;
    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
    structuredParameters['Duration'] = `${clampedDuration}s`;
  } else if (platform === 'luma') {
    const clampedDuration = Math.min(10, Math.max(3, Math.round(safeDuration)));
    formattedPrompt = [
      shot.first_frame_url && shot.last_frame_url
        ? 'Interpolate seamlessly from Start Frame Keyframe to End Frame Keyframe:'
        : 'Smooth physical camera continuity:',
      `${framingLabel}, ${motionLabel.toLowerCase()} — ${actionCore}`,
      location ? `Set: ${location.name}, ${location.visual_prompt.trim()}` : '',
      vocalDirective,
      `Texture: ${lensSpec}, ${lightingSpec}.`,
    ]
      .filter(Boolean)
      .join(' ');

    structuredParameters['Model'] = 'Luma Ray 3.2 (Keyframe Spline)';
    structuredParameters['Duration'] = `${clampedDuration}s`;
    structuredParameters['HDR / Color Space'] =
      lumaHdrMode === 'hdr_exr'
        ? 'HDR + EXR (ACES2065-1)'
        : lumaHdrMode === 'hdr'
          ? 'HDR10_HLG'
          : 'Rec.709 (SDR)';
    structuredParameters['Loop'] = lumaLoopLocked ? 'true' : 'false';
    structuredParameters['Loop / Keyframes'] =
      shot.first_frame_url && shot.last_frame_url
        ? 'Start + End Keyframes'
        : shot.first_frame_url
          ? 'Start Keyframe Only'
          : 'Text Guided';
    structuredParameters['Camera Motion'] = motionLabel;
    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
  } else if (platform === 'comfyui') {
    const loraList = [
      ...activeCharacters.map((c) => c.lora_hash).filter(Boolean),
      location?.lora_hash || '',
    ].filter(Boolean);
    const castLine =
      activeCharacters.length > 0
        ? activeCharacters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join(', ')
        : '';

    formattedPrompt = [
      `${framingLabel}, ${actionCore}`,
      castLine,
      location ? `${location.name}, ${location.visual_prompt.trim()}` : '',
      `${lensSpec}, ${lightingSpec}, ${grainSpec}, ${lutSpec}`,
      loraList.length > 0 ? `LoRA Weights: ${loraList.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    structuredParameters['Checkpoint / Engine'] =
      activeCharacters.find((c) => c.model_checkpoint)?.model_checkpoint ||
      'Wan 2.2 / LTX-2.3 / SDXL Graph';
    structuredParameters['Sampler / CFG'] = shot.sampler_cfg || 'Euler / CFG 3.5';
    structuredParameters['Seed'] =
      shot.seed_used?.trim() ||
      activeCharacters.find((c) => c.seed_lock)?.seed_lock ||
      'Deterministic Lock';
    structuredParameters['Resolution AR'] = shot.aspect_ratio;
  } else {
    // elevenlabs
    const speaker =
      shot.speaker_name.trim() || activeCharacters[0]?.name || 'Narrator';
    const voiceProfile =
      activeCharacters.find(
        (c) => c.name.toLowerCase() === speaker.toLowerCase()
      )?.voice_profile ||
      activeCharacters[0]?.voice_profile ||
      'Measured dramatic cinema cadence';
    const deliveryTag =
      deliveryMode === 'telepathy_closed_mouth'
        ? 'Internal Telepathy VO (subtle reverb, mouth closed)'
        : deliveryMode === 'offscreen_vo'
          ? 'Off-Screen Narration VO'
          : 'On-Screen Spoken Dialogue';

    formattedPrompt = [
      shot.dialogue_line.trim()
        ? `[Speaker: ${speaker} · Voice: ${voiceProfile} · ${deliveryTag}]\n"${shot.dialogue_line.trim()}"`
        : `[Scene Audio Cue]\n${actionCore}`,
      cleanedSfx ? `SFX Layer: ${cleanedSfx}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    structuredParameters['Voice Profile'] = voiceProfile;
    structuredParameters['Target Runtime'] = `${safeDuration}s`;
    structuredParameters['Stem Type'] = shot.dialogue_line.trim()
      ? deliveryMode === 'telepathy_closed_mouth'
        ? 'Telepathy VO (Mouth Closed)'
        : deliveryMode === 'offscreen_vo'
          ? 'Off-Screen VO'
          : 'Dialogue + ADR'
      : 'Foley / Ambience';
  }

  if (isCompactI2vMode) {
    const suppressTelepathyQuote =
      deliveryMode === 'telepathy_closed_mouth' &&
      shot.dialogue_line.trim().length > 0;
    formattedPrompt = buildCompactI2vMotionPrompt({
      shot: {
        ...shot,
        visual_prompt: scrubbedVisualPrompt,
        sfx_ambient_note: cleanedSfx,
        ...(suppressTelepathyQuote ? { dialogue_line: '' } : {}),
      },
      characters: activeCharacters,
      maxWords: 78,
      suppressPositiveTokens: preSuppressTokens,
    });
    if (suppressTelepathyQuote) {
      formattedPrompt = `${formattedPrompt.trim()} Keep mouth firmly closed with sealed lips during silent inner telepathy.`.trim();
    } else if (
      deliveryMode === 'offscreen_vo' &&
      shot.dialogue_line.trim().length > 0 &&
      !/lips\s+remain\s+naturally\s+closed/i.test(formattedPrompt)
    ) {
      formattedPrompt = `${formattedPrompt.trim()} Lips remain naturally closed on camera while off-screen voiceover plays.`.trim();
    }
    // Preserve full SFX & Foley sentence on Veo compact I2V when the word-cap trimmed it off.
    if (
      platform === 'veo' &&
      cleanedSfx &&
      !formattedPrompt.includes(cleanedSfx)
    ) {
      formattedPrompt = formattedPrompt.replace(
        /\s*SFX:\s*[^.]*\.?\s*$/i,
        ''
      );
      formattedPrompt = `${formattedPrompt.trim()} SFX & Foley: ${cleanedSfx}`.trim();
    }
    structuredParameters['Prompt Mode'] = 'Compact I2V Motion';
    if (deliveryMode === 'telepathy_closed_mouth' && shot.dialogue_line.trim()) {
      structuredParameters['Audio Mode'] = 'Telepathy VO (Mouth Closed)';
    }
  }

  const withRunes = applyActiveOdinRunesToShot({
    positivePrompt: formattedPrompt.trim(),
    negativePrompt,
    targetEngine: platform,
    mediumTag,
    aspectRatio: shot.aspect_ratio,
    isCompactI2v: isCompactI2vMode,
    characters: activeCharacters,
    characterStateMap: shot.character_state_map,
    fallbackWardrobeLabel: shot.wardrobe_variant_label,
    shotType: shot.shot_type,
    cameraMotion: shot.camera_motion,
    motionBlueprintSlug: effectiveMotionBlueprintSlug,
    sfxAmbientNote: cleanedSfx,
    dialogueDeliveryMode: deliveryMode,
    characterCount: activeCharacters.length,
    visualPrompt: scrubbedVisualPrompt,
    activeRunes,
  });

  if (withRunes.appliedRunes.length > 0) {
    structuredParameters['Active Odin Runes'] = withRunes.appliedRunes
      .map((r) => `${r.title} (${r.scope})`)
      .join(', ');
  }

  for (const token of withRunes.suppressedTokens) {
    if (!suppressedLookTokens.includes(token)) {
      suppressedLookTokens.push(token);
    }
  }

  let finalFormattedPrompt = cleanDialectOutputArtifacts(withRunes.positivePrompt);
  if (isRunwayAleph && finalFormattedPrompt.length > 980) {
    finalFormattedPrompt = cleanDialectOutputArtifacts(
      clampSentenceClean(finalFormattedPrompt, 980)
    );
  }

  const estimatedCostUsd = estimateShotCostForPlatform(
    platform,
    shot.duration_seconds,
    {
      ...costOptions,
      resolutionTier: costOptions?.resolutionTier,
      isDraftScout: costOptions?.isDraftScout,
      runwayAlephSurgical:
        costOptions?.runwayAlephSurgical ??
        (platform === 'runway' ? isRunwayAleph : undefined),
      lumaHdrMode:
        costOptions?.lumaHdrMode ??
        (platform === 'luma' ? lumaHdrMode : undefined),
      targetModelHint: costOptions?.targetModelHint ?? shot.target_model,
      visualPromptHint: costOptions?.visualPromptHint ?? scrubbedVisualPrompt,
      humanCraftNoteHint:
        costOptions?.humanCraftNoteHint ?? shot.human_craft_note,
    }
  );

  return {
    platform,
    platformDisplayName: spec.displayName,
    formattedPrompt: finalFormattedPrompt,
    negativePrompt: withRunes.negativePrompt,
    structuredParameters,
    referenceChecklist: checklists,
    launchpadOutUrl,
    estimatedCostUsd,
    strippedNegativeClauses: sanitizedNeg.strippedClauses,
    suppressedLookTokens,
    isCompactI2vMode,
    dialogueDeliveryMode: deliveryMode,
    appliedRunes: withRunes.appliedRunes,
  };
}
