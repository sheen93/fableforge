/**
 * Pure client+server safe Phase 19 module:
 * Odin Cortex v3 — `.odin-pack.json` Cartridge Schema & 5-Gate Validator,
 * 768-Dim L2-Normalized Gemini Embedding Helper, Zero-Key Local Hybrid Ranker,
 * and verbatim `MIGRATION_0017_SQL`.
 * ZERO node:* or server-only imports.
 */
import type { OdinShotDnaEntry } from '@/lib/forge/odin-cortex-adapters';
import {
  computeOdinRuneSha256,
  isSafeOdinCitationHttpsUrl,
  quarantineAndSanitizeUntrustedText,
  runOdinGoldenEvalGate,
  slugifyOdinRune,
  validateOdinRuneDslAndProvenance,
  type OdinMediumTag,
  type OdinRuneProposalInput,
} from '@/lib/forge/odin-directory-guardrails';
import type {
  OdinMotionBlueprint,
  OdinMotionBlueprintCategory,
} from '@/lib/forge/odin-motion-blueprints';
import type { ForgeTempoPacing } from '@/lib/types/phase5-episodic-forge.types';

export const ODIN_PACK_SCHEMA_VERSION = 'odin.cortex.pack.v1' as const;
export const ODIN_EMBEDDING_DIMENSIONS = 768 as const;
export const MAX_CARTRIDGE_BYTES = 1_500_000 as const;
export const MAX_SHOT_DNA_PER_PACK = 160 as const;
export const MAX_BLUEPRINTS_PER_PACK = 120 as const;
export const MAX_RUNES_PER_PACK = 120 as const;
export const ODIN_EMBEDDING_MODEL_CHAIN = [
  'gemini-embedding-001',
  'text-embedding-004',
] as const;

const SHOT_TYPE_ALIAS_MAP: Record<string, string> = {
  two_shot: 'medium',
  over_the_shoulder: 'over_shoulder',
};

const CAMERA_MOTION_ALIAS_MAP: Record<string, string> = {
  pull_out: 'pull_back',
  crane_jib: 'crane_up',
  crash_zoom: 'slow_push_in',
  orbit: 'tracking_dolly',
  pan_tilt: 'pan_right',
};

function normalizeCartridgeShotType(raw: unknown): string {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase().slice(0, 32) : '';
  if (!clean) return 'medium';
  return SHOT_TYPE_ALIAS_MAP[clean] ?? clean;
}

function normalizeCartridgeCameraMotion(raw: unknown): string {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase().slice(0, 32) : '';
  if (!clean) return 'static';
  return CAMERA_MOTION_ALIAS_MAP[clean] ?? clean;
}

const VALID_BLUEPRINT_CATEGORIES = new Set<OdinMotionBlueprintCategory>([
  'cinema_dop',
  'anime_sakuga',
  'action_choreography',
  'commercial_product',
]);

const VALID_TEMPO = new Set<ForgeTempoPacing>([
  'snappy_sakuga',
  'balanced',
  'measured_cinema',
  'slow_burn',
]);

const ANIME_CONTAMINATION_RE =
  /\b(?:2\.5d|photorealistic|live[- ]action|3d\s*cgi|35mm\s*film\s*grain)\b/i;
const LIVE_ACTION_CONTAMINATION_RE =
  /\b(?:2d\s*anime|sakuga|cel[- ]shad\w*|2\.5d)\b/i;
const NEGATED_PREFIX_RE =
  /\b(?:no|not|avoid|prevent|zero|without|never|ban|suppress|block|exclude)\s+(?:the\s+|any\s+)?(?:2\.5d|photorealistic|live[- ]action|3d\s*cgi|35mm\s*film\s*grain|2d\s*anime|sakuga|cel[- ]shad\w*)/gi;

export interface OdinCartridgePayloadV1 {
  schemaVersion: typeof ODIN_PACK_SCHEMA_VERSION;
  packTitle: string;
  authorNote?: string;
  shotDnaEntries: Array<Record<string, unknown>>;
  motionBlueprints?: Array<Record<string, unknown>>;
  runes?: Array<Record<string, unknown>>;
}

export interface ValidatedOdinCartridgeResult {
  ok: boolean;
  packTitle: string;
  authorNote: string;
  shotDnaEntries: OdinShotDnaEntry[];
  motionBlueprints: OdinMotionBlueprint[];
  validatedRunes: OdinRuneProposalInput[];
  rejectedReasons: string[];
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function hasCrossMediumDrift(mediumTag: string, text: string): boolean {
  const cleaned = text.replace(NEGATED_PREFIX_RE, ' ');
  NEGATED_PREFIX_RE.lastIndex = 0;
  if (mediumTag === '2d_anime' && ANIME_CONTAMINATION_RE.test(cleaned)) {
    return true;
  }
  if (mediumTag === 'live_action_cinema' && LIVE_ACTION_CONTAMINATION_RE.test(cleaned)) {
    return true;
  }
  return false;
}

export function normalizeEmbedding768(
  raw: ReadonlyArray<number>
): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const vec = new Array<number>(ODIN_EMBEDDING_DIMENSIONS).fill(0);
  let sumSq = 0;
  const copyLen = Math.min(raw.length, ODIN_EMBEDDING_DIMENSIONS);
  for (let i = 0; i < copyLen; i += 1) {
    const val = raw[i];
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    vec[i] = val;
    sumSq += val * val;
  }
  if (sumSq === 0 || !Number.isFinite(sumSq)) return null;
  const norm = Math.sqrt(sumSq);
  return vec.map((v) => v / norm);
}

export async function generateOdinEmbedding768(
  text: string,
  geminiApiKey?: string | null
): Promise<number[] | null> {
  const cleanKey = (geminiApiKey ?? '').trim();
  const cleanText = text.trim().slice(0, 4000);
  if (!cleanKey || !cleanText) return null;
  if (!cleanKey.startsWith('AQ.') && !cleanKey.startsWith('AIza')) return null;

  for (const model of ODIN_EMBEDDING_MODEL_CHAIN) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': cleanKey,
          },
          body: JSON.stringify({
            content: { parts: [{ text: cleanText }] },
            outputDimensionality: ODIN_EMBEDDING_DIMENSIONS,
          }),
          signal: AbortSignal.timeout(12_000),
          redirect: 'error',
        }
      );

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) return null;
        continue;
      }

      const json = (await res.json()) as unknown;
      if (
        isPlainRecord(json) &&
        isPlainRecord(json.embedding) &&
        Array.isArray(json.embedding.values)
      ) {
        const normalized = normalizeEmbedding768(
          json.embedding.values.filter((n): n is number => typeof n === 'number')
        );
        if (normalized) return normalized;
      }
    } catch (err) {
      console.warn(
        `[odin-foundry-cartridge] Embedding model ${model} failed:`,
        err instanceof Error ? err.message : 'network error'
      );
    }
  }

  return null;
}

export function validateAndSanitizeOdinCartridge(
  rawInput: string | unknown
): ValidatedOdinCartridgeResult {
  const rejectedReasons: string[] = [];
  let parsed: unknown = rawInput;

  if (typeof rawInput === 'string') {
    if (rawInput.length > MAX_CARTRIDGE_BYTES) {
      return {
        ok: false,
        packTitle: '',
        authorNote: '',
        shotDnaEntries: [],
        motionBlueprints: [],
        validatedRunes: [],
        rejectedReasons: [
          `Cartridge exceeds ${Math.round(MAX_CARTRIDGE_BYTES / 1000)} KB size limit.`,
        ],
      };
    }
    try {
      parsed = JSON.parse(rawInput) as unknown;
    } catch (err) {
      console.warn('[odin-foundry-cartridge] JSON parse error:', err);
      return {
        ok: false,
        packTitle: '',
        authorNote: '',
        shotDnaEntries: [],
        motionBlueprints: [],
        validatedRunes: [],
        rejectedReasons: ['Invalid JSON syntax in .odin-pack.json cartridge.'],
      };
    }
  }

  if (!isPlainRecord(parsed)) {
    return {
      ok: false,
      packTitle: '',
      authorNote: '',
      shotDnaEntries: [],
      motionBlueprints: [],
      validatedRunes: [],
      rejectedReasons: ['Cartridge root must be a JSON object.'],
    };
  }

  if (parsed.schemaVersion !== ODIN_PACK_SCHEMA_VERSION) {
    return {
      ok: false,
      packTitle: '',
      authorNote: '',
      shotDnaEntries: [],
      motionBlueprints: [],
      validatedRunes: [],
      rejectedReasons: [
        `Unsupported schemaVersion. Expected "${ODIN_PACK_SCHEMA_VERSION}".`,
      ],
    };
  }

  const titleCheck = quarantineAndSanitizeUntrustedText(
    typeof parsed.packTitle === 'string' ? parsed.packTitle : '',
    { stripUrls: true }
  );
  if (!titleCheck.passed || titleCheck.sanitizedText.length < 3) {
    rejectedReasons.push('packTitle failed Gate 1 security check or is shorter than 3 characters.');
  }

  const noteCheck = quarantineAndSanitizeUntrustedText(
    typeof parsed.authorNote === 'string' ? parsed.authorNote : '',
    { stripUrls: true }
  );
  if (!noteCheck.passed) {
    rejectedReasons.push('authorNote failed Gate 1 security check.');
  }

  const shotDnaEntries: OdinShotDnaEntry[] = [];
  const rawDnaList = Array.isArray(parsed.shotDnaEntries)
    ? parsed.shotDnaEntries.slice(0, MAX_SHOT_DNA_PER_PACK)
    : [];

  for (let i = 0; i < rawDnaList.length; i += 1) {
    const item = rawDnaList[i];
    if (!isPlainRecord(item)) {
      rejectedReasons.push(`shotDnaEntries[${i}] must be an object.`);
      continue;
    }

    const tG1 = quarantineAndSanitizeUntrustedText(String(item.title ?? ''), {
      stripUrls: true,
    });
    const sG1 = quarantineAndSanitizeUntrustedText(String(item.dnaSummary ?? ''), {
      stripUrls: true,
    });
    const bG1 = quarantineAndSanitizeUntrustedText(
      String(item.cameraBlockingRule ?? ''),
      { stripUrls: true }
    );
    const lG1 = quarantineAndSanitizeUntrustedText(
      typeof item.lightingGradeRule === 'string' ? item.lightingGradeRule : '',
      { stripUrls: true }
    );
    const aG1 = quarantineAndSanitizeUntrustedText(
      typeof item.audioLayeringRule === 'string' ? item.audioLayeringRule : '',
      { stripUrls: true }
    );

    if (!tG1.passed || !sG1.passed || !bG1.passed || !lG1.passed || !aG1.passed) {
      rejectedReasons.push(
        `shotDnaEntries[${i}] rejected by Gate 1 prompt-injection quarantine.`
      );
      continue;
    }

    const rawSourceUrl =
      typeof item.sourceUrl === 'string' ? item.sourceUrl.trim() : '';
    if (rawSourceUrl && !isSafeOdinCitationHttpsUrl(rawSourceUrl)) {
      rejectedReasons.push(
        `shotDnaEntries[${i}] rejected by Gate 2 SSRF URL policy (${rawSourceUrl.slice(0, 48)}).`
      );
      continue;
    }

    const mediumTag = String(item.mediumTag ?? 'all').trim().toLowerCase();
    const combinedDirectives = `${sG1.sanitizedText} ${bG1.sanitizedText} ${lG1.sanitizedText}`;
    if (hasCrossMediumDrift(mediumTag, combinedDirectives)) {
      rejectedReasons.push(
        `shotDnaEntries[${i}] rejected due to cross-medium style contamination for "${mediumTag}".`
      );
      continue;
    }

    if (tG1.sanitizedText.length < 3 || sG1.sanitizedText.length < 10 || bG1.sanitizedText.length < 8) {
      rejectedReasons.push(`shotDnaEntries[${i}] is missing required title, summary, or blocking rule.`);
      continue;
    }

    const guardrails: string[] = [];
    if (Array.isArray(item.antiFailureGuardrails)) {
      for (const g of item.antiFailureGuardrails.slice(0, 10)) {
        if (typeof g !== 'string') continue;
        const gCheck = quarantineAndSanitizeUntrustedText(g, { stripUrls: true });
        if (!gCheck.passed) {
          rejectedReasons.push(`shotDnaEntries[${i}] guardrail failed Gate 1.`);
          continue;
        }
        if (gCheck.sanitizedText) guardrails.push(gCheck.sanitizedText.slice(0, 120));
      }
    }

    const tempoRaw = String(item.tempoPacing ?? 'balanced').trim() as ForgeTempoPacing;
    const slug = slugifyOdinRune(
      typeof item.slug === 'string' && item.slug.trim() ? item.slug : tG1.sanitizedText
    );
    let safeSourceLabel = titleCheck.sanitizedText.slice(0, 120);
    if (typeof item.sourceLabel === 'string' && item.sourceLabel.trim()) {
      const labelG1 = quarantineAndSanitizeUntrustedText(item.sourceLabel, { stripUrls: true });
      if (!labelG1.passed) {
        rejectedReasons.push(`shotDnaEntries[${i}] sourceLabel failed Gate 1 quarantine.`);
        continue;
      }
      safeSourceLabel = labelG1.sanitizedText.slice(0, 120) || safeSourceLabel;
    }

    let safeEngineTemplates: Record<string, unknown> = {};
    if (isPlainRecord(item.enginePayloadTemplates)) {
      const encoded = JSON.stringify(item.enginePayloadTemplates);
      if (encoded.length <= 8000) {
        safeEngineTemplates = item.enginePayloadTemplates;
      }
    }

    const entryBase: OdinShotDnaEntry = {
      slug,
      title: tG1.sanitizedText.slice(0, 120),
      sourceKind:
        item.sourceKind === 'video_ingest' ||
        item.sourceKind === 'doc_ingest' ||
        item.sourceKind === 'curated_seed'
          ? item.sourceKind
          : 'chat_cartridge',
      sourceLabel: safeSourceLabel,
      sourceUrl: rawSourceUrl || null,
      mediumTag,
      aspectRatio: typeof item.aspectRatio === 'string' ? item.aspectRatio.trim().slice(0, 16) : 'all',
      shotType: normalizeCartridgeShotType(item.shotType),
      cameraMotion: normalizeCartridgeCameraMotion(item.cameraMotion),
      tempoPacing: VALID_TEMPO.has(tempoRaw) ? tempoRaw : 'balanced',
      dnaSummary: sG1.sanitizedText.slice(0, 600),
      cameraBlockingRule: bG1.sanitizedText.slice(0, 400),
      lightingGradeRule: lG1.sanitizedText.slice(0, 300) || null,
      audioLayeringRule: aG1.sanitizedText.slice(0, 300) || null,
      antiFailureGuardrails: guardrails,
      enginePayloadTemplates: safeEngineTemplates,
      motionBlueprintSlug:
        typeof item.motionBlueprintSlug === 'string' && item.motionBlueprintSlug.trim()
          ? slugifyOdinRune(item.motionBlueprintSlug)
          : null,
      winCount: 0,
      sampleCount: 0,
      status: 'active',
      sha256Hash: '',
    };
    entryBase.sha256Hash = computeOdinRuneSha256(entryBase);
    shotDnaEntries.push(entryBase);
  }

  const motionBlueprints: OdinMotionBlueprint[] = [];
  const rawBps = Array.isArray(parsed.motionBlueprints)
    ? parsed.motionBlueprints.slice(0, MAX_BLUEPRINTS_PER_PACK)
    : [];

  for (let i = 0; i < rawBps.length; i += 1) {
    const bp = rawBps[i];
    if (!isPlainRecord(bp)) {
      rejectedReasons.push(`motionBlueprints[${i}] must be an object.`);
      continue;
    }
    const tG1 = quarantineAndSanitizeUntrustedText(String(bp.title ?? ''), { stripUrls: true });
    const startG1 = quarantineAndSanitizeUntrustedText(String(bp.startPoseDirective ?? ''), { stripUrls: true });
    const endG1 = quarantineAndSanitizeUntrustedText(String(bp.endPoseDirective ?? ''), { stripUrls: true });
    const trajG1 = quarantineAndSanitizeUntrustedText(String(bp.trajectoryDirective ?? ''), { stripUrls: true });
    const physG1 = quarantineAndSanitizeUntrustedText(String(bp.secondaryPhysicsRule ?? ''), { stripUrls: true });

    if (!tG1.passed || !startG1.passed || !endG1.passed || !trajG1.passed || !physG1.passed) {
      rejectedReasons.push(`motionBlueprints[${i}] rejected by Gate 1 quarantine.`);
      continue;
    }

    const rawClipUrl =
      typeof bp.previewClipUrl === 'string' ? bp.previewClipUrl.trim() : '';
    if (rawClipUrl && !isSafeOdinCitationHttpsUrl(rawClipUrl)) {
      rejectedReasons.push(`motionBlueprints[${i}] previewClipUrl failed Gate 2 SSRF check.`);
      continue;
    }

    const catRaw = String(bp.category ?? 'cinema_dop').trim() as OdinMotionBlueprintCategory;
    if (!VALID_BLUEPRINT_CATEGORIES.has(catRaw)) {
      rejectedReasons.push(`motionBlueprints[${i}] invalid category "${catRaw}".`);
      continue;
    }
    if (!startG1.sanitizedText || !endG1.sanitizedText || !trajG1.sanitizedText || !physG1.sanitizedText) {
      rejectedReasons.push(`motionBlueprints[${i}] missing required rig directives.`);
      continue;
    }

    const tempoRaw = String(bp.recommendedTempo ?? 'balanced').trim() as ForgeTempoPacing;
    const blueprint: OdinMotionBlueprint = {
      slug: slugifyOdinRune(
        typeof bp.slug === 'string' && bp.slug.trim() ? bp.slug : tG1.sanitizedText
      ),
      title: tG1.sanitizedText.slice(0, 100),
      category: catRaw,
      mediumTags: Array.isArray(bp.mediumTags)
        ? bp.mediumTags
            .filter((m): m is string => typeof m === 'string')
            .map((m) => m.trim().toLowerCase())
            .slice(0, 6)
        : ['all'],
      recommendedEngines: Array.isArray(bp.recommendedEngines)
        ? bp.recommendedEngines
            .filter((e): e is string => typeof e === 'string')
            .map((e) => e.trim().toLowerCase())
            .slice(0, 6)
        : ['veo', 'kling'],
      previewClipUrl: rawClipUrl || null,
      startPoseDirective: startG1.sanitizedText.slice(0, 400),
      endPoseDirective: endG1.sanitizedText.slice(0, 400),
      trajectoryDirective: trajG1.sanitizedText.slice(0, 400),
      secondaryPhysicsRule: physG1.sanitizedText.slice(0, 400),
      defaultDurationSeconds:
        typeof bp.defaultDurationSeconds === 'number' &&
        Number.isFinite(bp.defaultDurationSeconds)
          ? Math.min(12, Math.max(2.5, Math.round(bp.defaultDurationSeconds * 10) / 10))
          : 4.5,
      recommendedTempo: VALID_TEMPO.has(tempoRaw) ? tempoRaw : 'balanced',
      engineOverridesJson:
        isPlainRecord(bp.engineOverridesJson) &&
        JSON.stringify(bp.engineOverridesJson).length <= 8000
          ? bp.engineOverridesJson
          : {},
      isActive: true,
      isBuiltin: false,
      sha256Hash: '',
    };
    blueprint.sha256Hash = computeOdinRuneSha256(blueprint);
    motionBlueprints.push(blueprint);
  }

  const validatedRunes: OdinRuneProposalInput[] = [];
  const rawRunes = Array.isArray(parsed.runes)
    ? parsed.runes.slice(0, MAX_RUNES_PER_PACK)
    : [];
  for (let i = 0; i < rawRunes.length; i += 1) {
    const r = rawRunes[i];
    if (!isPlainRecord(r)) {
      rejectedReasons.push(`runes[${i}] must be an object.`);
      continue;
    }
    const proposal: OdinRuneProposalInput = {
      runeType:
        r.runeType === 'lint_heuristic' ||
        r.runeType === 'cinematography_recipe' ||
        r.runeType === 'take_autopsy_lesson'
          ? r.runeType
          : 'dialect_rule',
      slug: typeof r.slug === 'string' ? r.slug : undefined,
      title: String(r.title ?? ''),
      targetEngine: typeof r.targetEngine === 'string' ? r.targetEngine : 'all',
      mediumTags: Array.isArray(r.mediumTags)
        ? (r.mediumTags.filter((m): m is OdinMediumTag => typeof m === 'string') as OdinMediumTag[])
        : ['all'],
      ...(Array.isArray(r.aspectRatios)
        ? {
            aspectRatios: r.aspectRatios.filter(
              (ar): ar is '16:9' | '2.35:1' | '4:3' | '9:16' | '1:1' =>
                ar === '16:9' || ar === '2.35:1' || ar === '4:3' || ar === '9:16' || ar === '1:1'
            ),
          }
        : {}),
      rulePayload: isPlainRecord(r.rulePayload) ? r.rulePayload : {},
      citations: Array.isArray(r.citations)
        ? (r.citations
            .filter((c): c is Record<string, unknown> => isPlainRecord(c))
            .map((c) => ({ title: String(c.title ?? ''), uri: String(c.uri ?? '') }))
            .filter((c) => Boolean(c.uri)))
        : [],
    };
    const g2 = validateOdinRuneDslAndProvenance(proposal);
    if (!g2.passed) {
      rejectedReasons.push(`runes[${i}] failed Gate 2: ${g2.errors.join(' ')}`);
      continue;
    }
    const g3 = runOdinGoldenEvalGate(g2.sanitizedProposal);
    if (!g3.passed) {
      rejectedReasons.push(`runes[${i}] failed Gate 3 golden eval: ${g3.failureReasons.join(' ')}`);
      continue;
    }
    validatedRunes.push(g2.sanitizedProposal);
  }

  const hasValidContent =
    shotDnaEntries.length > 0 ||
    motionBlueprints.length > 0 ||
    validatedRunes.length > 0;

  return {
    ok:
      rejectedReasons.length === 0 &&
      hasValidContent &&
      titleCheck.passed &&
      noteCheck.passed,
    packTitle: titleCheck.sanitizedText.slice(0, 120),
    authorNote: noteCheck.sanitizedText.slice(0, 800),
    shotDnaEntries,
    motionBlueprints,
    validatedRunes,
    rejectedReasons,
  };
}

export function rankShotDnaLocally(input: {
  queryText: string;
  mediumTag?: string | null;
  shotType?: string | null;
  cameraMotion?: string | null;
  candidates: ReadonlyArray<OdinShotDnaEntry>;
  limit?: number;
}): OdinShotDnaEntry[] {
  const limit = Math.min(12, Math.max(1, input.limit ?? 3));
  const queryMedium = (input.mediumTag ?? 'all').trim().toLowerCase();
  const queryShotType = (input.shotType ?? '').trim().toLowerCase();
  const queryMotion = (input.cameraMotion ?? '').trim().toLowerCase();
  const qTokens = Array.from(
    new Set(
      input.queryText
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2)
    )
  );

  const scored = input.candidates
    .filter((entry) => entry.status === 'active')
    .map((entry) => {
      let score = 0;
      const entryMedium = entry.mediumTag.toLowerCase();
      if (queryMedium !== 'all') {
        if (entryMedium === queryMedium) score += 0.35;
        else if (entryMedium === 'all') score += 0.1;
        else score -= 0.25;
      }
      if (queryShotType && entry.shotType.toLowerCase() === queryShotType) {
        score += 0.15;
      }
      if (queryMotion && entry.cameraMotion.toLowerCase() === queryMotion) {
        score += 0.12;
      }
      if (qTokens.length > 0) {
        const hay = `${entry.title} ${entry.slug} ${entry.dnaSummary} ${entry.cameraBlockingRule} ${entry.mediumTag}`.toLowerCase();
        let hits = 0;
        for (const tok of qTokens) {
          if (hay.includes(tok)) hits += 1;
        }
        score += (hits / qTokens.length) * 0.45;
      }
      if (entry.sampleCount > 0) {
        score += Math.min(0.1, (entry.winCount / entry.sampleCount) * 0.1);
      }
      return {
        ...entry,
        score: Math.round(score * 1000) / 1000,
      };
    })
    .filter((entry) => (entry.score ?? 0) > 0)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

  return scored.slice(0, limit);
}

export const MIGRATION_0017_SQL = `-- 0017_odin_cortex_pgvector_and_motion_studio.sql
-- Additive, idempotent migration for Phase 19:
--   Odin Cortex v3 — Multimodal pgvector Shot DNA Brain, Visual Motion Blueprint Studio
--   (DoP & Anime Sakuga Rigs), Multi-Angle @Element Character Reference Sheets,
--   Cross-Engine Native Execution Signatures & Take Preference Pairs.
-- Safe & idempotent: preserves migrations 0001 through 0016 untouched.

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS reference_sheet_json JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS motion_blueprint_slug TEXT;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS tempo_pacing TEXT NOT NULL DEFAULT 'balanced';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_tempo_pacing_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_tempo_pacing_check CHECK (
        tempo_pacing IN ('snappy_sakuga', 'balanced', 'measured_cinema', 'slow_burn')
      );
  END IF;
END $$;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS upstream_draft_id TEXT;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS compiler_signature TEXT;

CREATE TABLE IF NOT EXISTS public.odin_motion_blueprints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('cinema_dop', 'anime_sakuga', 'action_choreography', 'commercial_product')
  ),
  medium_tags TEXT[] NOT NULL DEFAULT '{}',
  recommended_engines TEXT[] NOT NULL DEFAULT '{}',
  preview_clip_url TEXT,
  start_pose_directive TEXT NOT NULL,
  end_pose_directive TEXT NOT NULL,
  trajectory_directive TEXT NOT NULL,
  secondary_physics_rule TEXT NOT NULL,
  default_duration_seconds NUMERIC(4,1) NOT NULL DEFAULT 4.5,
  engine_overrides_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sha256_hash TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_odin_motion_blueprints_active_category
  ON public.odin_motion_blueprints (is_active, category);

CREATE TABLE IF NOT EXISTS public.odin_shot_dna_memory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (
    source_kind IN ('video_ingest', 'doc_ingest', 'chat_cartridge', 'curated_seed')
  ),
  source_label TEXT,
  source_url TEXT,
  medium_tag TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT 'all',
  shot_type TEXT NOT NULL DEFAULT 'medium',
  camera_motion TEXT NOT NULL DEFAULT 'static',
  tempo_pacing TEXT NOT NULL DEFAULT 'balanced',
  dna_summary TEXT NOT NULL,
  camera_blocking_rule TEXT NOT NULL,
  lighting_grade_rule TEXT,
  audio_layering_rule TEXT,
  anti_failure_guardrails TEXT[] NOT NULL DEFAULT '{}',
  engine_payload_templates JSONB NOT NULL DEFAULT '{}'::jsonb,
  motion_blueprint_slug TEXT,
  embedding vector(768),
  search_tsv tsvector GENERATED ALWAYS AS (
    to_tsvector(
      'english',
      coalesce(title, '') || ' ' || coalesce(dna_summary, '') || ' ' || coalesce(camera_blocking_rule, '')
    )
  ) STORED,
  win_count INTEGER NOT NULL DEFAULT 0,
  sample_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'quarantined', 'archived')
  ),
  sha256_hash TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_odin_shot_dna_tsv
  ON public.odin_shot_dna_memory
  USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_odin_shot_dna_status_medium
  ON public.odin_shot_dna_memory (status, medium_tag);

CREATE INDEX IF NOT EXISTS idx_odin_shot_dna_embedding_hnsw
  ON public.odin_shot_dna_memory
  USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_odin_shot_dna(
  query_embedding vector(768),
  query_text TEXT,
  filter_medium TEXT DEFAULT NULL,
  match_limit INT DEFAULT 3
)
RETURNS TABLE (
  id UUID,
  slug TEXT,
  title TEXT,
  source_kind TEXT,
  source_label TEXT,
  source_url TEXT,
  medium_tag TEXT,
  aspect_ratio TEXT,
  shot_type TEXT,
  camera_motion TEXT,
  tempo_pacing TEXT,
  dna_summary TEXT,
  camera_blocking_rule TEXT,
  lighting_grade_rule TEXT,
  audio_layering_rule TEXT,
  anti_failure_guardrails TEXT[],
  engine_payload_templates JSONB,
  motion_blueprint_slug TEXT,
  win_count INTEGER,
  sample_count INTEGER,
  sha256_hash TEXT,
  score DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    d.id,
    d.slug,
    d.title,
    d.source_kind,
    d.source_label,
    d.source_url,
    d.medium_tag,
    d.aspect_ratio,
    d.shot_type,
    d.camera_motion,
    d.tempo_pacing,
    d.dna_summary,
    d.camera_blocking_rule,
    d.lighting_grade_rule,
    d.audio_layering_rule,
    d.anti_failure_guardrails,
    d.engine_payload_templates,
    d.motion_blueprint_slug,
    d.win_count,
    d.sample_count,
    d.sha256_hash,
    (
      CASE
        WHEN query_embedding IS NOT NULL AND d.embedding IS NOT NULL
          THEN (1.0 - (d.embedding <=> query_embedding)) * 0.72
        ELSE 0.0
      END
      + CASE
          WHEN length(btrim(coalesce(query_text, ''))) > 0
            THEN ts_rank_cd(d.search_tsv, websearch_to_tsquery('english', query_text)) * 0.28
          ELSE 0.0
        END
      + LEAST(0.10, (CASE WHEN d.sample_count > 0 THEN (d.win_count::DOUBLE PRECISION / d.sample_count::DOUBLE PRECISION) * 0.10 ELSE 0.0 END))
    ) AS score
  FROM public.odin_shot_dna_memory AS d
  WHERE d.status = 'active'
    AND (
      filter_medium IS NULL
      OR btrim(filter_medium) = ''
      OR filter_medium = 'all'
      OR d.medium_tag = filter_medium
      OR d.medium_tag = 'all'
    )
  ORDER BY score DESC, d.win_count DESC, d.updated_at DESC
  LIMIT GREATEST(1, LEAST(coalesce(match_limit, 3), 24));
$$;

CREATE TABLE IF NOT EXISTS public.odin_take_preference_pairs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  shot_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  engine_slug TEXT NOT NULL,
  medium_tag TEXT NOT NULL,
  motion_blueprint_slug TEXT,
  winning_take_id UUID NOT NULL REFERENCES public.forge_shot_takes(id) ON DELETE CASCADE,
  rejected_take_count INTEGER NOT NULL DEFAULT 0,
  compiler_signature TEXT,
  shot_context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shot_id, winning_take_id)
);

CREATE INDEX IF NOT EXISTS idx_odin_pref_pairs_user_created
  ON public.odin_take_preference_pairs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_odin_pref_pairs_engine_medium
  ON public.odin_take_preference_pairs (engine_slug, medium_tag);

ALTER TABLE public.odin_motion_blueprints ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_motion_blueprints_auth_select" ON public.odin_motion_blueprints;
CREATE POLICY "odin_motion_blueprints_auth_select"
  ON public.odin_motion_blueprints
  FOR SELECT
  TO authenticated
  USING (is_active = TRUE);

ALTER TABLE public.odin_shot_dna_memory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_shot_dna_auth_select" ON public.odin_shot_dna_memory;
CREATE POLICY "odin_shot_dna_auth_select"
  ON public.odin_shot_dna_memory
  FOR SELECT
  TO authenticated
  USING (status = 'active');

ALTER TABLE public.odin_take_preference_pairs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_pref_pairs_owner_select" ON public.odin_take_preference_pairs;
CREATE POLICY "odin_pref_pairs_owner_select"
  ON public.odin_take_preference_pairs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);`;
