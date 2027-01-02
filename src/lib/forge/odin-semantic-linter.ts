/**
 * Pure, zero-dependency, client-safe Semantic Eye of Odin Director Linter
 * and Multi-Character Negative Collision Sanitizer (Phase 16).
 */
import type {
  ForgeDialogueDeliveryMode,
  ForgePromptDensityMode,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeWorldAsset,
  StrippedNegativeClause,
} from '@/lib/types/phase5-episodic-forge.types';
import type { OdinContinuityIssue } from '@/lib/types/phase6-odin-bridge.types';

export const MIGRATION_0015_SQL = `-- 0015_semantic_odin_multichar_and_keyframes.sql
-- Additive, idempotent migration for Phase 16:
--   Semantic Eye of Odin Director Linter, Per-Character State Map,
--   Vocal Delivery Modes & Prompt Density Controls for Compact I2V.
-- Safe & idempotent: preserves migrations 0001 through 0014 untouched.

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS character_state_map JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS dialogue_delivery_mode TEXT NOT NULL DEFAULT 'lip_sync';

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS prompt_density_mode TEXT NOT NULL DEFAULT 'auto';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_dialogue_delivery_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_dialogue_delivery_mode_check CHECK (
        dialogue_delivery_mode IN ('lip_sync', 'telepathy_closed_mouth', 'offscreen_vo')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_prompt_density_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_prompt_density_mode_check CHECK (
        prompt_density_mode IN ('auto', 'full_t2v', 'compact_i2v')
      );
  END IF;
END $$;

UPDATE public.forge_shot_cards
SET character_state_map = jsonb_build_object(character_asset_ids[1]::text, wardrobe_variant_label)
WHERE character_state_map = '{}'::jsonb
  AND wardrobe_variant_label IS NOT NULL
  AND btrim(wardrobe_variant_label) <> ''
  AND COALESCE(array_length(character_asset_ids, 1), 0) = 1;`;

const MEDIUM_BOUNDARY_GUARDRAIL_SET = new Set<string>([
  '2d anime',
  '2d cel',
  '2d cel shading',
  'cel shading',
  'cel shaded',
  'chibi',
  'sakuga',
  'photorealistic',
  'photographic grain',
  'live action',
  '3d cgi',
  '3d render',
  'glossy 3d render',
  'glossy 3d armor',
  'pixar',
  'unreal engine',
  'octane',
  'cartoon',
]);

const UNIVERSAL_NEGATIVE_ALLOWLIST = new Set<string>([
  '2d anime',
  '2d cel',
  '2d cel shading',
  'cel shading',
  'cel-shaded',
  'cel shaded',
  'chibi',
  'sakuga',
  '3d cgi',
  '3d',
  '3d render',
  'glossy 3d render',
  'glossy 3d armor',
  'pixar',
  'unreal engine',
  'octane',
  'cartoon',
  'cgi',
  'photorealistic',
  'photographic grain',
  'live action',
  'live-action',
  'realistic photo',
  'modern digital',
  'plastic skin',
  'motion blur',
  '60fps',
  'blurry',
  'blur',
  'low quality',
  'low contrast',
  'low resolution',
  'extra limbs',
  'extra fingers',
  'missing fingers',
  'distorted hands',
  'bad hands',
  'bad anatomy',
  'deformed',
  'mutated',
  'watermark',
  'watermarks',
  'subtitle',
  'subtitles',
  'ui text',
  'text overlay',
  'captions',
  'frame border',
  'speech bubble',
  'speech bubbles',
  'split screen',
  'flicker',
  'artifacts',
  'jpeg artifacts',
  'overexposed',
  'film grain',
  'chromatic aberration',
  'lens flare',
  'cropped head',
  'duplicate body',
]);

const UNIVERSAL_NEGATIVE_SUBSTRING_RE =
  /^(?:no\s+|avoid\s+|without\s+)?(?:2d\s*anime|2d\s*cel(?:\s*shading)?|cel[- ]?shad(?:ed|ing)|chibi|sakuga|3d\s*cgi|3d\s*render|glossy\s*3d\s*(?:render|armor)|pixar|unreal\s+engine|octane|cartoon|cgi|photorealistic|photographic\s+grain|photo[- ]real|live[- ]action|modern\s+digital|plastic\s+skin|film\s+grain|motion\s+blur|60\s*fps|blurry|low[- ]?(?:res|quality|contrast)|extra\s+(?:limbs|fingers|arms|legs|heads)|bad\s+(?:hands|anatomy|proportions)|distorted\s+(?:hands|faces|anatomy)|deformed|watermark|subtitles?|ui\s+text|on[- ]?screen\s+text|frame\s+border|speech\s+bubbles?|split[- ]?screen|text\s+overlay|captions?)$/i;

const PROTECTIVE_NEGATIVE_MODIFIER_RE =
  /\b(?:missing|wrong|broken|distorted|deformed|extra|mutated|blurry|cropped[- ]head|badly[- ]cropped|awkwardly[- ]cropped|cropped[- ]out|out[- ]of[- ]frame|hallucinated|smeared|merging[- ]into|bad|moving[- ]lips?|mouth[- ]flapping|open[- ]mouth|lip[- ]movement|talking[- ]mouth|swapped|flipped|mirrored|reversed|clipping|penetrating|floating|detached|duplicate|melted|warped|opposite[- ]side|wrong[- ]side|wrong[- ]hand|unpinned|drifting|bleeding)\b/i;

const MOUTH_LOCK_TARGET_RE = /\bmoving\s+lips?\s+on\s+.+/i;

const SALIENT_TRAIT_STOPWORDS = new Set<string>([
  'a', 'an', 'the', 'and', 'or', 'of', 'on', 'in', 'with', 'without', 'at', 'to', 'for',
  'from', 'by', 'as', 'is', 'are', 'no', 'not', 'style', 'character', 'person', 'figure',
  'wearing', 'dressed', 'look', 'looking', 'very', 'ultra', 'clean', 'sharp', 'crisp',
  'flat', 'soft', 'dark', 'light', 'bright', 'deep', 'pale', 'long', 'short', 'big',
  'small', 'tall', 'thin', 'thick', 'high', 'low', 'front', 'back', 'side', 'face',
  'eyes', 'head', 'body', 'hand', 'hands', 'arms', 'legs', 'skin', 'tone', 'color',
  'colors', 'outline', 'linework', 'anime', '2d', 'cel', 'shaded', 'shading', 'drawn',
  'hero', 'psychic', 'school', 'boy', 'girl', 'man', 'woman', 'young', 'adult', 'old',
  'teen', 'student', 'plain', 'simple', 'classic', 'modern', 'vintage', 'matching',
  'shadow', 'shadows',
]);

const SALIENT_TRAIT_NOUNS = new Set<string>([
  'bald', 'hair', 'hairline', 'glasses', 'spectacles', 'goggles', 'visor', 'cape',
  'cloak', 'jumpsuit', 'suit', 'uniform', 'gakuran', 'kimono', 'robe', 'armor',
  'jacket', 'coat', 'hoodie', 'hood', 'scarf', 'gloves', 'gauntlets', 'gauntlet',
  'boots', 'shoes', 'sneakers', 'belt', 'helmet', 'mask', 'antennae', 'antenna',
  'pins', 'hairpin', 'earrings', 'earring', 'necklace', 'pendant', 'tie', 'skirt',
  'dress', 'trousers', 'pants', 'beard', 'mustache', 'freckles', 'scar', 'tattoo',
  'wings', 'horns', 'tail', 'hat', 'cap', 'blade', 'sword', 'katana', 'sabre',
  'dagger', 'spear', 'rifle', 'pistol', 'holster', 'sheath', 'scabbard', 'pauldron',
  'cuirass', 'greaves', 'bracer', 'shield', 'eyepatch', 'monocle', 'armband',
  'prosthetic', 'torch', 'lantern', 'briefcase', 'watch', 'bracelet', 'cuff',
  'badge', 'satchel', 'strap',
  'apron', 'vest', 'ribbon', 'bomber', 'braid', 'braids', 'bob', 'curls',
  'stubble', 'trench', 'cardigan', 'clipboard', 'notepad', 'ledger', 'keyring',
  'key', 'staff', 'beacon', 'spool', 'whistle', 'tube',
  'pink', 'magenta', 'green', 'yellow', 'red', 'blue', 'purple', 'white', 'black',
  'orange', 'silver', 'blonde', 'crimson', 'gold', 'teal',
  'indigo', 'ochre', 'amber', 'auburn', 'copper', 'espresso', 'ivory', 'scarlet',
  'burgundy', 'charcoal', 'honey', 'grey', 'gray',
]);

const LOWER_BODY_CLAUSE_RE =
  /\b(?:boots?|shoes?|sneakers?|sandals?|heels?|socks?|ankles?|trousers|pants|slacks|calf|mid[- ]?calf|footwear|kneepads?|shin\s+guards?)\b/i;

const ACTION_LOWER_BODY_OVERRIDE_RE =
  /\b(?:boots?|shoes?|feet|foot|kick(?:s|ed|ing)?|full[- ]?body|head[- ]?to[- ]?toe|step(?:s|ped|ping)?|stomp(?:s|ed|ing)?|walking\s+away|running\s+away|wide\s+stance)\b/i;

const CLOSE_UP_LOWER_BODY_OVERRIDE_RE =
  /\b(?:full[- ]?body|head[- ]?to[- ]?toe|kick(?:s|ed|ing)?|feet\s+(?:in|enter|planted)|wide\s+stance)\b/i;

const CLOSE_UP_SHOT_TYPES = new Set<string>([
  'close_up',
  'extreme_close_up',
  'medium_close_up',
]);

const TIGHT_OR_OTS_SHOT_TYPES = new Set<string>([
  'close_up',
  'extreme_close_up',
  'medium_close_up',
  'over_shoulder',
  'over_the_shoulder',
]);

const CLIMAX_LOOK_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'high-contrast impact frames', regex: /\bhigh[- ]?contrast\s+impact\s+frames?\b/gi },
  { label: 'impact frames', regex: /\bimpact\s+frames?\b/gi },
  { label: 'painterly dust clouds', regex: /\bpainterly\s+dust\s+clouds?\b/gi },
  { label: 'dust clouds', regex: /\bdust\s+clouds?\b/gi },
  { label: 'punch impacts', regex: /\bpunch\s+impacts?\b/gi },
  { label: 'psychic lightning', regex: /\bpsychic\s+lightning\b/gi },
  { label: 'blast waves', regex: /\bblast\s+waves?\b/gi },
  { label: 'shockwave', regex: /\bshockwaves?\b/gi },
  { label: 'explosion', regex: /\bexplosions?\b/gi },
  { label: 'energy blast', regex: /\benergy\s+blasts?\b/gi },
  { label: 'shattering crater', regex: /\bshattering\s+craters?\b/gi },
  { label: 'speed lines', regex: /\bspeed\s+lines?\b/gi },
];

const ACTIVE_IMPACT_VERB_RE =
  /\b(?:slams?|explod(?:e|es|ed|ing)|shatters?|blasts?|clashes?|detonat(?:e|es|ed|ing)|collid(?:e|es|ed|ing)|punches?\s+through|strikes?|smashes?|erupts?|shockwave\s+hits?|impacts?\s+into)\b/i;

const CALM_OR_NEGATED_SETUP_RE =
  /\b(?:no\s+explosion|no\s+shockwave|no\s+visible\s+energy\s+aura|before\s+contact|standoff|yawns?\s+lazily|yawning|bored|deadpan|calm(?:ly)?|quiet(?:ly)?|still|waiting|stares?\s+blankly|pre[- ]?contact|casual(?:ly)?|unbothered)\b/i;

const MID_CLIP_CUT_RE =
  /\b(?:quick|hard|fast|smash|whip|jump)\s+cut\s+to\b/i;

const FIRST_THEN_CUT_RE =
  /\bfirst,\s+[\s\S]*?\b(?:then|quick|hard|fast|smash)\s+cut\s+to\b/i;

const NEGATION_CLAUSE_RE =
  /\b(?:avoid|negative(?:\s+prompt)?|exclude|excluding|without|zero|no|not|never)\b(?!-)[^.;\n]*/gi;

const ANIME_STYLE_RE =
  /\b(?:anime|sakuga|2d\s*cel|cel[- ]?shad(?:ed|ing)|hand[- ]?drawn|manga|ink\s*linework)\b/i;

const NON_ANIME_MEDIUM_RE =
  /\b(?:3d\s*cgi|3d_cgi|stop[- ]motion|claymation|2\.5d|2_5d_illustrated|gouache|painterly|live[- ]action|live_action_cinema|archival\s+documentary|archival_documentary|16mm\s+archival)\b/i;

const EXPLICIT_2D_ANIME_LEAD_RE =
  /\b(?:2d\s*anime|2d_anime|anime|sakuga|manga|2d\s*cel)\b/i;

const MIRROR_REFLECTION_RE = /\b(?:mirror(?:ed|s|ing)?|reflection|reflected)\b/i;

const HAS_SIDE_LANDMARK_RE =
  /\b(?:left|right)[- ]+(?:hip|shoulder|hand|wrist|eye|temple|ear|arm|lapel|pocket|cheek|forearm|ankle)\b/i;

const SIDE_LANDMARK_RE =
  /\b(left|right)[- ]+(hip|shoulder|hand|wrist|eye|temple|ear|arm|lapel|pocket|cheek|forearm|ankle)\b/gi;

const CHIRALITY_PROP_RE =
  /\b(blade|sword|katana|holster|sheath|scabbard|shield|badge|watch|cuff|bracelet|hairpin|pin|lantern|torch|satchel|earpiece|scar|eyepatch|strap|bag|tag)\b/gi;

const LEADING_SFX_PREFIX_RE = /^(?:SFX|Foley|Sound|Audio)\s*:\s*/i;

const DANGLING_TAIL_WORDS_RE =
  /(?:\s+(?:and|or|the|a|an|to|of|with|in|on|from|into|at|by|while))+$/i;

const DEEP_TWO_SHOT_RE =
  /\b(?:two[- ]?shot|both\s+characters|side[- ]?by[- ]?side|across\s+the\s+(?:room|street|alley|courtyard)|distant\s+background|foreground\s+and\s+background|in\s+the\s+distance)\b/i;

const DIALOGUE_SPEAKER_RE =
  /(?:^|[\n/])\s*([A-Z][A-Za-z0-9 _.'-]{1,24})\s*:\s*["“]([^"”]{2,240})["”]/g;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const MEDIUM_BOUNDARY_RES = new Map<string, RegExp>(
  Array.from(MEDIUM_BOUNDARY_GUARDRAIL_SET).map((phrase) => [
    phrase,
    new RegExp(`\\b${escapeRegex(phrase)}\\b`, 'i'),
  ])
);

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function stripNegatedClauses(text: string): string {
  if (!text) return '';
  return text.replace(NEGATION_CLAUSE_RE, ' ');
}

function normalizeMediumPhrase(clause: string): string {
  return normalizeText(
    clause
      .replace(/^(?:no|avoid|without)\s+/i, '')
      .replace(/-/g, ' ')
  );
}

function isMediumBoundaryGuardrail(clause: string): boolean {
  const norm = normalizeMediumPhrase(clause);
  return MEDIUM_BOUNDARY_GUARDRAIL_SET.has(norm);
}

function splitCommaClauses(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function isUniversalNegativeClause(clause: string): boolean {
  const norm = normalizeText(clause);
  if (!norm) return true;
  if (UNIVERSAL_NEGATIVE_ALLOWLIST.has(norm)) return true;
  return UNIVERSAL_NEGATIVE_SUBSTRING_RE.test(norm);
}

function isProtectiveNegativeClause(clause: string): boolean {
  const norm = normalizeText(clause);
  if (!norm) return false;
  return PROTECTIVE_NEGATIVE_MODIFIER_RE.test(norm);
}

function extractTraitTokens(text: string): {
  phrase: string;
  rawNonNegatedText: string;
  nonNegatedMediumText: string;
  words: Set<string>;
  salientNouns: Set<string>;
  bigrams: Set<string>;
} {
  const phrase = normalizeText(text.replace(/[^a-zA-Z0-9\s-]/g, ' '));
  const rawNonNegatedText = stripNegatedClauses(text);
  const nonNegatedMediumText = normalizeText(
    rawNonNegatedText
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .replace(/-/g, ' ')
  );
  const rawWords = phrase
    .split(/[\s-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !SALIENT_TRAIT_STOPWORDS.has(w));
  const words = new Set(rawWords);
  const salientNouns = new Set<string>();
  const bigrams = new Set<string>();

  for (const w of rawWords) {
    if (SALIENT_TRAIT_NOUNS.has(w)) {
      salientNouns.add(w);
    }
  }
  const simpleParts = phrase.split(/[\s-]+/).filter(Boolean);
  for (let i = 0; i < simpleParts.length - 1; i += 1) {
    const a = simpleParts[i];
    const b = simpleParts[i + 1];
    if (a.length >= 2 && b.length >= 2) {
      bigrams.add(`${a} ${b}`);
    }
  }

  return { phrase, rawNonNegatedText, nonNegatedMediumText, words, salientNouns, bigrams };
}

function extractChiralityClausePairs(
  text: string
): Array<{ side: 'left' | 'right'; landmark: string; traits: Set<string> }> {
  if (!text || !HAS_SIDE_LANDMARK_RE.test(text)) return [];
  const pairs: Array<{ side: 'left' | 'right'; landmark: string; traits: Set<string> }> = [];
  const subClauses = text.split(CHIRALITY_CLAUSE_SPLIT_RE);

  for (const subClause of subClauses) {
    if (!HAS_SIDE_LANDMARK_RE.test(subClause)) continue;
    SIDE_LANDMARK_RE.lastIndex = 0;
    const landmarks: Array<{ side: 'left' | 'right'; landmark: string; index: number }> = [];
    let lmMatch: RegExpExecArray | null;
    while ((lmMatch = SIDE_LANDMARK_RE.exec(subClause)) !== null) {
      landmarks.push({
        side: lmMatch[1].toLowerCase() === 'right' ? 'right' : 'left',
        landmark: lmMatch[2].toLowerCase(),
        index: lmMatch.index,
      });
    }
    if (landmarks.length === 0) continue;

    const buckets = landmarks.map((lm) => ({
      side: lm.side,
      landmark: lm.landmark,
      traits: new Set<string>(),
    }));
    const tokenRe = /[a-zA-Z0-9-]+/g;
    let tokMatch: RegExpExecArray | null;
    while ((tokMatch = tokenRe.exec(subClause)) !== null) {
      const tokIndex = tokMatch.index;
      for (const part of tokMatch[0].toLowerCase().split('-')) {
        if (part.length < 2) continue;
        CHIRALITY_PROP_RE.lastIndex = 0;
        const propExec = CHIRALITY_PROP_RE.exec(part);
        const isPropOrSalient =
          SALIENT_TRAIT_NOUNS.has(part) ||
          Boolean(propExec && propExec[0].length === part.length);
        if (!isPropOrSalient) continue;
        let nearestIdx = 0;
        let nearestDist = Math.abs(tokIndex - landmarks[0].index);
        for (let j = 1; j < landmarks.length; j += 1) {
          const dist = Math.abs(tokIndex - landmarks[j].index);
          if (dist < nearestDist) {
            nearestIdx = j;
            nearestDist = dist;
          }
        }
        if (nearestDist <= 80) {
          buckets[nearestIdx].traits.add(part);
        }
      }
    }
    pairs.push(...buckets);
  }
  return pairs;
}

function chiralityClauseCollidesWithCharacter(
  normClause: string,
  otherPositive: ReturnType<typeof extractTraitTokens>
): boolean {
  const negPairs = extractChiralityClausePairs(normClause);
  if (negPairs.length === 0) return false;
  const posPairs = extractChiralityClausePairs(otherPositive.rawNonNegatedText);
  if (posPairs.length === 0) return false;

  for (const neg of negPairs) {
    if (neg.traits.size === 0) continue;
    for (const pos of posPairs) {
      if (pos.landmark !== neg.landmark || pos.side !== neg.side) continue;
      for (const trait of neg.traits) {
        if (pos.traits.has(trait)) {
          return true;
        }
      }
    }
  }
  return false;
}

function mediumBoundaryCollidesWithCharacter(
  clause: string,
  otherPositive: ReturnType<typeof extractTraitTokens>
): boolean {
  const key = normalizeMediumPhrase(clause);
  const re = MEDIUM_BOUNDARY_RES.get(key);
  if (!re) return false;
  return re.test(otherPositive.nonNegatedMediumText);
}

function negativeClauseCollidesWithCharacter(
  clause: string,
  otherPositive: ReturnType<typeof extractTraitTokens>
): boolean {
  const normClause = normalizeText(clause.replace(/^(?:no|avoid|without)\s+/i, ''));
  if (!normClause || normClause.length < 3) return false;
  if (isProtectiveNegativeClause(clause)) {
    return false;
  }
  if (isMediumBoundaryGuardrail(clause) || isMediumBoundaryGuardrail(normClause)) {
    return mediumBoundaryCollidesWithCharacter(clause, otherPositive);
  }
  if (
    isUniversalNegativeClause(clause) ||
    isUniversalNegativeClause(normClause)
  ) {
    return false;
  }

  // Chirality side-parity protection: opposite-side or unanchored-side prop guardrails never collide.
  if (HAS_SIDE_LANDMARK_RE.test(normClause)) {
    return chiralityClauseCollidesWithCharacter(normClause, otherPositive);
  }

  const clauseTokens = extractTraitTokens(normClause);
  const rawWordCount = normClause.split(/[\s-]+/).filter(Boolean).length;

  // Antonym pairs & bare trait anchors (avoid false-colliding "blonde hair" vs "dark hair")
  if (
    /^(?:hair|hair\s+on\s+head|head\s+hair)$/i.test(normClause) &&
    otherPositive.salientNouns.has('hair')
  ) {
    return true;
  }
  if (
    /^(?:bald|bald\s+head)$/i.test(normClause) &&
    otherPositive.salientNouns.has('bald')
  ) {
    return true;
  }
  if (
    /\bclean[- ]shaven\b/i.test(normClause) &&
    (otherPositive.salientNouns.has('beard') || otherPositive.salientNouns.has('mustache'))
  ) {
    return true;
  }
  if (
    /\b(?:beard|mustache)\b/i.test(normClause) &&
    /\bclean[- ]shaven\b/i.test(otherPositive.phrase)
  ) {
    return true;
  }

  // Single-word exact salient trait check (e.g. "glasses", "cape", "bald", "beard", "visor")
  if (
    rawWordCount === 1 &&
    clauseTokens.words.size === 1 &&
    clauseTokens.salientNouns.size === 1
  ) {
    const [onlyNoun] = clauseTokens.salientNouns;
    if (otherPositive.salientNouns.has(onlyNoun)) {
      return true;
    }
    return false;
  }

  // Word-bounded exact phrase match (requires at least one salient trait noun so generic phrases never collide)
  if (
    normClause.length >= 4 &&
    clauseTokens.salientNouns.size >= 1 &&
    new RegExp(`\\b${escapeRegex(normClause)}\\b`, 'i').test(otherPositive.phrase)
  ) {
    return true;
  }

  // High-specificity multi-word trait checks:
  // 1) Shared bigram with no stopwords and at least one SALIENT_TRAIT_NOUNS
  for (const bg of clauseTokens.bigrams) {
    if (!otherPositive.bigrams.has(bg)) continue;
    const [a, b] = bg.split(' ');
    if (
      a &&
      b &&
      !SALIENT_TRAIT_STOPWORDS.has(a) &&
      !SALIENT_TRAIT_STOPWORDS.has(b) &&
      (SALIENT_TRAIT_NOUNS.has(a) || SALIENT_TRAIT_NOUNS.has(b))
    ) {
      return true;
    }
  }

  // 2) >= 2 shared SALIENT_TRAIT_NOUNS (e.g. color + garment/anatomy like "scarlet bomber", "blonde hair", "white cape")
  let sharedSalientCount = 0;
  for (const noun of clauseTokens.salientNouns) {
    if (otherPositive.salientNouns.has(noun)) {
      sharedSalientCount += 1;
      if (sharedSalientCount >= 2) {
        return true;
      }
    }
  }

  return false;
}

export function resolveCharacterVariantForShot(
  char: ForgeWorldAsset,
  shot: Pick<ForgeShotCard, 'character_state_map' | 'wardrobe_variant_label'>
): ForgeWorldAsset['state_variants'][number] | undefined {
  const mappedLabel = shot.character_state_map?.[char.id]?.trim();
  const targetLabel = mappedLabel || shot.wardrobe_variant_label?.trim() || '';
  if (!targetLabel) return undefined;
  const targetLower = targetLabel.toLowerCase();
  return char.state_variants.find(
    (v) => v.label.trim().toLowerCase() === targetLower
  );
}

export function buildCharacterPositiveText(
  char: ForgeWorldAsset,
  characterStateMap?: Record<string, string> | null,
  fallbackWardrobeLabel?: string | null
): string {
  const variant = resolveCharacterVariantForShot(char, {
    character_state_map: characterStateMap ?? undefined,
    wardrobe_variant_label: fallbackWardrobeLabel ?? null,
  });
  return [
    char.name,
    char.role_tag,
    char.visual_prompt,
    variant?.label ?? '',
    variant?.promptDelta ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

export interface SanitizeNegativeResult {
  sanitizedNegativePrompt: string;
  strippedClauses: StrippedNegativeClause[];
}

export function sanitizeMergedNegativePrompt(params: {
  baseNegatives?: ReadonlyArray<string>;
  taggedCharacters: ReadonlyArray<ForgeWorldAsset>;
  characterStateMap?: Record<string, string> | null;
  fallbackWardrobeLabel?: string | null;
  primaryMedium?: string | null;
}): SanitizeNegativeResult {
  const {
    baseNegatives = [],
    taggedCharacters,
    characterStateMap,
    fallbackWardrobeLabel,
    primaryMedium,
  } = params;

  const kept: string[] = [];
  const seenLower = new Set<string>();
  const strippedClauses: StrippedNegativeClause[] = [];
  const seenStrippedKeys = new Set<string>();

  const pushUnique = (clause: string) => {
    const clean = clause.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seenLower.has(key)) return;
    seenLower.add(key);
    kept.push(clean);
  };

  if (taggedCharacters.length === 0) {
    for (const rawBase of baseNegatives) {
      for (const clause of splitCommaClauses(rawBase)) {
        pushUnique(clause);
      }
    }
    return {
      sanitizedNegativePrompt: kept.join(', '),
      strippedClauses,
    };
  }

  const positiveByChar = taggedCharacters.map((char) => ({
    char,
    tokens: extractTraitTokens(
      buildCharacterPositiveText(char, characterStateMap, fallbackWardrobeLabel)
    ),
  }));
  const mediumTokens = primaryMedium?.trim()
    ? extractTraitTokens(primaryMedium.replace(/_/g, ' '))
    : null;

  // Single-pass tagged clause list so each clause retains its exact origin
  // (null = shot-level / lens_lut base negative; char.id = character sheet negative).
  const taggedEntries: Array<{
    clause: string;
    sourceCharacterId: string | null;
    sourceCharacterName: string;
  }> = [];

  for (const rawBase of baseNegatives) {
    for (const clause of splitCommaClauses(rawBase)) {
      taggedEntries.push({
        clause,
        sourceCharacterId: null,
        sourceCharacterName: 'Shot Negatives',
      });
    }
  }

  for (const char of taggedCharacters) {
    for (const clause of splitCommaClauses(char.negative_prompt)) {
      taggedEntries.push({
        clause,
        sourceCharacterId: char.id,
        sourceCharacterName: char.name,
      });
    }
  }

  if (taggedCharacters.length === 1) {
    const solo = positiveByChar[0];
    for (const entry of taggedEntries) {
      const isMediumGuardrail = isMediumBoundaryGuardrail(entry.clause);
      if (
        isProtectiveNegativeClause(entry.clause) ||
        (!isMediumGuardrail && isUniversalNegativeClause(entry.clause))
      ) {
        pushUnique(entry.clause);
        continue;
      }
      // On solo shots: scrub base/shot/world negatives colliding with solo character traits OR primaryMedium,
      // while preserving Rule A for the solo character's own protective negative clauses unless directly colliding with primaryMedium.
      const collidesWithSolo =
        entry.sourceCharacterId === null &&
        (isMediumGuardrail
          ? mediumBoundaryCollidesWithCharacter(entry.clause, solo.tokens)
          : negativeClauseCollidesWithCharacter(entry.clause, solo.tokens));
      const collidesWithMedium =
        Boolean(mediumTokens) &&
        isMediumGuardrail &&
        mediumBoundaryCollidesWithCharacter(entry.clause, mediumTokens!);

      if (collidesWithSolo || collidesWithMedium) {
        const dedupKey = `${entry.sourceCharacterId ?? 'shot'}::${entry.clause.toLowerCase()}`;
        if (!seenStrippedKeys.has(dedupKey)) {
          seenStrippedKeys.add(dedupKey);
          strippedClauses.push({
            clause: entry.clause,
            sourceCharacterId: entry.sourceCharacterId,
            sourceCharacterName: entry.sourceCharacterName,
            collidedWithCharacterName: collidesWithMedium && !collidesWithSolo
              ? `${primaryMedium} medium`
              : solo.char.name,
          });
        }
      } else {
        pushUnique(entry.clause);
      }
    }
    return {
      sanitizedNegativePrompt: kept.join(', '),
      strippedClauses,
    };
  }

  for (const entry of taggedEntries) {
    const isMediumGuardrail = isMediumBoundaryGuardrail(entry.clause);
    if (
      isProtectiveNegativeClause(entry.clause) ||
      (!isMediumGuardrail && isUniversalNegativeClause(entry.clause))
    ) {
      pushUnique(entry.clause);
      continue;
    }

    let collidedWith: ForgeWorldAsset | null = null;
    for (const target of positiveByChar) {
      // Rule A: Never self-collide a character's negative against their own traits.
      if (
        entry.sourceCharacterId !== null &&
        target.char.id === entry.sourceCharacterId
      ) {
        continue;
      }
      if (
        isMediumGuardrail
          ? mediumBoundaryCollidesWithCharacter(entry.clause, target.tokens)
          : negativeClauseCollidesWithCharacter(entry.clause, target.tokens)
      ) {
        collidedWith = target.char;
        break;
      }
    }

    if (collidedWith) {
      const dedupKey = `${entry.sourceCharacterId ?? 'shot'}::${entry.clause.toLowerCase()}`;
      if (!seenStrippedKeys.has(dedupKey)) {
        seenStrippedKeys.add(dedupKey);
        strippedClauses.push({
          clause: entry.clause,
          sourceCharacterId: entry.sourceCharacterId,
          sourceCharacterName: entry.sourceCharacterName,
          collidedWithCharacterName: collidedWith.name,
        });
      }
    } else {
      pushUnique(entry.clause);
    }
  }

  return {
    sanitizedNegativePrompt: kept.join(', '),
    strippedClauses,
  };
}

export interface CleanWorkspaceNegativesResult {
  worldAssets: ForgeWorldAsset[];
  shots: ForgeShotCard[];
  modifiedWorldAssets: ForgeWorldAsset[];
  modifiedShots: ForgeShotCard[];
  removedClausesCount: number;
}

export function cleanCollidingNegativesAcrossWorkspace(input: {
  shots: ReadonlyArray<ForgeShotCard>;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  targetShotId?: string;
  rewriteMouthLockPhrases?: boolean;
}): CleanWorkspaceNegativesResult {
  const { shots, worldAssets, targetShotId, rewriteMouthLockPhrases = false } = input;
  const assetById = new Map<string, ForgeWorldAsset>(
    worldAssets.map((asset) => [asset.id, asset])
  );
  const shotsToInspect = targetShotId
    ? shots.filter((s) => s.id === targetShotId)
    : shots;

  const stripByAssetId = new Map<string, Set<string>>();
  const stripByShotId = new Map<string, Set<string>>();

  for (const shot of shotsToInspect) {
    const taggedChars: ForgeWorldAsset[] = [];
    for (const id of shot.character_asset_ids) {
      const asset = assetById.get(id);
      if (asset && asset.asset_type === 'character') {
        taggedChars.push(asset);
      }
    }
    if (taggedChars.length < 2) continue;

    const sanitized = sanitizeMergedNegativePrompt({
      baseNegatives: [shot.negative_prompt],
      taggedCharacters: taggedChars,
      characterStateMap: shot.character_state_map,
      fallbackWardrobeLabel: shot.wardrobe_variant_label,
    });

    for (const item of sanitized.strippedClauses) {
      const clauseKey = item.clause.trim().toLowerCase();
      if (!clauseKey) continue;
      if (item.sourceCharacterId !== null && item.sourceCharacterId !== undefined) {
        const set = stripByAssetId.get(item.sourceCharacterId) ?? new Set<string>();
        set.add(clauseKey);
        stripByAssetId.set(item.sourceCharacterId, set);
      } else {
        const set = stripByShotId.get(shot.id) ?? new Set<string>();
        set.add(clauseKey);
        stripByShotId.set(shot.id, set);
      }
    }
  }

  const nowIso = new Date().toISOString();
  let removedClausesCount = 0;
  const modifiedWorldAssets: ForgeWorldAsset[] = [];
  const nextWorldAssets = worldAssets.map((asset) => {
    const toStrip = stripByAssetId.get(asset.id);
    const shouldCheckMouthLock =
      rewriteMouthLockPhrases && asset.asset_type === 'character';
    if ((!toStrip || toStrip.size === 0) && !shouldCheckMouthLock) return asset;

    const originalClauses = splitCommaClauses(asset.negative_prompt);
    const cleanedClauses: string[] = [];
    const seenLower = new Set<string>();
    let changed = false;
    for (const clause of originalClauses) {
      if (toStrip && toStrip.has(clause.toLowerCase())) {
        removedClausesCount += 1;
        changed = true;
        continue;
      }
      if (shouldCheckMouthLock && MOUTH_LOCK_TARGET_RE.test(clause)) {
        const replacement = 'open mouth flapping';
        if (!seenLower.has(replacement)) {
          seenLower.add(replacement);
          cleanedClauses.push(replacement);
        }
        changed = true;
      } else {
        const key = clause.toLowerCase();
        if (!seenLower.has(key)) {
          seenLower.add(key);
          cleanedClauses.push(clause);
        }
      }
    }
    if (!changed) return asset;
    const nextNegative = cleanedClauses.join(', ');
    if (nextNegative === asset.negative_prompt) return asset;
    const updatedAsset: ForgeWorldAsset = {
      ...asset,
      negative_prompt: nextNegative,
      updated_at: nowIso,
    };
    modifiedWorldAssets.push(updatedAsset);
    return updatedAsset;
  });

  const modifiedShots: ForgeShotCard[] = [];
  const nextShots = shots.map((shot) => {
    const toStrip = stripByShotId.get(shot.id);
    const shouldInspectMouthLock =
      rewriteMouthLockPhrases && (!targetShotId || shot.id === targetShotId);
    if ((!toStrip || toStrip.size === 0) && !shouldInspectMouthLock) return shot;

    const originalClauses = splitCommaClauses(shot.negative_prompt);
    const cleanedClauses: string[] = [];
    const seenLower = new Set<string>();
    let changed = false;
    for (const clause of originalClauses) {
      if (toStrip && toStrip.has(clause.toLowerCase())) {
        removedClausesCount += 1;
        changed = true;
        continue;
      }
      if (shouldInspectMouthLock && MOUTH_LOCK_TARGET_RE.test(clause)) {
        const replacement = 'open mouth flapping';
        if (!seenLower.has(replacement)) {
          seenLower.add(replacement);
          cleanedClauses.push(replacement);
        }
        changed = true;
      } else {
        const key = clause.toLowerCase();
        if (!seenLower.has(key)) {
          seenLower.add(key);
          cleanedClauses.push(clause);
        }
      }
    }
    if (!changed) return shot;
    const nextNegative = cleanedClauses.join(', ');
    if (nextNegative === shot.negative_prompt) return shot;
    const updatedShot: ForgeShotCard = {
      ...shot,
      negative_prompt: nextNegative,
      updated_at: nowIso,
    };
    modifiedShots.push(updatedShot);
    return updatedShot;
  });

  return {
    worldAssets: nextWorldAssets,
    shots: nextShots,
    modifiedWorldAssets,
    modifiedShots,
    removedClausesCount,
  };
}

export function pruneCharacterPromptForFraming(
  visualPrompt: string,
  shotType: string,
  cameraMotion: string,
  shotActionPrompt: string
): string {
  const cleanPrompt = visualPrompt.trim();
  if (!cleanPrompt) return '';

  const normalizedShotType = shotType.trim().toLowerCase();
  const normalizedMotion = cameraMotion.trim().toLowerCase();
  const isCloseUp = CLOSE_UP_SHOT_TYPES.has(normalizedShotType);
  const isTightOrOts =
    TIGHT_OR_OTS_SHOT_TYPES.has(normalizedShotType) ||
    normalizedMotion.includes('push_in');

  if (!isTightOrOts) {
    return cleanPrompt;
  }

  const hasLowerBodyOverride = isCloseUp
    ? CLOSE_UP_LOWER_BODY_OVERRIDE_RE.test(shotActionPrompt)
    : ACTION_LOWER_BODY_OVERRIDE_RE.test(shotActionPrompt);

  if (hasLowerBodyOverride) {
    return cleanPrompt;
  }

  const clauses = cleanPrompt
    .split(/(?<=[,;])\s+|\s*,\s*|\s*;\s*/)
    .map((segment) => segment.replace(/[,;]+$/, '').trim())
    .filter(Boolean);

  const kept = clauses.filter((clause) => !LOWER_BODY_CLAUSE_RE.test(clause));
  if (kept.length === 0) return cleanPrompt;
  return kept.join(', ');
}

export interface ScrubLookClimaxResult {
  cleanedLookText: string;
  suppressedTokens: string[];
}

export function scrubPrematureClimaxFromLook(
  lookText: string,
  shotActionPrompt: string,
  shotSfxPrompt: string
): ScrubLookClimaxResult {
  const original = lookText.trim();
  if (!original) {
    return { cleanedLookText: '', suppressedTokens: [] };
  }

  const combinedBeat = `${shotActionPrompt} ${shotSfxPrompt}`.trim();
  const hasCalmOrNegatedCue = CALM_OR_NEGATED_SETUP_RE.test(combinedBeat);
  const scrubbedNegatedBeat = combinedBeat.replace(
    /\bno\s+(?:explosion|shockwave|impact|visible\s+energy\s+aura|blast|clashes?)\b/gi,
    ''
  );
  const hasActiveImpactVerb = ACTIVE_IMPACT_VERB_RE.test(scrubbedNegatedBeat);

  if (hasActiveImpactVerb && !hasCalmOrNegatedCue) {
    return { cleanedLookText: original, suppressedTokens: [] };
  }
  if (!hasCalmOrNegatedCue && hasActiveImpactVerb) {
    return { cleanedLookText: original, suppressedTokens: [] };
  }

  const suppressedTokens: string[] = [];
  let cleaned = original;

  for (const pattern of CLIMAX_LOOK_PATTERNS) {
    pattern.regex.lastIndex = 0;
    if (pattern.regex.test(cleaned)) {
      suppressedTokens.push(pattern.label);
      pattern.regex.lastIndex = 0;
      cleaned = cleaned.replace(pattern.regex, '');
    }
  }

  if (suppressedTokens.length === 0) {
    return { cleanedLookText: original, suppressedTokens: [] };
  }

  const normalizedCleanup = cleaned
    .replace(/\(\s*\)/g, '')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s*;\s*;+/g, '; ')
    .replace(/^\s*[,;:.–—-]+\s*/, '')
    .replace(/\s*[,;:.–—-]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    cleanedLookText: normalizedCleanup,
    suppressedTokens: Array.from(new Set(suppressedTokens)),
  };
}

export function detectInternalEditorialCut(
  shot: Pick<ForgeShotCard, 'visual_prompt' | 'dialogue_line' | 'duration_seconds'>
): { hasCut: boolean; reason: string } {
  const prompt = shot.visual_prompt ?? '';
  const dialogue = shot.dialogue_line ?? '';
  const duration = Number.isFinite(Number(shot.duration_seconds))
    ? Number(shot.duration_seconds)
    : 5;

  if (FIRST_THEN_CUT_RE.test(prompt) || MID_CLIP_CUT_RE.test(prompt)) {
    return {
      hasCut: true,
      reason:
        'Prompt requests an internal editorial cut inside a single generated clip, which causes morphing artifacts.',
    };
  }

  DIALOGUE_SPEAKER_RE.lastIndex = 0;
  const speakers = new Set<string>();
  let match: RegExpExecArray | null;
  while ((match = DIALOGUE_SPEAKER_RE.exec(dialogue)) !== null) {
    speakers.add((match[1] ?? '').trim().toLowerCase());
  }
  if (speakers.size >= 2 && duration < 6) {
    return {
      hasCut: true,
      reason: `Two distinct speakers inside a ${duration.toFixed(1)}s shot risks lip-sync bleeding between faces.`,
    };
  }

  return { hasCut: false, reason: '' };
}

function formatChildVisual(text: string): string {
  return text
    .replace(/^first,\s*/i, '')
    .replace(/^then,?\s*/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[,\s;]+$/, '')
    .trim();
}

function pickMatchingCharacterIds(
  text: string,
  candidates: ReadonlyArray<ForgeWorldAsset>
): string[] {
  if (candidates.length === 0 || !text.trim()) return [];
  const lower = text.toLowerCase();
  const matched: string[] = [];
  for (const char of candidates) {
    const fullName = char.name.trim().toLowerCase();
    const tokens = fullName
      .split(/[\s-]+/)
      .map((t) => t.replace(/[^a-z0-9]/g, ''))
      .filter((t) => t.length >= 3);
    if (
      (fullName.length >= 3 && lower.includes(fullName)) ||
      tokens.some((tok) => new RegExp(`\\b${tok}\\b`, 'i').test(lower))
    ) {
      matched.push(char.id);
    }
  }
  return matched;
}

export function splitInternalCutShot(
  shot: ForgeShotCard,
  taggedCharacters: ReadonlyArray<ForgeWorldAsset> = []
): [ForgeShotDraft, ForgeShotDraft] {
  const rawDuration = Number.isFinite(Number(shot.duration_seconds))
    ? Number(shot.duration_seconds)
    : 5;
  const halfDuration = Math.max(2.5, Math.round((rawDuration / 2) * 2) / 2);

  const prompt = shot.visual_prompt.trim();
  const cutMatch = prompt.match(/\b(?:quick|hard|fast|smash|whip|jump)\s+cut\s+to\b[:,\s-]*/i);

  let visualA = prompt;
  let visualB = prompt;

  if (cutMatch && cutMatch.index !== undefined) {
    visualA = formatChildVisual(prompt.slice(0, cutMatch.index));
    visualB = formatChildVisual(prompt.slice(cutMatch.index + cutMatch[0].length));
  } else {
    const sentences = prompt
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length >= 2) {
      const mid = Math.ceil(sentences.length / 2);
      visualA = formatChildVisual(sentences.slice(0, mid).join(' '));
      visualB = formatChildVisual(sentences.slice(mid).join(' '));
    }
  }

  let dialogueA = shot.dialogue_line;
  let dialogueB = '';
  let speakerA = shot.speaker_name;
  let speakerB = '';

  const speakerMatches: Array<{ speaker: string; line: string }> = [];
  DIALOGUE_SPEAKER_RE.lastIndex = 0;
  let dMatch: RegExpExecArray | null;
  while ((dMatch = DIALOGUE_SPEAKER_RE.exec(shot.dialogue_line)) !== null) {
    speakerMatches.push({
      speaker: (dMatch[1] ?? '').trim(),
      line: (dMatch[2] ?? '').trim(),
    });
  }

  if (speakerMatches.length >= 2) {
    speakerA = speakerMatches[0].speaker;
    dialogueA = speakerMatches[0].line;
    speakerB = speakerMatches[1].speaker;
    dialogueB = speakerMatches.slice(1).map((m) => m.line).join(' ');
  } else {
    const quotedSegments = Array.from(
      shot.dialogue_line.matchAll(/["“]([^"”]{2,240})["”]/g)
    ).map((m) => m[1].trim());
    if (quotedSegments.length >= 2) {
      dialogueA = quotedSegments[0];
      dialogueB = quotedSegments.slice(1).join(' ');
    }
  }

  const matchedCharsA = pickMatchingCharacterIds(`${visualA} ${speakerA}`, taggedCharacters);
  const matchedCharsB = pickMatchingCharacterIds(`${visualB} ${speakerB}`, taggedCharacters);

  const charIdsA =
    matchedCharsA.length > 0 ? matchedCharsA : [...shot.character_asset_ids];
  const charIdsB =
    matchedCharsB.length > 0 ? matchedCharsB : [...shot.character_asset_ids];

  const sourceStateMap = shot.character_state_map ?? {};
  const filterStateMap = (ids: string[]): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const id of ids) {
      if (sourceStateMap[id]) {
        out[id] = sourceStateMap[id];
      }
    }
    return out;
  };

  const stateMapA = filterStateMap(charIdsA);
  const stateMapB = filterStateMap(charIdsB);

  const deliveryMode: ForgeDialogueDeliveryMode =
    shot.dialogue_delivery_mode ?? 'lip_sync';
  const densityMode: ForgePromptDensityMode =
    shot.prompt_density_mode ?? 'auto';

  const shotA: ForgeShotDraft = {
    shot_number: shot.shot_number,
    scene_slugline: shot.scene_slugline,
    shot_type: shot.shot_type,
    camera_motion: shot.camera_motion,
    aspect_ratio: shot.aspect_ratio,
    duration_seconds: halfDuration,
    target_model: shot.target_model,
    visual_prompt: visualA || prompt,
    negative_prompt: shot.negative_prompt,
    seed_used: shot.seed_used,
    sampler_cfg: shot.sampler_cfg,
    dialogue_line: dialogueA,
    speaker_name: speakerA,
    sfx_ambient_note: shot.sfx_ambient_note,
    first_frame_url: shot.first_frame_url,
    last_frame_url: null,
    links_from_prev_end_frame: shot.links_from_prev_end_frame,
    character_asset_ids: charIdsA,
    wardrobe_variant_label:
      stateMapA[charIdsA[0] ?? ''] ?? shot.wardrobe_variant_label,
    character_state_map: stateMapA,
    dialogue_delivery_mode: deliveryMode,
    prompt_density_mode: densityMode,
    location_asset_id: shot.location_asset_id,
    lens_asset_id: shot.lens_asset_id,
    human_craft_note: shot.human_craft_note
      ? `${shot.human_craft_note} (Split Shot A)`
      : 'Eye of Odin split beat A (single-focus reaction).',
    render_status: 'planned',
  };

  const shotB: ForgeShotDraft = {
    shot_number: shot.shot_number + 1,
    scene_slugline: shot.scene_slugline,
    shot_type: shot.shot_type,
    camera_motion: shot.camera_motion,
    aspect_ratio: shot.aspect_ratio,
    duration_seconds: halfDuration,
    target_model: shot.target_model,
    visual_prompt: visualB || prompt,
    negative_prompt: shot.negative_prompt,
    seed_used: shot.seed_used,
    sampler_cfg: shot.sampler_cfg,
    dialogue_line: dialogueB,
    speaker_name: speakerB,
    sfx_ambient_note: shot.sfx_ambient_note,
    first_frame_url: null,
    last_frame_url: shot.last_frame_url,
    links_from_prev_end_frame: false,
    character_asset_ids: charIdsB,
    wardrobe_variant_label:
      stateMapB[charIdsB[0] ?? ''] ?? shot.wardrobe_variant_label,
    character_state_map: stateMapB,
    dialogue_delivery_mode: deliveryMode,
    prompt_density_mode: densityMode,
    location_asset_id: shot.location_asset_id,
    lens_asset_id: shot.lens_asset_id,
    human_craft_note: shot.human_craft_note
      ? `${shot.human_craft_note} (Split Shot B)`
      : 'Eye of Odin split beat B (reverse single-focus reaction).',
    render_status: 'planned',
  };

  return [shotA, shotB];
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function stripLeadingSfxPrefix(raw: string): string {
  let clean = raw.trim();
  while (LEADING_SFX_PREFIX_RE.test(clean)) {
    clean = clean.replace(LEADING_SFX_PREFIX_RE, '').trim();
  }
  return clean;
}

function trimDanglingTail(text: string): string {
  let cur = text.replace(/[,;:\s–—-]+$/, '').replace(/\.+$/, '').trim();
  let prev = '';
  while (cur !== prev) {
    prev = cur;
    cur = cur.replace(DANGLING_TAIL_WORDS_RE, '').trim();
    cur = cur.replace(/[,;:\s–—-]+$/, '').replace(/\.+$/, '').trim();
  }
  return cur;
}

function scrubSuppressedTokensQuoteSafe(
  raw: string,
  tokens: ReadonlyArray<string>
): string {
  const cleanRaw = raw.trim();
  if (!cleanRaw || tokens.length === 0) return cleanRaw;

  const cleanedTokens = tokens
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (cleanedTokens.length === 0) return cleanRaw;

  const parts = cleanRaw.split(/("[^"]*"|“[^”]*”)/g);
  const scrubbed = parts.map((part, idx) => {
    if (idx % 2 === 1) return part;
    let text = part;
    for (const tok of cleanedTokens) {
      const escaped = escapeRegex(tok).replace(/\s+/g, '\\s+');
      text = text.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '');
    }
    return text;
  });

  const normalized = scrubbed
    .join('')
    .replace(/\(\s*\)/g, '')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s*;\s*;+/g, '; ')
    .replace(/\s*\.\s*\.+/g, '. ')
    .replace(/^\s*[,;:.–—-]+\s*/, '')
    .replace(/\s*[,;:.–—-]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (normalized === cleanRaw) return cleanRaw;
  return trimDanglingTail(normalized);
}

function trimClauseSafe(text: string, maxWords: number): string {
  const clean = text.trim();
  if (countWords(clean) <= maxWords) return clean;

  const boundaries: number[] = [];
  let inQuote: '"' | '“' | null = null;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuote === null) {
      if (ch === '"') {
        inQuote = '"';
        continue;
      }
      if (ch === '“') {
        inQuote = '“';
        continue;
      }
      if (ch === '.' || ch === ';' || ch === ',' || ch === '—') {
        if (
          ch === '.' &&
          i > 0 &&
          i < clean.length - 1 &&
          /\d/.test(clean[i - 1]) &&
          /\d/.test(clean[i + 1])
        ) {
          continue;
        }
        boundaries.push(i);
      }
    } else if (
      (inQuote === '"' && ch === '"') ||
      (inQuote === '“' && ch === '”')
    ) {
      inQuote = null;
    }
  }

  let best = '';
  for (let i = boundaries.length - 1; i >= 0; i -= 1) {
    const rawPrefix = clean.slice(0, boundaries[i]).trim();
    const candidate = /[.!?]["”]$/.test(rawPrefix)
      ? rawPrefix
      : trimDanglingTail(rawPrefix);
    if (!candidate) continue;
    if (countWords(candidate) <= maxWords) {
      best = candidate;
      break;
    }
  }

  if (best) {
    return /[.!?]$|[.!?]["”]$/.test(best) ? best : `${best}.`;
  }

  // Fallback for an unpunctuated single clause: keep whole tokens and never split quotes.
  const chunks = clean.match(/(?:"[^"]*"|“[^”]*”|\S+)/g) ?? [];
  const kept: string[] = [];
  let usedWords = 0;
  for (const chunk of chunks) {
    const isQuote = chunk.startsWith('"') || chunk.startsWith('“');
    const chunkWords = countWords(chunk);
    if (usedWords + chunkWords > maxWords) {
      if (isQuote && kept.length > 0) break;
      if (kept.length === 0) kept.push(chunk);
      break;
    }
    kept.push(chunk);
    usedWords += chunkWords;
  }
  const trimmed = trimDanglingTail(kept.join(' '));
  return trimmed ? `${trimmed}.` : '';
}

export function buildCompactI2vMotionPrompt(params: {
  shot: Pick<
    ForgeShotCard,
    | 'shot_type'
    | 'camera_motion'
    | 'visual_prompt'
    | 'dialogue_line'
    | 'speaker_name'
    | 'sfx_ambient_note'
    | 'dialogue_delivery_mode'
  >;
  characters: ReadonlyArray<ForgeWorldAsset>;
  maxWords?: number;
  suppressPositiveTokens?: ReadonlyArray<string>;
}): string {
  const maxWords = params.maxWords ?? 74;
  const { shot, characters, suppressPositiveTokens } = params;
  const framing = shot.shot_type.replace(/_/g, ' ');
  const motion = shot.camera_motion.replace(/_/g, ' ');
  const castNames = characters.map((c) => c.name.trim()).filter(Boolean);
  const delivery = shot.dialogue_delivery_mode ?? 'lip_sync';

  const segments: string[] = [
    `Animate locked start frame (${framing}, ${motion})`,
  ];

  if (castNames.length > 0) {
    segments.push(`Subjects: ${castNames.join(', ')}`);
  }

  const hasSuppressTokens = Boolean(
    suppressPositiveTokens && suppressPositiveTokens.length > 0
  );
  const rawAction = shot.visual_prompt.trim();
  const action = hasSuppressTokens
    ? scrubSuppressedTokensQuoteSafe(rawAction, suppressPositiveTokens ?? [])
    : rawAction;
  if (action && !/^motion\s*:\s*\.?$/i.test(action)) {
    segments.push(`Motion: ${action}`);
  }

  const line = shot.dialogue_line.trim();
  if (line) {
    const speaker = shot.speaker_name.trim() || castNames[0] || 'Speaker';
    if (delivery === 'telepathy_closed_mouth') {
      segments.push(
        `Internal telepathy VO (${speaker}, lips strictly closed, mouth does not move): "${line}"`
      );
    } else if (delivery === 'offscreen_vo') {
      segments.push(`Off-screen voiceover (${speaker}): "${line}"`);
    } else {
      segments.push(`${speaker} speaks: "${line}"`);
    }
  }

  const rawSfxNote = (shot.sfx_ambient_note ?? '').trim();
  const isRawSilentSfx =
    /^(?:(?:sfx|foley|sound|audio)\s*:\s*)?(?:audio\s*[:=]\s*off|no\s+(?:sfx|audio)|silent(?:\s+plate)?)\.?$/i.test(
      rawSfxNote
    );
  const dedupedSfx = stripLeadingSfxPrefix(rawSfxNote);
  const scrubbedSfx = hasSuppressTokens
    ? stripLeadingSfxPrefix(
        scrubSuppressedTokensQuoteSafe(dedupedSfx, suppressPositiveTokens ?? [])
      )
    : dedupedSfx;
  const isScrubbedSilentSfx =
    /^(?:audio\s*[:=]\s*off|no\s+(?:sfx|audio)|silent(?:\s+plate)?)\.?$/i.test(
      scrubbedSfx.trim()
    );
  if (
    !isRawSilentSfx &&
    scrubbedSfx &&
    !/^(?:sfx|foley|sound|audio)\.?$/i.test(scrubbedSfx) &&
    !isScrubbedSilentSfx
  ) {
    segments.push(`SFX: ${scrubbedSfx}`);
  }

  const joined = segments
    .join('. ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+\./g, '.')
    .replace(/(?:^|\.\s+)Motion:\s*\.(?=\s|$)/gi, '')
    .replace(/(?:^|\.\s+)SFX\.?(?=\s*$|\.\s+)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return trimClauseSafe(joined, maxWords);
}

interface ChiralityAnchor {
  side: 'left' | 'right';
  landmark: string;
  prop: string;
}

const CHIRALITY_CLAUSE_SPLIT_RE = /[.;\n,]+|\b(?:and|while|whereas|then)\b/i;

function extractShotChiralityAnchors(
  visualPrompt: string
): Map<string, ChiralityAnchor | null> {
  const anchors = new Map<string, ChiralityAnchor | null>();
  if (!visualPrompt || !HAS_SIDE_LANDMARK_RE.test(visualPrompt)) {
    return anchors;
  }
  const nonNegated = stripNegatedClauses(visualPrompt);
  if (!HAS_SIDE_LANDMARK_RE.test(nonNegated)) {
    return anchors;
  }
  const clauses = nonNegated.split(CHIRALITY_CLAUSE_SPLIT_RE);
  for (const clause of clauses) {
    if (!HAS_SIDE_LANDMARK_RE.test(clause)) continue;

    SIDE_LANDMARK_RE.lastIndex = 0;
    const landmarks: Array<{ side: 'left' | 'right'; landmark: string; index: number }> = [];
    let lmMatch: RegExpExecArray | null;
    while ((lmMatch = SIDE_LANDMARK_RE.exec(clause)) !== null) {
      landmarks.push({
        side: lmMatch[1].toLowerCase() === 'right' ? 'right' : 'left',
        landmark: lmMatch[2].toLowerCase(),
        index: lmMatch.index,
      });
    }
    if (landmarks.length === 0) continue;

    CHIRALITY_PROP_RE.lastIndex = 0;
    let propMatch: RegExpExecArray | null;
    while ((propMatch = CHIRALITY_PROP_RE.exec(clause)) !== null) {
      const prop = propMatch[1].toLowerCase();
      const propIndex = propMatch.index;
      let nearest = landmarks[0];
      let nearestDist = Math.abs(propIndex - nearest.index);
      for (let j = 1; j < landmarks.length; j += 1) {
        const dist = Math.abs(propIndex - landmarks[j].index);
        if (dist < nearestDist) {
          nearest = landmarks[j];
          nearestDist = dist;
        }
      }
      if (nearestDist > 60) continue;

      const key = `${nearest.landmark}::${prop}`;
      const existing = anchors.get(key);
      if (existing === undefined) {
        anchors.set(key, {
          side: nearest.side,
          landmark: nearest.landmark,
          prop,
        });
      } else if (existing !== null && existing.side !== nearest.side) {
        // Conflicting left/right anchors for the same landmark+prop in one shot (e.g. two characters)
        anchors.set(key, null);
      }
    }
  }
  return anchors;
}

export function buildVocalDeliveryDirective(params: {
  speaker: string;
  dialogueLine: string;
  mode: ForgeDialogueDeliveryMode;
}): string {
  const line = params.dialogueLine.trim();
  if (!line) return '';
  const speaker = params.speaker.trim() || 'Speaker';

  if (params.mode === 'telepathy_closed_mouth') {
    return `Telepathy Voiceover (CLOSED MOUTH LOCK): ${speaker}'s lips remain strictly closed and motionless; mouth does not move. Deliver line purely as internal echoey telepathic voiceover: "${line}"`;
  }
  if (params.mode === 'offscreen_vo') {
    return `Off-Screen Narration / VO: ${speaker} is heard off-camera (no visible lip-sync required): "${line}"`;
  }
  return `Spoken Dialogue: ${speaker} says calmly on camera: "${line}"`;
}

export interface SpeechRateCheckResult {
  wordCount: number;
  durationSeconds: number;
  wordsPerSecond: number;
  recommendedDurationSeconds: number;
  severity: 'ok' | 'medium' | 'high';
}

/**
 * MIT `readcheck`-inspired spoken word density check against shot duration.
 * Excludes bracketed stage directions (`[...]`).
 * Thresholds: > 2.8 wps warning ('medium'), > 3.5 wps cutoff risk ('high').
 */
export function evaluateSpeechRateForShot(input: {
  dialogueLine: string | null | undefined;
  durationSeconds: number;
}): SpeechRateCheckResult {
  const cleanedLine = (input.dialogueLine ?? '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/["""'']+/g, ' ')
    .trim();
  const words = cleanedLine
    ? cleanedLine.split(/\s+/).filter((token) => /[a-zA-Z0-9]/.test(token))
    : [];
  const wordCount = words.length;
  const safeDuration =
    Number.isFinite(input.durationSeconds) && input.durationSeconds > 0
      ? Number(input.durationSeconds)
      : 4;
  if (wordCount === 0) {
    return {
      wordCount: 0,
      durationSeconds: safeDuration,
      wordsPerSecond: 0,
      recommendedDurationSeconds: safeDuration,
      severity: 'ok',
    };
  }
  const wordsPerSecond = Number((wordCount / safeDuration).toFixed(2));
  const recommendedDurationSeconds = Math.max(
    Math.ceil(safeDuration),
    Math.max(2, Math.ceil(wordCount / 2.4))
  );
  const severity: SpeechRateCheckResult['severity'] =
    wordsPerSecond > 3.5 ? 'high' : wordsPerSecond > 2.8 ? 'medium' : 'ok';
  return {
    wordCount,
    durationSeconds: safeDuration,
    wordsPerSecond,
    recommendedDurationSeconds,
    severity,
  };
}

export function runSemanticOdinShotAudit(input: {
  shots: ReadonlyArray<ForgeShotCard>;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  connectedEngines?: ReadonlySet<string>;
  selectedResolution?: string;
  seriesGenres?: ReadonlyArray<string>;
}): OdinContinuityIssue[] {
  const { shots, worldAssets, selectedResolution, seriesGenres } = input;
  const assetById = new Map<string, ForgeWorldAsset>();
  for (const asset of worldAssets) {
    assetById.set(asset.id, asset);
  }

  const genresBlob = (seriesGenres ?? []).join(' ');
  const hasGenre2dAnime = EXPLICIT_2D_ANIME_LEAD_RE.test(genresBlob);
  const hasGenreNonAnime = NON_ANIME_MEDIUM_RE.test(genresBlob);
  const charNonNegatedPromptById = new Map<string, string>();
  const lensInfoById = new Map<
    string,
    { nonNegated: string; hasNonAnime: boolean; has2dAnime: boolean }
  >();
  for (const asset of worldAssets) {
    if (asset.asset_type === 'character') {
      charNonNegatedPromptById.set(asset.id, stripNegatedClauses(asset.visual_prompt));
    } else if (asset.asset_type === 'lens_lut') {
      const nonNegated = stripNegatedClauses(
        [
          asset.name,
          asset.visual_prompt,
          asset.camera_lut_rules.lensStock ?? '',
          asset.camera_lut_rules.filmGrain ?? '',
          asset.camera_lut_rules.colorLut ?? '',
        ].join(' ')
      );
      lensInfoById.set(asset.id, {
        nonNegated,
        hasNonAnime: NON_ANIME_MEDIUM_RE.test(nonNegated),
        has2dAnime: EXPLICIT_2D_ANIME_LEAD_RE.test(nonNegated),
      });
    }
  }

  const findings: OdinContinuityIssue[] = [];
  const resLower = (selectedResolution ?? '').trim().toLowerCase();
  let prevAnchors: Map<string, ChiralityAnchor | null> | null = null;
  let prevHasMirror = false;

  for (let i = 0; i < shots.length; i += 1) {
    const shot = shots[i];
    const shotLabel = `Sh. ${String(shot.shot_number).padStart(2, '0')}`;
    const chars: ForgeWorldAsset[] = [];
    for (const id of shot.character_asset_ids) {
      const asset = assetById.get(id);
      if (asset && asset.asset_type === 'character') chars.push(asset);
    }
    const lensLut = shot.lens_asset_id ? assetById.get(shot.lens_asset_id) ?? null : null;

    // 1. CROSS_CHAR_NEGATIVE_COLLISION
    if (chars.length >= 2) {
      const sanitized = sanitizeMergedNegativePrompt({
        baseNegatives: [shot.negative_prompt],
        taggedCharacters: chars,
        characterStateMap: shot.character_state_map,
        fallbackWardrobeLabel: shot.wardrobe_variant_label,
      });
      if (sanitized.strippedClauses.length > 0) {
        const previewClauses = sanitized.strippedClauses
          .slice(0, 3)
          .map((c) => `"${c.clause}"`)
          .join(', ');
        findings.push({
          id: `sem-neg-collision-${shot.id}`,
          ruleCode: 'CROSS_CHAR_NEGATIVE_COLLISION',
          autoFixKind: 'clean_char_negatives',
          shotId: shot.id,
          shotNumber: shot.shot_number,
          severity: 'high',
          category: 'wardrobe',
          title: `${shotLabel}: Cross-character negative prompt collision (${sanitized.strippedClauses.length})`,
          fixSuggestion: `Eye of Odin auto-strips ${previewClauses} when compiling this two-shot. Clean colliding clauses from character sheets and shot negatives while preserving protective defect, mouth-lock, and universal guardrails.`,
        });
      }
    }

    // 2. OTS_LIPSYNC_PARADOX
    const deliveryMode = shot.dialogue_delivery_mode ?? 'lip_sync';
    const isOts =
      shot.shot_type === 'over_shoulder' ||
      (shot.shot_type as string) === 'over_the_shoulder';
    if (isOts && shot.dialogue_line.trim().length > 0 && deliveryMode === 'lip_sync') {
      findings.push({
        id: `sem-ots-lipsync-${shot.id}`,
        ruleCode: 'OTS_LIPSYNC_PARADOX',
        autoFixKind: 'switch_3q_profile',
        shotId: shot.id,
        shotNumber: shot.shot_number,
        severity: 'high',
        category: 'dialogue_audio',
        title: `${shotLabel}: Over-the-shoulder framing clashes with lip-sync dialogue`,
        fixSuggestion:
          'When speaking from behind a shoulder, diffusion models invent mouths on the back of heads or force awkward turns. Switch to a 3/4 Profile Two-Shot or set Delivery Mode to Telepathy (Mouth Closed).',
      });
    }

    // 3. INTERNAL_EDITORIAL_CUT_TRAP
    const cutCheck = detectInternalEditorialCut(shot);
    if (cutCheck.hasCut) {
      findings.push({
        id: `sem-internal-cut-${shot.id}`,
        ruleCode: 'INTERNAL_EDITORIAL_CUT_TRAP',
        autoFixKind: 'split_shot',
        shotId: shot.id,
        shotNumber: shot.shot_number,
        severity: 'high',
        category: 'match_cut',
        title: `${shotLabel}: Mid-clip editorial cut trapped inside one shot`,
        fixSuggestion: `${cutCheck.reason} Split Shot ${shot.shot_number} into two single-focus shots (A + B).`,
      });
    }

    // 4. GLOBAL_LOOK_CLIMAX_CONTAMINATION
    if (lensLut) {
      const lookCombined = [
        lensLut.visual_prompt,
        lensLut.camera_lut_rules.lightingPalette ?? '',
        lensLut.camera_lut_rules.colorLut ?? '',
        lensLut.camera_lut_rules.filmGrain ?? '',
      ]
        .filter(Boolean)
        .join(', ');
      const scrub = scrubPrematureClimaxFromLook(
        lookCombined,
        shot.visual_prompt,
        shot.sfx_ambient_note
      );
      if (scrub.suppressedTokens.length > 0) {
        findings.push({
          id: `sem-look-climax-${shot.id}`,
          ruleCode: 'GLOBAL_LOOK_CLIMAX_CONTAMINATION',
          autoFixKind: 'scrub_look_climax',
          shotId: shot.id,
          shotNumber: shot.shot_number,
          targetAssetId: lensLut.id,
          severity: 'medium',
          category: 'camera_axis',
          title: `${shotLabel}: Global look "${lensLut.name}" leaks climax tokens into calm beat`,
          fixSuggestion: `Suppressed ${scrub.suppressedTokens.slice(0, 3).join(', ')} at compile time. Clean those action effects out of the global Lens / LUT card so only climax shots get impact frames.`,
        });
      }
    }

    // 5. VERTICAL_360P_DEEP_TWOSHOT
    if (
      shot.aspect_ratio === '9:16' &&
      chars.length >= 2 &&
      (resLower === '360p' ||
        DEEP_TWO_SHOT_RE.test(shot.visual_prompt) ||
        shot.shot_type === 'wide' ||
        shot.shot_type === 'establishing')
    ) {
      findings.push({
        id: `sem-vertical-360p-${shot.id}`,
        ruleCode: 'VERTICAL_360P_DEEP_TWOSHOT',
        autoFixKind: 'generate_keyframe',
        shotId: shot.id,
        shotNumber: shot.shot_number,
        severity: 'medium',
        category: 'aspect_ratio',
        title: `${shotLabel}: Vertical 9:16 deep two-shot risks soft background faces`,
        fixSuggestion:
          'Lock composition with a Start Keyframe still before rendering motion, or switch from wide deep blocking to a closer stacked 3/4 vertical framing.',
      });
    }

    // 6. ANIME_T2V_MISSING_KEYFRAME (negation-aware + non-anime medium exclusion)
    const nonNegatedShotPrompt = stripNegatedClauses(shot.visual_prompt);
    const lensInfo = lensLut ? lensInfoById.get(lensLut.id) ?? null : null;
    const showDeclares2dAnime =
      hasGenre2dAnime || Boolean(lensInfo && lensInfo.has2dAnime);
    const showDeclaresNonAnime =
      (hasGenreNonAnime && !hasGenre2dAnime) ||
      Boolean(lensInfo && lensInfo.hasNonAnime && !lensInfo.has2dAnime);
    const shotDeclaresNonAnime =
      !showDeclares2dAnime &&
      NON_ANIME_MEDIUM_RE.test(nonNegatedShotPrompt) &&
      !EXPLICIT_2D_ANIME_LEAD_RE.test(nonNegatedShotPrompt);

    const isAnimeShot =
      !showDeclaresNonAnime &&
      !shotDeclaresNonAnime &&
      (ANIME_STYLE_RE.test(nonNegatedShotPrompt) ||
        Boolean(lensInfo && ANIME_STYLE_RE.test(lensInfo.nonNegated)) ||
        chars.some((c) => ANIME_STYLE_RE.test(charNonNegatedPromptById.get(c.id) ?? '')));
    if (isAnimeShot && !shot.first_frame_url?.trim()) {
      findings.push({
        id: `sem-anime-keyframe-${shot.id}`,
        ruleCode: 'ANIME_T2V_MISSING_KEYFRAME',
        autoFixKind: 'generate_keyframe',
        shotId: shot.id,
        shotNumber: shot.shot_number,
        severity: 'tip',
        category: 'seed_lock',
        title: `${shotLabel}: 2D Anime shot running Text-to-Video without a locked keyframe`,
        fixSuggestion:
          'Generate a crisp Start Keyframe still first (Text → Still → I2V) to lock linework, cel colors, and character proportions before animating.',
      });
    }

    // 7. Left/right prop chirality flip across consecutive shots sharing a character
    const currHasMirror = MIRROR_REFLECTION_RE.test(shot.visual_prompt);
    const currAnchors =
      HAS_SIDE_LANDMARK_RE.test(shot.visual_prompt)
        ? extractShotChiralityAnchors(shot.visual_prompt)
        : null;

    if (
      i > 0 &&
      prevAnchors &&
      prevAnchors.size > 0 &&
      currAnchors &&
      currAnchors.size > 0 &&
      !prevHasMirror &&
      !currHasMirror
    ) {
      const prevShot = shots[i - 1];
      if (
        prevShot.episode_plan_id === shot.episode_plan_id &&
        prevShot.character_asset_ids.length > 0 &&
        shot.character_asset_ids.length > 0
      ) {
        const sharesCharacter = prevShot.character_asset_ids.some((id) =>
          shot.character_asset_ids.includes(id)
        );
        if (sharesCharacter) {
          const flips: Array<{
            prop: string;
            landmark: string;
            prevSide: 'left' | 'right';
            currSide: 'left' | 'right';
          }> = [];
          for (const [key, currAnchor] of currAnchors) {
            if (!currAnchor) continue;
            const prevAnchor = prevAnchors.get(key);
            if (!prevAnchor) continue;
            if (prevAnchor.side !== currAnchor.side) {
              flips.push({
                prop: currAnchor.prop,
                landmark: currAnchor.landmark,
                prevSide: prevAnchor.side,
                currSide: currAnchor.side,
              });
            }
          }
          if (flips.length > 0) {
            const primary = flips[0];
            const extraNote =
              flips.length > 1 ? ` (+${flips.length - 1} more)` : '';
            findings.push({
              id: `sem-prop-chirality-${shot.id}`,
              shotId: shot.id,
              shotNumber: shot.shot_number,
              severity: 'medium',
              category: 'wardrobe',
              title: `${shotLabel}: Prop chirality flip on ${primary.prop} (${primary.prevSide} ${primary.landmark} → ${primary.currSide} ${primary.landmark})${extraNote}`,
              fixSuggestion: `Shot ${prevShot.shot_number} anchors the ${primary.prop} on the ${primary.prevSide} ${primary.landmark}, while Shot ${shot.shot_number} flips it to the ${primary.currSide} ${primary.landmark}. Keep asymmetric prop placement locked across consecutive cuts unless motivated by a mirror or reflection.`,
            });
          }
        }
      }
    }

    // 8. SPEECH_RATE_CUTOFF (MIT readcheck-style spoken words/sec pacing guard)
    if (shot.dialogue_line.trim().length > 0) {
      const speechRate = evaluateSpeechRateForShot({
        dialogueLine: shot.dialogue_line,
        durationSeconds: shot.duration_seconds,
      });
      if (speechRate.severity !== 'ok') {
        findings.push({
          id: `sem-speech-rate-cutoff-${shot.id}`,
          ruleCode: 'SPEECH_RATE_CUTOFF',
          autoFixKind: 'auto_fit_speech_duration',
          shotId: shot.id,
          shotNumber: shot.shot_number,
          recommendedDurationSeconds: speechRate.recommendedDurationSeconds,
          severity: speechRate.severity,
          category: 'dialogue_audio',
          title: `${shotLabel}: Dialogue pace ${speechRate.wordsPerSecond.toFixed(1)} words/s risks audio cutoff`,
          fixSuggestion: `${speechRate.wordCount} spoken words inside ${speechRate.durationSeconds}s exceeds comfortable delivery (${speechRate.severity === 'high' ? '3.5' : '2.8'} wps cap). Auto-fit duration to ${speechRate.recommendedDurationSeconds}s before rendering.`,
        });
      }
    }

    prevAnchors = currAnchors;
    prevHasMirror = currHasMirror;
  }

  return findings;
}
