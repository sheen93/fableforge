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

const UNIVERSAL_NEGATIVE_ALLOWLIST = new Set<string>([
  '3d cgi',
  '3d',
  'cgi',
  'photorealistic',
  'live action',
  'live-action',
  'realistic photo',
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
  /^(?:no\s+)?(?:3d\s*cgi|3d\s*render|cgi|photorealistic|photo[- ]real|live[- ]action|blurry|low[- ]?(?:res|quality|contrast)|extra\s+(?:limbs|fingers|arms|legs|heads)|bad\s+(?:hands|anatomy|proportions)|distorted\s+(?:hands|faces|anatomy)|deformed|watermark|subtitles?|ui\s+text|on[- ]?screen\s+text|frame\s+border|speech\s+bubbles?|split[- ]?screen|text\s+overlay|captions?)$/i;

const PROTECTIVE_NEGATIVE_MODIFIER_RE =
  /\b(?:missing|wrong|broken|distorted|deformed|extra|mutated|blurry|cropped|bad|moving[- ]lips?|mouth[- ]flapping|open[- ]mouth|lip[- ]movement|talking[- ]mouth)\b/i;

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
]);

const SALIENT_TRAIT_NOUNS = new Set<string>([
  'bald', 'hair', 'hairline', 'glasses', 'spectacles', 'goggles', 'visor', 'cape',
  'cloak', 'jumpsuit', 'suit', 'uniform', 'gakuran', 'kimono', 'robe', 'armor',
  'jacket', 'coat', 'hoodie', 'hood', 'scarf', 'gloves', 'gauntlets', 'boots', 'shoes',
  'sneakers', 'belt', 'helmet', 'mask', 'antennae', 'antenna', 'pins', 'hairpin',
  'earrings', 'necklace', 'tie', 'skirt', 'dress', 'trousers', 'pants', 'beard',
  'mustache', 'freckles', 'scar', 'tattoo', 'wings', 'horns', 'tail', 'hat', 'cap',
  'pink', 'magenta', 'green', 'yellow', 'red', 'blue', 'purple', 'white', 'black',
  'orange', 'silver', 'blonde', 'crimson', 'gold', 'teal',
]);

const LOWER_BODY_CLAUSE_RE =
  /\b(?:boots?|shoes?|sneakers?|sandals?|heels?|socks?|ankles?|trousers|pants|slacks|calf|mid[- ]?calf|footwear|kneepads?|shin\s+guards?)\b/i;

const ACTION_LOWER_BODY_OVERRIDE_RE =
  /\b(?:boots?|shoes?|feet|foot|kick(?:s|ed|ing)?|full[- ]?body|head[- ]?to[- ]?toe|step(?:s|ped|ping)?|stomp(?:s|ed|ing)?|walking\s+away|running\s+away|wide\s+stance)\b/i;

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

const ANIME_STYLE_RE =
  /\b(?:anime|sakuga|2d\s*cel|cel[- ]?shad(?:ed|ing)|hand[- ]?drawn|manga|2\.5d\s*(?:ink|cel|painterly)|ink\s*linework)\b/i;

const DEEP_TWO_SHOT_RE =
  /\b(?:two[- ]?shot|both\s+characters|side[- ]?by[- ]?side|across\s+the\s+(?:room|street|alley|courtyard)|distant\s+background|foreground\s+and\s+background|in\s+the\s+distance)\b/i;

const DIALOGUE_SPEAKER_RE =
  /(?:^|[\n/])\s*([A-Z][A-Za-z0-9 _.'-]{1,24})\s*:\s*["“]([^"”]{2,240})["”]/g;

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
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
  words: Set<string>;
  salientNouns: Set<string>;
  bigrams: Set<string>;
} {
  const phrase = normalizeText(text.replace(/[^a-zA-Z0-9\s-]/g, ' '));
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
  const simpleParts = phrase.split(/\s+/).filter(Boolean);
  for (let i = 0; i < simpleParts.length - 1; i += 1) {
    const a = simpleParts[i];
    const b = simpleParts[i + 1];
    if (a.length >= 2 && b.length >= 2) {
      bigrams.add(`${a} ${b}`);
    }
  }

  return { phrase, words, salientNouns, bigrams };
}

function negativeClauseCollidesWithCharacter(
  clause: string,
  otherPositive: ReturnType<typeof extractTraitTokens>
): boolean {
  const normClause = normalizeText(clause.replace(/^(?:no|avoid|without)\s+/i, ''));
  if (!normClause || normClause.length < 3) return false;
  if (
    isUniversalNegativeClause(clause) ||
    isUniversalNegativeClause(normClause) ||
    isProtectiveNegativeClause(clause)
  ) {
    return false;
  }

  // Exact or substring phrase match (e.g. "bald head", "white cape", "green school uniform")
  if (normClause.length >= 4 && otherPositive.phrase.includes(normClause)) {
    return true;
  }

  const clauseTokens = extractTraitTokens(normClause);

  // Special semantic synonym: "hair on head" / "hair" collides with any character with hair descriptor
  if (
    /\bhair(?:\s+on\s+head)?\b/i.test(normClause) &&
    otherPositive.salientNouns.has('hair')
  ) {
    return true;
  }
  if (
    /\bbald(?:\s+head)?\b/i.test(normClause) &&
    otherPositive.salientNouns.has('bald')
  ) {
    return true;
  }

  // Bigram overlap (e.g., "pink hair" vs "magenta-pink hair", "yellow jumpsuit" vs "bright yellow jumpsuit")
  for (const bg of clauseTokens.bigrams) {
    if (otherPositive.bigrams.has(bg)) {
      return true;
    }
  }

  // Shared salient physical/costume nouns (e.g., "glasses", "cape", "jumpsuit", "uniform", "pink" + "hair")
  for (const noun of clauseTokens.salientNouns) {
    if (otherPositive.salientNouns.has(noun)) {
      // Require color+noun agreement only when clause is purely a color word
      const isPureColor =
        noun === 'pink' ||
        noun === 'magenta' ||
        noun === 'green' ||
        noun === 'yellow' ||
        noun === 'red' ||
        noun === 'blue' ||
        noun === 'purple' ||
        noun === 'white' ||
        noun === 'black' ||
        noun === 'orange' ||
        noun === 'silver' ||
        noun === 'blonde' ||
        noun === 'crimson' ||
        noun === 'gold' ||
        noun === 'teal';
      if (!isPureColor || clauseTokens.salientNouns.size === 1) {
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
}): SanitizeNegativeResult {
  const {
    baseNegatives = [],
    taggedCharacters,
    characterStateMap,
    fallbackWardrobeLabel,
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

  if (taggedCharacters.length < 2) {
    for (const rawBase of baseNegatives) {
      for (const clause of splitCommaClauses(rawBase)) {
        pushUnique(clause);
      }
    }
    for (const char of taggedCharacters) {
      for (const clause of splitCommaClauses(char.negative_prompt)) {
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

  for (const entry of taggedEntries) {
    if (
      isUniversalNegativeClause(entry.clause) ||
      isProtectiveNegativeClause(entry.clause)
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
      if (negativeClauseCollidesWithCharacter(entry.clause, target.tokens)) {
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
  const isTightOrOts =
    TIGHT_OR_OTS_SHOT_TYPES.has(normalizedShotType) ||
    normalizedMotion.includes('push_in');

  if (!isTightOrOts || ACTION_LOWER_BODY_OVERRIDE_RE.test(shotActionPrompt)) {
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
}): string {
  const maxWords = params.maxWords ?? 74;
  const { shot, characters } = params;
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

  const action = shot.visual_prompt.trim();
  if (action) {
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

  const sfx = shot.sfx_ambient_note.trim();
  if (sfx) {
    segments.push(`SFX: ${sfx}`);
  }

  const joined = segments.join('. ').replace(/\.{2,}/g, '.').trim();
  const words = joined.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) {
    return joined;
  }
  return `${words.slice(0, maxWords).join(' ').replace(/[,;:.]+$/, '')}.`;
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

export function runSemanticOdinShotAudit(input: {
  shots: ReadonlyArray<ForgeShotCard>;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  connectedEngines?: ReadonlySet<string>;
  selectedResolution?: string;
}): OdinContinuityIssue[] {
  const { shots, worldAssets, selectedResolution } = input;
  const assetById = new Map<string, ForgeWorldAsset>();
  for (const asset of worldAssets) {
    assetById.set(asset.id, asset);
  }

  const findings: OdinContinuityIssue[] = [];
  const resLower = (selectedResolution ?? '').trim().toLowerCase();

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

    // 6. ANIME_T2V_MISSING_KEYFRAME
    const isAnimeShot =
      ANIME_STYLE_RE.test(shot.visual_prompt) ||
      Boolean(lensLut && ANIME_STYLE_RE.test(`${lensLut.name} ${lensLut.visual_prompt}`)) ||
      chars.some((c) => ANIME_STYLE_RE.test(c.visual_prompt));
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
  }

  return findings;
}
