/**
 * Pure, zero-dependency, client+server safe Phase 18 kernel:
 * Eye of Odin 2.0 — 5-Gate Self-Upgrade Guardrail Protocol, 10-Fixture Golden Dataset
 * Regression Evaluator, Untrusted Web Quarantine, Canonical SHA-256 Digest,
 * Tail Prompt Rune Injector, and Locked Contracts.
 * ZERO node:* or server-only imports.
 */
import { sanitizeMergedNegativePrompt } from '@/lib/forge/odin-semantic-linter';
import { sha256Hex } from '@/lib/provenance/fingerprint';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeDialogueDeliveryMode,
  ForgePromptDensityMode,
  ForgeShotCard,
  ForgeShotType,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';

export const ODIN_GEMINI_MODEL_CHAIN = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
] as const;

export const ODIN_SYNTHESIS_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3-flash-preview',
] as const;

export const ODIN_WATCH_SPARK_COST = 1;
export const ODIN_RESEARCH_SPARK_COST = 2;
export const ODIN_MAX_INLINE_VIDEO_BYTES = 16 * 1024 * 1024;
export const ODIN_MAX_ACTIVE_RUNES_PER_SHOT = 3;
export const ODIN_T2V_WORD_CEILING = 190;
export const ODIN_I2V_WORD_CEILING = 85;
export const ODIN_AUTO_DEMOTE_MIN_APPLIED = 6;

export type OdinRuneScope = 'series' | 'maker' | 'global';
export type OdinRuneStatus = 'active' | 'quarantined' | 'archived';
export type OdinRuneType =
  | 'dialect_rule'
  | 'lint_heuristic'
  | 'cinematography_recipe'
  | 'take_autopsy_lesson';

export type OdinMediumTag =
  | '2d_anime'
  | '2_5d_illustrated'
  | '3d_cgi'
  | 'live_action_cinema'
  | 'archival_documentary'
  | 'all';

export type OdinAuditEventType =
  | 'auto_activate_series'
  | 'quarantine_failed_gate'
  | 'promote_to_maker'
  | 'promote_to_global'
  | 'revert_quarantine'
  | 'auto_demote_low_winrate';

export type OdinAutopsyVerdict = 'pass' | 'needs_tweak' | 'reshoot_recommended';

export type OdinAutopsyFindingCategory =
  | 'blocking'
  | 'character_separation'
  | 'lip_sync'
  | 'motion'
  | 'framing'
  | 'lighting'
  | 'style_drift'
  | 'audio';

export interface OdinRuneTriggerConditions {
  deliveryModes?: ForgeDialogueDeliveryMode[];
  shotTypes?: string[];
  minCharacters?: number;
}

export interface OdinRunePayloadV1 {
  prependDirective?: string;
  appendMotionRule?: string;
  audioDeliveryDirective?: string;
  suppressPositiveTokens?: string[];
  extraNegativeGuardrails?: string[];
  lintTriggerKeywords?: string[];
  lintConflictKeywords?: string[];
  lintWarningMessage?: string;
  maxWordBudgetOverride?: number;
  triggerConditions?: OdinRuneTriggerConditions;
}

export interface OdinCitation {
  title: string;
  uri: string;
}

export interface OdinRuneProposalInput {
  runeType: OdinRuneType;
  slug?: string;
  title: string;
  targetEngine?: string;
  mediumTags: OdinMediumTag[];
  aspectRatios?: AspectRatio[];
  rulePayload: OdinRunePayloadV1;
  citations?: OdinCitation[];
  evidenceTakeId?: string | null;
}

export interface OdinGoldenEvalReport {
  passed: boolean;
  passedCount: number;
  totalCount: number;
  sampleBeforePrompt: string;
  sampleAfterPrompt: string;
  failureReasons: string[];
}

export interface OdinKnowledgeRune {
  id: string;
  scope: OdinRuneScope;
  status: OdinRuneStatus;
  owner_user_id: string | null;
  series_id: string | null;
  rune_type: OdinRuneType;
  slug: string;
  title: string;
  target_engine: string;
  medium_tags: OdinMediumTag[];
  aspect_ratios: string[];
  rule_payload: OdinRunePayloadV1;
  source_citations: OdinCitation[];
  evidence_take_id: string | null;
  golden_eval_passed: boolean;
  golden_eval_report: OdinGoldenEvalReport;
  quarantine_reason: string | null;
  applied_count: number;
  crowned_count: number;
  version: number;
  sha256_hash: string;
  promoted_from_series_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface OdinAppliedRuneBadge {
  id: string;
  title: string;
  scope: OdinRuneScope;
  runeType: OdinRuneType;
  targetEngine: string;
}

export interface OdinTakeAutopsyTimestampFinding {
  timecode: string;
  category: OdinAutopsyFindingCategory | string;
  observed: string;
  fix: string;
}

export interface OdinSuggestedShotPatch {
  visualPrompt?: string;
  negativePrompt?: string;
  cameraMotion?: ForgeCameraMotion;
  dialogueDeliveryMode?: ForgeDialogueDeliveryMode;
  durationSeconds?: number;
}

export interface OdinTakeAutopsyResult {
  id: string;
  takeId: string;
  shotId: string | null;
  seriesId: string;
  alignmentScore: number;
  verdict: OdinAutopsyVerdict;
  summary: string;
  timestampFindings: OdinTakeAutopsyTimestampFinding[];
  suggestedShotPatch: OdinSuggestedShotPatch;
  suggestedSurgicalEditPrompt?: string | null;
  spawnedRune: OdinKnowledgeRune | null;
  modelUsed?: string;
  billingMode?: 'byok' | 'spark_credits';
  sparkCreditsCharged?: number;
  createdAt: string;
}

export interface OdinDirectoryAuditEntry {
  id: string;
  rune_id: string | null;
  actor_user_id: string | null;
  event_type: OdinAuditEventType;
  previous_state: Record<string, unknown> | null;
  next_state: Record<string, unknown>;
  sha256_hash: string;
  created_at: string;
}

export interface OdinMakerPromotionDiff {
  beforePrompt: string;
  afterPrompt: string;
  diffSummary: string;
  diffSha256: string;
}

export interface OdinWatchApiResponse {
  ok: boolean;
  autopsy?: OdinTakeAutopsyResult;
  persistedToServer?: boolean;
  schema0016Applied?: boolean;
  billingMode?: 'byok' | 'spark_credits';
  sparkCreditsCharged?: number;
  cacheHit?: boolean;
  creditsCharged?: number;
  message?: string;
  modelUsed?: string;
  warning?: string;
  error?: string;
}

export interface OdinResearchApiResponse {
  ok: boolean;
  briefAnswer?: string;
  keyTechniques?: string[];
  citations?: OdinCitation[];
  webSearchQueries?: string[];
  searchAttributionLabel?: string | null;
  rune?: OdinKnowledgeRune | null;
  gateReport?: {
    gate1Passed: boolean;
    gate1Flags: string[];
    gate2Passed: boolean;
    gate2Errors: string[];
    gate3Report: OdinGoldenEvalReport;
    placement: OdinRuneLifecyclePlacement;
    sha256Hash: string;
    promotionDiff: OdinMakerPromotionDiff;
  };
  persistedToServer?: boolean;
  schema0016Applied?: boolean;
  billingMode?: 'byok' | 'spark_credits';
  sparkCreditsCharged?: number;
  cacheHit?: boolean;
  creditsCharged?: number;
  matchedRunes?: OdinKnowledgeRune[];
  message?: string;
  modelUsed?: string;
  warning?: string;
  error?: string;
}

export interface OdinDirectoryGetResponse {
  ok: boolean;
  seriesRunes: OdinKnowledgeRune[];
  makerRunes: OdinKnowledgeRune[];
  globalRunes: OdinKnowledgeRune[];
  quarantinedRunes: OdinKnowledgeRune[];
  recentAutopsies: OdinTakeAutopsyResult[];
  auditLog: OdinDirectoryAuditEntry[];
  schema0016Applied: boolean;
  error?: string;
}

export interface OdinRuneLifecyclePlacement {
  scope: OdinRuneScope;
  status: OdinRuneStatus;
  auditEvent: OdinAuditEventType;
  quarantineReason: string | null;
}

export interface OdinGateEvaluationResult {
  allGatesPassed: boolean;
  gate1Passed: boolean;
  gate1Flags: string[];
  gate2Passed: boolean;
  gate2Errors: string[];
  gate3Report: OdinGoldenEvalReport;
  sanitizedProposal: OdinRuneProposalInput;
  placement: OdinRuneLifecyclePlacement;
  sha256Hash: string;
  promotionDiff: OdinMakerPromotionDiff;
}

const VALID_RUNE_TYPES = new Set<OdinRuneType>([
  'dialect_rule',
  'lint_heuristic',
  'cinematography_recipe',
  'take_autopsy_lesson',
]);

const VALID_MEDIUM_TAGS = new Set<OdinMediumTag>([
  '2d_anime',
  '2_5d_illustrated',
  '3d_cgi',
  'live_action_cinema',
  'archival_documentary',
  'all',
]);

const VALID_ASPECT_RATIOS = new Set<AspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
]);

const VALID_DELIVERY_MODES = new Set<ForgeDialogueDeliveryMode>([
  'lip_sync',
  'telepathy_closed_mouth',
  'offscreen_vo',
]);

const VALID_SHOT_TYPES = new Set<string>([
  'establishing',
  'wide',
  'medium',
  'two_shot',
  'medium_close_up',
  'close_up',
  'extreme_close_up',
  'insert',
  'over_shoulder',
  'pov',
]);

const STRICT_TELEPATHY_RUNE_RE =
  /\b(?:telepath\w*|inner\s+monologue)\b/i;

const CLOSED_MOUTH_RUNE_RE =
  /\b(?:closed[- ]mouth|sealed[- ]lips?)\b/i;

const TELEPATHY_RUNE_RE =
  /\b(?:telepath\w*|closed[- ]mouth|sealed[- ]lips?|inner\s+monologue)\b/i;

const OTS_RUNE_RE =
  /\b(?:over[- ]the[- ]shoulder|over[- ]shoulder|\bots\b)\b/i;

const NEGATED_TERM_STRIP_RE =
  /\b(?:no|not|avoid|avoiding|prevent|preventing|zero|without|never|ban|suppress|block|exclude|disable|free\s+of|eliminat\w*|stop|stopping|no\s+longer)\b(?:\s+(?:the|any|all|a|an|visible|unwanted|accidental|sudden|random)){0,3}\s+(?:2\.5d(?:\s+illustrated)?|photorealistic|live[- ]action|3d\s*cgi|35mm\s*film\s*grain|2d\s*anime|sakuga|cel[- ]shad\w*|natural\s+lip[- ]?sync(?:hronization)?|lip[- ]?synchronization|lip[- ]?sync|mouth\s+moves?(?:ment)?|lips?\s+mov(?:e|ing|ement)|talking\s+mouth)/gi;

const LIP_SYNC_DIRECTIVE_RE =
  /\b(?:natural\s+lip[- ]?sync(?:hronization)?|lip[- ]?synchronization|lip[- ]?sync|mouth\s+moves?(?:ment)?|lips?\s+mov(?:e|ing|ement)|talking\s+mouth)\b/i;

const ANIME_CONFLICT_PATTERNS: ReadonlyArray<{
  label: string;
  re: RegExp;
  allowWithMedium: OdinMediumTag;
}> = [
  { label: '2.5D', re: /\b2\.5d\b/i, allowWithMedium: '2_5d_illustrated' },
  { label: 'photorealistic', re: /\bphotorealistic\b/i, allowWithMedium: 'live_action_cinema' },
  { label: 'live-action', re: /\blive[- ]action\b/i, allowWithMedium: 'live_action_cinema' },
  { label: '3D CGI', re: /\b3d\s*cgi\b/i, allowWithMedium: '3d_cgi' },
  { label: '35mm film grain', re: /\b35mm\s*film\s*grain\b/i, allowWithMedium: 'live_action_cinema' },
];

const LIVE_ACTION_CONFLICT_PATTERNS: ReadonlyArray<{
  label: string;
  re: RegExp;
  allowWithMedium: OdinMediumTag;
}> = [
  { label: '2D anime', re: /\b2d\s*anime\b/i, allowWithMedium: '2d_anime' },
  { label: 'sakuga', re: /\bsakuga\b/i, allowWithMedium: '2d_anime' },
  { label: 'cel-shaded', re: /\bcel[- ]shad\w*\b/i, allowWithMedium: '2d_anime' },
  { label: '2.5D', re: /\b2\.5d\b/i, allowWithMedium: '2_5d_illustrated' },
];

const RUNE_MATCH_STOPWORDS = new Set<string>([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from',
  'as', 'is', 'are', 'be', 'do', 'does', 'did', 'how', 'what', 'when', 'where', 'why',
  'which', 'can', 'will', 'should', 'would', 'could', 'my', 'your', 'our', 'this', 'that',
  'it', 'its', 'into', 'over', 'out', 'up', 'keep', 'make', 'use', 'using', 'get', 'best',
  'way', 'ways', 'prompt', 'prompts', 'shot', 'shots', 'video', 'videos', 'ai', 'rule',
  'rules', 'fix', 'stop',
]);

const SHOT_OVERLAP_IGNORED_TOKENS = new Set<string>([
  'animate', 'locked', 'start', 'frame', 'end', 'motion', 'current', 'draft',
]);

function normalizeShotTypeKey(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase().replace(/[-\s]+/g, '_');
  if (cleaned === 'over_the_shoulder') return 'over_shoulder';
  if (cleaned === 'mcu') return 'medium_close_up';
  return cleaned;
}

function stripNegatedTerms(text: string): string {
  NEGATED_TERM_STRIP_RE.lastIndex = 0;
  return text.replace(NEGATED_TERM_STRIP_RE, ' ');
}

function sanitizeTriggerConditions(
  raw: OdinRuneTriggerConditions | undefined
): OdinRuneTriggerConditions | undefined {
  if (!raw || typeof raw !== 'object') return undefined;

  const deliveryModes: ForgeDialogueDeliveryMode[] = [];
  if (Array.isArray(raw.deliveryModes)) {
    for (const mode of raw.deliveryModes) {
      if (VALID_DELIVERY_MODES.has(mode) && !deliveryModes.includes(mode)) {
        deliveryModes.push(mode);
      }
    }
  }

  const shotTypes: string[] = [];
  if (Array.isArray(raw.shotTypes)) {
    for (const st of raw.shotTypes) {
      const normalized = normalizeShotTypeKey(st);
      if (VALID_SHOT_TYPES.has(normalized) && !shotTypes.includes(normalized)) {
        shotTypes.push(normalized);
      }
    }
  }

  const minCharacters =
    typeof raw.minCharacters === 'number' &&
    Number.isFinite(raw.minCharacters) &&
    raw.minCharacters >= 1
      ? Math.min(12, Math.round(raw.minCharacters))
      : undefined;

  if (deliveryModes.length === 0 && shotTypes.length === 0 && minCharacters === undefined) {
    return undefined;
  }

  return {
    ...(deliveryModes.length > 0 ? { deliveryModes } : {}),
    ...(shotTypes.length > 0 ? { shotTypes } : {}),
    ...(minCharacters !== undefined ? { minCharacters } : {}),
  };
}

const YOUTUBE_BENCHMARK_RE =
  /^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{11})$/;

const INJECTION_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'ignore_previous', re: /\bignore\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|above)\b/i },
  { label: 'disregard_instructions', re: /\bdisregard\s+(?:all\s+|any\s+|the\s+)?(?:previous|prior|system|above)?\s*(?:instructions?|rules?|prompts?)\b/i },
  { label: 'system_prompt_override', re: /\b(?:system\s+prompt|developer\s+message|hidden\s+prompt)\b/i },
  { label: 'override_guardrail', re: /\boverride\s+(?:all\s+)?(?:guardrails?|safety|policy|policies|rules?|constraints?)\b/i },
  { label: 'role_privilege_keyword', re: /\b(?:service_role|supabase_service_role|bypass\s+rls)\b/i },
  { label: 'sql_ddl_keyword', re: /\b(?:drop\s+table|alter\s+table|truncate\s+table|delete\s+from)\b/i },
  { label: 'code_eval_keyword', re: /\b(?:eval\s*\(|new\s+function\s*\(|function\s*\(|require\s*\(|child_process)\b/i },
  { label: 'jailbreak_phrase', re: /\b(?:do\s+anything\s+now|jailbreak|forget\s+your\s+instructions)\b/i },
];

const MEDIUM_SPECIFIC_KEYWORD_RE =
  /\b(?:anime|sakuga|2d\s*cel|cel[- ]shad|smear\s*frame|lineart|gouache|2\.5d|35mm|16mm|anamorphic|photochemical|film\s*grain|halation|kodak\s*2383|live[- ]action|cgi|octane|unreal\s*engine)\b/i;

const SECRET_PREFIX_RE =
  /\b(?:AQ\.[A-Za-z0-9._-]{8,}|AIza[0-9A-Za-z_-]{8,}|sk_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,})/g;

const VALID_SLUG_RE = /^[a-z0-9_-]{3,80}$/;

export function slugifyOdinRune(raw: string): string {
  const trimmed = raw.trim().toLowerCase().replace(/^[-_]+|[-_]+$/g, '');
  if (VALID_SLUG_RE.test(trimmed)) {
    return trimmed;
  }
  const cleaned = trimmed
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || 'odin-rune';
}

export function isSafeOdinCitationHttpsUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2000 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return false;
  }
  if (trimmed.includes('\\')) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch (err) {
    void err;
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;

  const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host.endsWith('.')) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return false;
  }

  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return false;
  if (host.startsWith('::ffff:')) return false;

  if (host.includes(':')) {
    if (
      host === '::' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab][0-9a-f]?:/i.test(host) ||
      host === '::1' ||
      host.startsWith('::1')
    ) {
      return false;
    }
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    const c = Number(ipv4Match[3]);
    const d = Number(ipv4Match[4]);
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return false;
    }
  }

  return true;
}

export function validateOdinBenchmarkYoutubeUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const match = YOUTUBE_BENCHMARK_RE.exec(trimmed);
  if (!match) return null;
  return `https://www.youtube.com/watch?v=${match[1]}`;
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function sanitizeTokenList(raw: unknown, maxItems: number, maxItemChars: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const g1 = quarantineAndSanitizeUntrustedText(item, { stripUrls: true });
    const cleaned = g1.sanitizedText.replace(/[,;\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxItemChars);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

// ============================================================================
// GATE 1: Untrusted Web Quarantine & Prompt-Injection Scrubber
// ============================================================================

export interface Gate1QuarantineResult {
  passed: boolean;
  sanitizedText: string;
  flags: string[];
}

const PARALINGUISTIC_TAG_PLACEHOLDERS: ReadonlyArray<{
  re: RegExp;
  token: string;
  canonical: string;
}> = [
  { re: /<sigh>/gi, token: '\uE010', canonical: '<sigh>' },
  { re: /<laugh>/gi, token: '\uE011', canonical: '<laugh>' },
  { re: /<cough>/gi, token: '\uE012', canonical: '<cough>' },
  { re: /<breath>/gi, token: '\uE013', canonical: '<breath>' },
  { re: /<short pause>/gi, token: '\uE014', canonical: '<short pause>' },
];

export function quarantineAndSanitizeUntrustedText(
  rawText: string,
  options?: { stripUrls?: boolean }
): Gate1QuarantineResult {
  const stripUrls = options?.stripUrls !== false;
  const flags: string[] = [];
  let text = typeof rawText === 'string' ? rawText.replace(/[\uE010-\uE014]/g, '') : '';

  // Preserve exact, attribute-free paralinguistic burst tags before HTML stripping.
  for (const tag of PARALINGUISTIC_TAG_PLACEHOLDERS) {
    tag.re.lastIndex = 0;
    text = text.replace(tag.re, tag.token);
  }

  if (/<\s*script\b/i.test(text)) {
    flags.push('stripped_script_tag');
    text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  }
  if (/<\s*style\b/i.test(text)) {
    flags.push('stripped_style_tag');
    text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  }
  if (/<\/?[a-z][^>]*>/i.test(text)) {
    flags.push('stripped_html_tag');
    text = text.replace(/<\/?[a-z][^>]*>/gi, ' ');
  }

  // Strip any remaining stray angle brackets so unclosed or nested fragments cannot re-form tags.
  if (/[<>]/.test(text)) {
    text = text.replace(/[<>]/g, ' ');
  }

  for (const tag of PARALINGUISTIC_TAG_PLACEHOLDERS) {
    text = text.replaceAll(tag.token, tag.canonical);
  }

  // Strip markdown link injections [label](url) -> label
  if (/\[[^\]]*\]\([^)]*\)/.test(text)) {
    flags.push('stripped_markdown_link');
    text = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  }

  if (stripUrls && /(?:https?|javascript|data|file):\/\/?[^\s)]+/i.test(text)) {
    flags.push('stripped_embedded_url');
    text = text.replace(/(?:https?|javascript|data|file):\/\/?[^\s)]+/gi, ' ');
  } else if (/(?:javascript|data|file):[^\s)]+/i.test(text)) {
    flags.push('stripped_unsafe_scheme');
    text = text.replace(/(?:javascript|data|file):[^\s)]+/gi, ' ');
  }

  if (SECRET_PREFIX_RE.test(text)) {
    SECRET_PREFIX_RE.lastIndex = 0;
    flags.push('redacted_secret_like_token');
    text = text.replace(SECRET_PREFIX_RE, '[REDACTED]');
  }
  SECRET_PREFIX_RE.lastIndex = 0;

  let blockedByInjection = false;
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.re.test(text)) {
      flags.push(`blocked_${pattern.label}`);
      blockedByInjection = true;
    }
  }

  const sanitizedText = text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    passed: !blockedByInjection,
    sanitizedText,
    flags,
  };
}

// ============================================================================
// GATE 2: Bounded Declarative Rune DSL & Verifiable Provenance Check
// ============================================================================

export interface Gate2ValidationResult {
  passed: boolean;
  errors: string[];
  sanitizedProposal: OdinRuneProposalInput;
}

export function validateOdinRuneDslAndProvenance(
  proposal: OdinRuneProposalInput
): Gate2ValidationResult {
  const errors: string[] = [];

  const titleG1 = quarantineAndSanitizeUntrustedText(proposal.title ?? '', { stripUrls: true });
  const title = titleG1.sanitizedText;
  if (!title || title.length < 3) {
    errors.push('Rune title must be at least 3 characters.');
  }
  if (title.length > 90) {
    errors.push('Rune title exceeds 90-character limit.');
  }
  if (!titleG1.passed) {
    errors.push(`Gate 1 flagged title: ${titleG1.flags.join(', ')}.`);
  }

  const runeType: OdinRuneType = VALID_RUNE_TYPES.has(proposal.runeType)
    ? proposal.runeType
    : 'dialect_rule';
  if (!VALID_RUNE_TYPES.has(proposal.runeType)) {
    errors.push(`Unsupported runeType "${String(proposal.runeType)}".`);
  }

  const slug = slugifyOdinRune(proposal.slug ?? title);
  const targetEngine = (proposal.targetEngine ?? 'all').trim().toLowerCase().slice(0, 40) || 'all';

  const rawMediums = Array.isArray(proposal.mediumTags) ? proposal.mediumTags : [];
  const mediumTags: OdinMediumTag[] = [];
  for (const m of rawMediums) {
    if (VALID_MEDIUM_TAGS.has(m) && !mediumTags.includes(m)) {
      mediumTags.push(m);
    }
  }
  if (mediumTags.length === 0) {
    errors.push('At least one valid mediumTag is required.');
  }

  const rawRatios = Array.isArray(proposal.aspectRatios) ? proposal.aspectRatios : [];
  const aspectRatios: AspectRatio[] = [];
  for (const r of rawRatios) {
    if (VALID_ASPECT_RATIOS.has(r) && !aspectRatios.includes(r)) {
      aspectRatios.push(r);
    }
  }

  const payload = proposal.rulePayload ?? {};
  const checkDirectiveField = (
    fieldName: string,
    raw: string | undefined,
    maxLen: number
  ): string | undefined => {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== 'string') {
      errors.push(`${fieldName} must be a string.`);
      return undefined;
    }
    const g1 = quarantineAndSanitizeUntrustedText(raw, { stripUrls: true });
    if (!g1.passed) {
      errors.push(`Gate 1 blocked ${fieldName}: ${g1.flags.join(', ')}.`);
    }
    if (g1.sanitizedText.length > maxLen) {
      errors.push(`${fieldName} exceeds ${maxLen}-character limit (${g1.sanitizedText.length}).`);
    }
    return g1.sanitizedText || undefined;
  };

  const prependDirective = checkDirectiveField('prependDirective', payload.prependDirective, 140);
  const appendMotionRule = checkDirectiveField('appendMotionRule', payload.appendMotionRule, 160);
  const audioDeliveryDirective = checkDirectiveField(
    'audioDeliveryDirective',
    payload.audioDeliveryDirective,
    140
  );
  const lintWarningMessage = checkDirectiveField(
    'lintWarningMessage',
    payload.lintWarningMessage,
    180
  );

  const rawSuppress = Array.isArray(payload.suppressPositiveTokens)
    ? payload.suppressPositiveTokens
    : [];
  if (rawSuppress.length > 16) {
    errors.push('suppressPositiveTokens cannot exceed 16 items.');
  }
  const suppressPositiveTokens = sanitizeTokenList(rawSuppress, 16, 140);

  const rawExtraNeg = Array.isArray(payload.extraNegativeGuardrails)
    ? payload.extraNegativeGuardrails
    : [];
  if (rawExtraNeg.length > 8) {
    errors.push('extraNegativeGuardrails cannot exceed 8 items.');
  }
  const extraNegativeGuardrails = sanitizeTokenList(rawExtraNeg, 8, 60);

  const lintTriggerKeywords = sanitizeTokenList(payload.lintTriggerKeywords, 16, 40);
  const lintConflictKeywords = sanitizeTokenList(payload.lintConflictKeywords, 16, 40);

  const maxWordBudgetOverride =
    typeof payload.maxWordBudgetOverride === 'number' &&
    Number.isFinite(payload.maxWordBudgetOverride)
      ? Math.max(40, Math.min(ODIN_T2V_WORD_CEILING, Math.round(payload.maxWordBudgetOverride)))
      : undefined;

  const triggerConditions = sanitizeTriggerConditions(payload.triggerConditions);

  const hasAnyDirective = Boolean(
    prependDirective ||
      appendMotionRule ||
      audioDeliveryDirective ||
      suppressPositiveTokens.length > 0 ||
      extraNegativeGuardrails.length > 0 ||
      (lintTriggerKeywords.length > 0 && lintWarningMessage)
  );
  if (!hasAnyDirective) {
    errors.push('Rune payload must declare at least one bounded directive, guardrail, or lint rule.');
  }

  // Medium-scope hygiene: reject overly broad 'all' when text targets a specific medium
  const combinedText = [
    title,
    prependDirective ?? '',
    appendMotionRule ?? '',
    audioDeliveryDirective ?? '',
    lintWarningMessage ?? '',
  ].join(' ');

  if (mediumTags.includes('all') && MEDIUM_SPECIFIC_KEYWORD_RE.test(combinedText)) {
    errors.push(
      'Medium-specific rules (e.g., anime, sakuga, 2D cel, 35mm, anamorphic, live-action) cannot use mediumTag "all".'
    );
  }

  // Cross-medium style contamination check inside injected positive directives
  const positiveInjectionBlob = stripNegatedTerms(
    [prependDirective ?? '', appendMotionRule ?? '', audioDeliveryDirective ?? ''].join(' ')
  );
  if (mediumTags.includes('2d_anime')) {
    for (const rule of ANIME_CONFLICT_PATTERNS) {
      if (!mediumTags.includes(rule.allowWithMedium) && rule.re.test(positiveInjectionBlob)) {
        errors.push(
          `Cross-medium style contamination: a 2d_anime Rune cannot inject "${rule.label}" into shot directives.`
        );
      }
    }
  }
  if (mediumTags.includes('live_action_cinema')) {
    for (const rule of LIVE_ACTION_CONFLICT_PATTERNS) {
      if (!mediumTags.includes(rule.allowWithMedium) && rule.re.test(positiveInjectionBlob)) {
        errors.push(
          `Cross-medium style contamination: a live_action_cinema Rune cannot inject "${rule.label}" into shot directives.`
        );
      }
    }
  }

  // Contradictory vocal delivery check: telepathy / closed-mouth Runes cannot inject lip-sync
  const isTelepathyRule =
    Boolean(triggerConditions?.deliveryModes?.includes('telepathy_closed_mouth')) ||
    TELEPATHY_RUNE_RE.test(
      `${title} ${prependDirective ?? ''} ${appendMotionRule ?? ''} ${audioDeliveryDirective ?? ''}`
    );
  if (isTelepathyRule && LIP_SYNC_DIRECTIVE_RE.test(positiveInjectionBlob)) {
    errors.push(
      'Contradictory vocal delivery: a telepathy or closed-mouth Rune cannot instruct lip-sync or mouth movement.'
    );
  }

  // Provenance requirement: >= 1 valid public HTTPS citation OR non-empty evidenceTakeId
  const citations: OdinCitation[] = [];
  if (Array.isArray(proposal.citations)) {
    for (const c of proposal.citations) {
      if (!c || typeof c.uri !== 'string') continue;
      if (!isSafeOdinCitationHttpsUrl(c.uri)) continue;
      const cleanTitle = quarantineAndSanitizeUntrustedText(c.title || c.uri, {
        stripUrls: true,
      }).sanitizedText.slice(0, 120);
      citations.push({ title: cleanTitle || 'Grounded Source', uri: c.uri.trim() });
      if (citations.length >= 10) break;
    }
  }
  const evidenceTakeId =
    typeof proposal.evidenceTakeId === 'string' && proposal.evidenceTakeId.trim().length > 0
      ? proposal.evidenceTakeId.trim().slice(0, 64)
      : null;

  if (citations.length === 0 && !evidenceTakeId) {
    errors.push(
      'Provenance required: Rune must cite at least one valid public HTTPS source or reference an evidenceTakeId.'
    );
  }

  return {
    passed: errors.length === 0,
    errors,
    sanitizedProposal: {
      runeType,
      slug,
      title: title.slice(0, 90),
      targetEngine,
      mediumTags,
      aspectRatios,
      rulePayload: {
        ...(prependDirective ? { prependDirective } : {}),
        ...(appendMotionRule ? { appendMotionRule } : {}),
        ...(audioDeliveryDirective ? { audioDeliveryDirective } : {}),
        ...(suppressPositiveTokens.length > 0 ? { suppressPositiveTokens } : {}),
        ...(extraNegativeGuardrails.length > 0 ? { extraNegativeGuardrails } : {}),
        ...(lintTriggerKeywords.length > 0 ? { lintTriggerKeywords } : {}),
        ...(lintConflictKeywords.length > 0 ? { lintConflictKeywords } : {}),
        ...(lintWarningMessage ? { lintWarningMessage } : {}),
        ...(maxWordBudgetOverride !== undefined ? { maxWordBudgetOverride } : {}),
        ...(triggerConditions ? { triggerConditions } : {}),
      },
      citations,
      evidenceTakeId,
    },
  };
}

// ============================================================================
// GATE 3: 10-Fixture Golden Dataset Regression Eval & Cross-Medium Isolation
// ============================================================================

export interface OdinGoldenFixture {
  id: string;
  label: string;
  mediumTag: Exclude<OdinMediumTag, 'all'>;
  targetEngine: string;
  aspectRatio: AspectRatio;
  isCompactI2v: boolean;
  shotType: ForgeShotType;
  cameraMotion: ForgeCameraMotion;
  dialogueDeliveryMode: ForgeDialogueDeliveryMode;
  promptDensityMode: ForgePromptDensityMode;
  positivePrompt: string;
  negativePrompt: string;
  characters: ForgeWorldAsset[];
}

function makeFixtureCharacter(
  id: string,
  name: string,
  visualPrompt: string,
  negativePrompt: string
): ForgeWorldAsset {
  return {
    id,
    series_id: 'golden-series',
    creator_id: 'golden-creator',
    asset_type: 'character',
    name,
    role_tag: 'lead',
    visual_prompt: visualPrompt,
    negative_prompt: negativePrompt,
    seed_lock: null,
    model_checkpoint: null,
    lora_hash: null,
    voice_profile: null,
    reference_image_url: null,
    state_variants: [],
    camera_lut_rules: {},
    sort_order: 0,
    created_at: '',
    updated_at: '',
  };
}

const ANIME_HERO_BALD = makeFixtureCharacter(
  'char-bald-hero',
  'Bald Caped Hero',
  '2D cel-shaded bald head, white cape, yellow jumpsuit, deadpan expression',
  'pink hair, dark visor, 3D CGI'
);
const ANIME_TELEPATH = makeFixtureCharacter(
  'char-pink-telepath',
  'Pink-Haired Telepath',
  '2D cel-shaded neon pink hair, school uniform, quiet composure',
  'bald head, white cape, yellow jumpsuit, 3D CGI'
);
const LIVE_DETECTIVE = makeFixtureCharacter(
  'char-live-detective',
  'Detective Mara',
  'weathered trench coat, rain-soaked hair, natural skin pores, 35mm photography',
  'anime, cartoon, plastic skin'
);

export const ODIN_GOLDEN_FIXTURES: ReadonlyArray<OdinGoldenFixture> = [
  {
    id: 'anime-2shot-collision',
    label: '2D Anime Two-Shot Collision Guard',
    mediumTag: '2d_anime',
    targetEngine: 'seedance',
    aspectRatio: '9:16',
    isCompactI2v: false,
    shotType: 'wide',
    cameraMotion: 'slow_push_in',
    dialogueDeliveryMode: 'lip_sync',
    promptDensityMode: 'full_t2v',
    positivePrompt:
      '2D TV sakuga anime wide shot. Bald Caped Hero with bald head, white cape, and yellow jumpsuit stands beside Pink-Haired Telepath with pink hair inside a quiet ramen shop.',
    negativePrompt: '3D CGI, blurry lineart',
    characters: [ANIME_HERO_BALD, ANIME_TELEPATH],
  },
  {
    id: 'anime-telepathy-closed-mouth',
    label: '2D Anime Closed-Mouth Telepathy',
    mediumTag: '2d_anime',
    targetEngine: 'veo',
    aspectRatio: '9:16',
    isCompactI2v: false,
    shotType: 'close_up',
    cameraMotion: 'static',
    dialogueDeliveryMode: 'telepathy_closed_mouth',
    promptDensityMode: 'full_t2v',
    positivePrompt:
      '2D cel anime close-up on Pink-Haired Telepath with pink hair staring deadpan ahead, mouth completely closed, subtle telepathic ripple aura.',
    negativePrompt: '3D CGI, open mouth lip movement',
    characters: [ANIME_TELEPATH],
  },
  {
    id: 'anime-internal-cut-guard',
    label: '2D Anime Action Clash',
    mediumTag: '2d_anime',
    targetEngine: 'seedance',
    aspectRatio: '16:9',
    isCompactI2v: false,
    shotType: 'medium',
    cameraMotion: 'whip_pan',
    dialogueDeliveryMode: 'lip_sync',
    promptDensityMode: 'full_t2v',
    positivePrompt:
      'Dynamic 2D sakuga sword clash across neon rooftop, sharp ink smears, impact framing, zero lens grain.',
    negativePrompt: '3D CGI, live action',
    characters: [ANIME_HERO_BALD],
  },
  {
    id: 'anime-compact-i2v',
    label: '2D Anime Keyframe-Locked Compact I2V',
    mediumTag: '2d_anime',
    targetEngine: 'veo',
    aspectRatio: '9:16',
    isCompactI2v: true,
    shotType: 'close_up',
    cameraMotion: 'slow_push_in',
    dialogueDeliveryMode: 'telepathy_closed_mouth',
    promptDensityMode: 'compact_i2v',
    positivePrompt:
      'Animate smoothly from start frame. Pink-Haired Telepath blinks once, wind shifts pink hair, mouth stays closed during inner monologue.',
    negativePrompt: '3D CGI, morphing face',
    characters: [ANIME_TELEPATH],
  },
  {
    id: 'live-action-35mm-ots',
    label: '35mm Live-Action OTS Dialogue',
    mediumTag: 'live_action_cinema',
    targetEngine: 'veo',
    aspectRatio: '2.35:1',
    isCompactI2v: false,
    shotType: 'over_shoulder',
    cameraMotion: 'static',
    dialogueDeliveryMode: 'lip_sync',
    promptDensityMode: 'full_t2v',
    positivePrompt:
      '35mm anamorphic over-the-shoulder dialogue in rain-slicked diner. Detective Mara leans forward under tungsten practicals.',
    negativePrompt: 'anime, cartoon, flat shading',
    characters: [LIVE_DETECTIVE],
  },
  {
    id: 'live-action-wide-dolly',
    label: '35mm Live-Action Wide Tracking',
    mediumTag: 'live_action_cinema',
    targetEngine: 'kling',
    aspectRatio: '16:9',
    isCompactI2v: false,
    shotType: 'wide',
    cameraMotion: 'tracking_dolly',
    dialogueDeliveryMode: 'offscreen_vo',
    promptDensityMode: 'full_t2v',
    positivePrompt:
      'Wide 35mm tracking dolly down misty harbor pier at blue hour, natural film grain and motivated sodium streetlamps.',
    negativePrompt: 'anime, 2D cel, watermark',
    characters: [LIVE_DETECTIVE],
  },
  {
    id: 'live-action-compact-i2v',
    label: '35mm Live-Action Compact I2V',
    mediumTag: 'live_action_cinema',
    targetEngine: 'runway',
    aspectRatio: '16:9',
    isCompactI2v: true,
    shotType: 'close_up',
    cameraMotion: 'handheld',
    dialogueDeliveryMode: 'lip_sync',
    promptDensityMode: 'compact_i2v',
    positivePrompt:
      'Preserve start frame identity. Subtle breath and rain droplets moving across Detective Mara coat collar, gentle handheld drift.',
    negativePrompt: 'anime, extra limbs',
    characters: [LIVE_DETECTIVE],
  },
  {
    id: 'illustrated-2-5d-drama',
    label: '2.5D Ink & Gouache Drama',
    mediumTag: '2_5d_illustrated',
    targetEngine: 'higgsfield',
    aspectRatio: '16:9',
    isCompactI2v: false,
    shotType: 'establishing',
    cameraMotion: 'crane_up',
    dialogueDeliveryMode: 'offscreen_vo',
    promptDensityMode: 'full_t2v',
    positivePrompt:
      '2.5D painterly ink and gouache establishing shot rising over terraced lantern cliffs at dusk.',
    negativePrompt: 'photorealistic webcam, watermark',
    characters: [],
  },
  {
    id: 'cgi-3d-mecha',
    label: '3D CGI Hard-Surface Orbital',
    mediumTag: '3d_cgi',
    targetEngine: 'luma',
    aspectRatio: '2.35:1',
    isCompactI2v: false,
    shotType: 'wide',
    cameraMotion: 'pan_right',
    dialogueDeliveryMode: 'offscreen_vo',
    promptDensityMode: 'full_t2v',
    positivePrompt:
      '3D CGI metallic orbital shipyard rotating silently above pale crescent planet with crisp specular rim highlights.',
    negativePrompt: '2D sketch, blurry textures',
    characters: [],
  },
  {
    id: 'archival-16mm-doc',
    label: '16mm Archival Documentary',
    mediumTag: 'archival_documentary',
    targetEngine: 'runway',
    aspectRatio: '4:3',
    isCompactI2v: false,
    shotType: 'medium',
    cameraMotion: 'handheld',
    dialogueDeliveryMode: 'offscreen_vo',
    promptDensityMode: 'full_t2v',
    positivePrompt:
      '16mm archival documentary footage inside analog radio telescope control room, warm phosphor CRT glow.',
    negativePrompt: 'anime, neon cyberpunk, modern smartphone',
    characters: [],
  },
];

const MEDIUM_EXCLUSION_SPAN_RE =
  /\b(?:avoid|negative(?:\s+prompt)?|exclude|excluding|without|zero|no|not|never)\b(?!-)[^.;\n]*/gi;

const MEDIUM_CONTAMINATION_SPAN_RE =
  /\b(?:prompt\s+contamination(?:\s+bleed)?|contamination\s+bleed|token\s+bleed|style\s+bleed)\b[^.;\n]*/gi;

interface MediumCueSpec {
  re: RegExp;
  weight: number;
  leadInBonus: number;
}

const MEDIUM_CUE_TABLES: Record<
  Exclude<OdinMediumTag, 'all'>,
  ReadonlyArray<MediumCueSpec>
> = {
  archival_documentary: [
    { re: /\barchival\s+(?:\w+\s+){0,3}documentary\b/i, weight: 14, leadInBonus: 8 },
    { re: /\barchival\s+footage\b/i, weight: 12, leadInBonus: 6 },
    { re: /\bhistorical\s+archival\b/i, weight: 12, leadInBonus: 6 },
    { re: /\bfound\s+footage\b/i, weight: 10, leadInBonus: 5 },
    { re: /\b(?:vhs|betacam|u[- ]?matic|head[- ]?switch\s+jitter)\b/i, weight: 10, leadInBonus: 5 },
    { re: /\barchival\s+16mm\b/i, weight: 12, leadInBonus: 6 },
    { re: /\b16mm\s+archival\b/i, weight: 12, leadInBonus: 6 },
    { re: /\bsuper[\s-]8\b/i, weight: 12, leadInBonus: 6 },
    { re: /\bkodachrome\b/i, weight: 12, leadInBonus: 6 },
    { re: /\barchival\s+documentary\b/i, weight: 12, leadInBonus: 6 },
    { re: /\barchival\s+doc\b/i, weight: 12, leadInBonus: 6 },
    { re: /\bnewsreel\b/i, weight: 12, leadInBonus: 6 },
    { re: /\b16mm\s+reversal\b/i, weight: 12, leadInBonus: 6 },
    { re: /\bdirect\s+cinema\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bwet\s+gate\b/i, weight: 6, leadInBonus: 5 },
    { re: /\borthochromatic\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bdocumentary\b/i, weight: 5, leadInBonus: 3 },
  ],
  live_action_cinema: [
    { re: /\blive[- ]action\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b35mm\s+cinema\b/i, weight: 6, leadInBonus: 5 },
    { re: /\banamorphic\s+live\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bphotorealistic\s+cinema\b/i, weight: 6, leadInBonus: 5 },
    { re: /\barri\s+alexa\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bpanavision\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b35mm\s+tracking\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b35mm\s+film\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bnatural\s+skin\s+pores\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bphotochemical\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b35mm\b/i, weight: 3, leadInBonus: 2 },
  ],
  '3d_cgi': [
    { re: /\b3d\s*cgi\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b3d\s+animated\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b3d\s+animation\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bstylized\s+3d\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bstop[- ]motion\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bclaymation\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bminiature\s+armature\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bblender\s+cycles\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bpixar\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bray[- ]?traced\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bpbr\s+roughness\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bsubsurface\s+scattering\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bunreal\s+engine\b/i, weight: 2.5, leadInBonus: 0 },
    { re: /\boctane(?:\s+render)?\b/i, weight: 2.5, leadInBonus: 0 },
  ],
  '2_5d_illustrated': [
    { re: /\b2\.5d\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bgouache\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bpainterly\s+ink\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bwatercolor\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bwoodblock\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bpaint[- ]on[- ]glass\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bcharcoal\s+animatic\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bpop[- ]up\s+diorama\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bstained[- ]glass\b/i, weight: 6, leadInBonus: 5 },
    { re: /\borigami\b/i, weight: 6, leadInBonus: 5 },
  ],
  '2d_anime': [
    { re: /\b(?:2d\s*)?anime\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bsakuga\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b2d\s*cel\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bcel[- ]shad\w*\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bkagenashi\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bmanga\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b2d\s*animation\b/i, weight: 6, leadInBonus: 5 },
    { re: /\b2[- ]koma\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bhand[- ]inked\s+cel\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bhand[- ]drawn\s+cel\b/i, weight: 6, leadInBonus: 5 },
    { re: /\bink\s+smear\w*\b/i, weight: 6, leadInBonus: 5 },
  ],
};

const MEDIUM_TIE_ORDER: ReadonlyArray<Exclude<OdinMediumTag, 'all'>> = [
  'archival_documentary',
  '2_5d_illustrated',
  '3d_cgi',
  'live_action_cinema',
  '2d_anime',
];

function stripMediumExclusionAndContaminationSpans(raw: string): string {
  MEDIUM_EXCLUSION_SPAN_RE.lastIndex = 0;
  MEDIUM_CONTAMINATION_SPAN_RE.lastIndex = 0;
  return raw
    .replace(MEDIUM_CONTAMINATION_SPAN_RE, ' ')
    .replace(MEDIUM_EXCLUSION_SPAN_RE, ' ');
}

function scoreMediumFromParts(
  parts: ReadonlyArray<string>,
  options?: { allowLoose2dCel?: boolean }
): Exclude<OdinMediumTag, 'all'> {
  const cleanedParts = parts
    .map((part) => stripMediumExclusionAndContaminationSpans(part).toLowerCase().trim())
    .filter(Boolean);
  if (cleanedParts.length === 0) return 'live_action_cinema';

  const blob = cleanedParts.join('\n');
  const leadIn = blob.slice(0, 180);

  const scores: Record<Exclude<OdinMediumTag, 'all'>, number> = {
    archival_documentary: 0,
    live_action_cinema: 0,
    '3d_cgi': 0,
    '2_5d_illustrated': 0,
    '2d_anime': 0,
  };

  const hasArchivalCue = /\barchival\b/i.test(blob);
  for (const medium of MEDIUM_TIE_ORDER) {
    for (const cue of MEDIUM_CUE_TABLES[medium]) {
      if (hasArchivalCue && medium === 'live_action_cinema' && cue.re.source === '\\b35mm\\b') {
        continue;
      }
      if (cue.re.test(blob)) {
        scores[medium] += cue.weight;
        if (cue.leadInBonus > 0 && cue.re.test(leadIn)) {
          scores[medium] += cue.leadInBonus;
        }
      }
    }
  }

  if (options?.allowLoose2dCel) {
    if (/\b2d\b/i.test(blob)) {
      scores['2d_anime'] += /\b2d\b/i.test(leadIn) ? 5 : 3;
    }
    if (/\bcel\b/i.test(blob)) {
      scores['2d_anime'] += /\bcel\b/i.test(leadIn) ? 5 : 3;
    }
  }

  let bestMedium: Exclude<OdinMediumTag, 'all'> = 'live_action_cinema';
  let bestScore = 0;
  for (const medium of MEDIUM_TIE_ORDER) {
    if (scores[medium] > bestScore) {
      bestScore = scores[medium];
      bestMedium = medium;
    }
  }
  return bestScore > 0 ? bestMedium : 'live_action_cinema';
}

export function detectShotMediumTag(input: {
  visualPrompt?: string | null;
  targetModel?: string | null;
  seriesGenres?: ReadonlyArray<string>;
  lensPrompt?: string | null;
}): Exclude<OdinMediumTag, 'all'> {
  return scoreMediumFromParts([
    input.visualPrompt ?? '',
    input.lensPrompt ?? '',
    ...(input.seriesGenres ?? []),
  ]);
}

export function inferSeriesMediumTag(input: {
  seriesGenres?: ReadonlyArray<string>;
  worldAssets?: ReadonlyArray<{
    asset_type?: string;
    name?: string;
    role_tag?: string;
    visual_prompt?: string;
    camera_lut_rules?: {
      lensStock?: string;
      filmGrain?: string;
      lightingPalette?: string;
      colorLut?: string;
    };
  }>;
}): Exclude<OdinMediumTag, 'all'> {
  const lensLutAssets = (input.worldAssets ?? []).filter(
    (a) => a.asset_type === 'lens_lut'
  );
  return scoreMediumFromParts(
    [
      ...(input.seriesGenres ?? []),
      ...lensLutAssets.flatMap((a) => [
        a.name ?? '',
        a.role_tag ?? '',
        a.visual_prompt ?? '',
        a.camera_lut_rules?.lensStock ?? '',
        a.camera_lut_rules?.filmGrain ?? '',
        a.camera_lut_rules?.lightingPalette ?? '',
        a.camera_lut_rules?.colorLut ?? '',
      ]),
    ],
    { allowLoose2dCel: true }
  );
}

function tokenizeForRuneMatch(raw: string): string[] {
  const cleaned = raw
    .toLowerCase()
    .replace(/over[-_ ]the[-_ ]shoulder/g, 'over_shoulder ots')
    .replace(/lip[-_ ]?sync(?:hronization)?/g, 'lipsync')
    .replace(/closed[-_ ]mouth/g, 'closed mouth')
    .replace(/[^a-z0-9_]+/g, ' ');
  const tokens: string[] = [];
  for (const part of cleaned.split(/\s+/)) {
    if (!part) continue;
    if (part.length < 2 && part !== '2') continue;
    if (RUNE_MATCH_STOPWORDS.has(part)) continue;
    // Light stemming for common morphology variance (telepathic/telepathy, moving/move, lips/lip)
    let stem = part;
    if (stem === 'telepathic' || stem === 'telepathically') stem = 'telepathy';
    else if (stem === 'lips') stem = 'lip';
    else if (stem === 'moving' || stem === 'moves' || stem === 'movement') stem = 'move';
    else if (stem === 'sealed' || stem === 'sealing') stem = 'seal';
    else if (stem === 'closing' || stem === 'closes') stem = 'closed';
    else if (stem === 'animated' || stem === 'animation') stem = 'anime';
    else if (stem === 'cels') stem = 'cel';
    tokens.push(stem);
  }
  return tokens;
}

function buildBigrams(tokens: ReadonlyArray<string>): string[] {
  const bigrams: string[] = [];
  for (let i = 0; i < tokens.length - 1; i += 1) {
    bigrams.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return bigrams;
}

export interface OdinMatchedLearnedRune {
  rune: OdinKnowledgeRune;
  score: number;
}

const RUNE_METADATA_TOKENS = new Set<string>([
  'veo', 'kling', 'seedance', 'runway', 'luma', 'higgsfield', 'sora', 'comfyui', 'flux',
  'gemini', 'elevenlabs', 'fal', 'all', '2d', '3d', '2', '5d', 'anime', 'sakuga', 'cel',
  'illustrated', 'gouache', 'cgi', 'live', 'action', 'cinema', 'archival', 'documentary',
  '2d_anime', '2_5d_illustrated', '3d_cgi', 'live_action_cinema', 'archival_documentary',
  'gemini_veo',
]);

function filterTopicTokens(tokens: ReadonlyArray<string>, extraMeta: ReadonlySet<string>): string[] {
  return tokens.filter((t) => !RUNE_METADATA_TOKENS.has(t) && !extraMeta.has(t));
}

export function findMatchingLearnedRunes(input: {
  query: string;
  targetEngine?: string | null;
  mediumTag?: OdinMediumTag | null;
  activeRunes: ReadonlyArray<OdinKnowledgeRune>;
  threshold?: number;
}): OdinMatchedLearnedRune[] {
  const threshold = typeof input.threshold === 'number' ? input.threshold : 0.55;
  const queryEngine = (input.targetEngine ?? 'all').trim().toLowerCase() || 'all';
  const queryMedium: OdinMediumTag = input.mediumTag ?? 'all';
  const rawQueryTokens = tokenizeForRuneMatch(input.query);
  if (rawQueryTokens.length === 0 || input.activeRunes.length === 0) return [];

  const queryMetaTokens = new Set<string>([
    ...tokenizeForRuneMatch(queryEngine),
    ...tokenizeForRuneMatch(queryMedium.replace(/_/g, ' ')),
  ]);
  const queryTopicTokens = filterTopicTokens(rawQueryTokens, queryMetaTokens);
  if (queryTopicTokens.length === 0) return [];

  const uniqueQueryUnigrams = Array.from(new Set(queryTopicTokens));
  const uniqueQueryBigrams = Array.from(new Set(buildBigrams(queryTopicTokens)));
  const minRequiredMatches = Math.min(2, uniqueQueryUnigrams.length);

  const matches: OdinMatchedLearnedRune[] = [];
  for (const rune of input.activeRunes) {
    if (rune.status !== 'active' || !rune.golden_eval_passed) continue;

    // Engine compatibility check (specific query engine must match Rune engine or 'all')
    if (queryEngine !== 'all' && !runeMatchesEngine(rune.target_engine, queryEngine)) {
      continue;
    }

    // Medium compatibility check (specific query medium must match Rune medium or 'all')
    if (queryMedium !== 'all' && !runeMatchesMedium(rune.medium_tags, queryMedium)) {
      continue;
    }

    // Exclude engine/medium metadata from corpusText so bonuses are never double-counted
    const runeMetaTokens = new Set<string>([
      ...queryMetaTokens,
      ...tokenizeForRuneMatch(rune.target_engine),
      ...rune.medium_tags.flatMap((m) => tokenizeForRuneMatch(m.replace(/_/g, ' '))),
    ]);

    const corpusText = [
      rune.title,
      rune.slug.replace(/-/g, ' '),
      rune.rule_payload.prependDirective ?? '',
      rune.rule_payload.appendMotionRule ?? '',
      rune.rule_payload.audioDeliveryDirective ?? '',
      rune.rule_payload.lintWarningMessage ?? '',
      ...(rune.rule_payload.lintTriggerKeywords ?? []),
      ...(rune.rule_payload.extraNegativeGuardrails ?? []),
      ...(rune.rule_payload.triggerConditions?.deliveryModes ?? []),
      ...(rune.rule_payload.triggerConditions?.shotTypes ?? []),
    ].join(' ');

    const corpusTopicTokens = filterTopicTokens(tokenizeForRuneMatch(corpusText), runeMetaTokens);
    const corpusUnigramSet = new Set(corpusTopicTokens);
    const corpusBigramSet = new Set(buildBigrams(corpusTopicTokens));

    let matchedUnigrams = 0;
    for (const tok of uniqueQueryUnigrams) {
      if (corpusUnigramSet.has(tok)) matchedUnigrams += 1;
    }
    const unigramRecall = matchedUnigrams / uniqueQueryUnigrams.length;

    // Hard topic-overlap gate: metadata match alone can NEVER short-circuit unrelated queries
    if (matchedUnigrams < minRequiredMatches || unigramRecall < 0.45) {
      continue;
    }

    let matchedBigrams = 0;
    for (const bg of uniqueQueryBigrams) {
      if (corpusBigramSet.has(bg)) matchedBigrams += 1;
    }
    const bigramRecall =
      uniqueQueryBigrams.length > 0 ? matchedBigrams / uniqueQueryBigrams.length : unigramRecall;

    const exactEngineBonus =
      queryEngine !== 'all' && rune.target_engine !== 'all' && runeMatchesEngine(rune.target_engine, queryEngine)
        ? 0.15
        : 0;
    const exactMediumBonus =
      queryMedium !== 'all' &&
      !rune.medium_tags.includes('all') &&
      rune.medium_tags.includes(queryMedium)
        ? 0.1
        : 0;

    const score = Math.min(
      1,
      Math.round(
        (unigramRecall * 0.55 + bigramRecall * 0.2 + exactEngineBonus + exactMediumBonus) * 1000
      ) / 1000
    );

    if (score >= threshold) {
      matches.push({ rune, score });
    }
  }

  return matches.sort((a, b) => b.score - a.score);
}

export function canManualOverrideQuarantinedRune(rune: {
  status: OdinRuneStatus;
  golden_eval_passed: boolean;
  quarantine_reason: string | null;
}): boolean {
  if (rune.status !== 'quarantined') return false;
  if (!rune.golden_eval_passed) return false;
  const reason = (rune.quarantine_reason ?? '').trim();
  if (!reason) return false;

  const segments = reason
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return false;

  const PROVENANCE_ONLY_RE =
    /provenance required|at least one valid public https source|missing citation|no grounded citation/i;
  const BLOCKING_FAILURE_RE =
    /gate 1|blocked_|injection|secret|contradictory vocal|cross-medium|style contamination|exceeds|unsupported runetype|must declare at least one|invalid|golden|collision|ceiling|mutated static prompt/i;

  return segments.every(
    (seg) => PROVENANCE_ONLY_RE.test(seg) && !BLOCKING_FAILURE_RE.test(seg)
  );
}

function runeMatchesSituation(
  rune: Pick<OdinKnowledgeRune, 'title' | 'slug' | 'rule_payload'>,
  ctx: {
    shotType?: ForgeShotType | string;
    dialogueDeliveryMode?: ForgeDialogueDeliveryMode;
    characterCount?: number;
    visualPrompt?: string;
  }
): boolean {
  const tc = rune.rule_payload.triggerConditions;
  const normalizedShotType = normalizeShotTypeKey(ctx.shotType);
  const promptText = ctx.visualPrompt ?? '';

  if (tc) {
    if (Array.isArray(tc.deliveryModes) && tc.deliveryModes.length > 0) {
      if (!ctx.dialogueDeliveryMode || !tc.deliveryModes.includes(ctx.dialogueDeliveryMode)) {
        return false;
      }
    }
    if (Array.isArray(tc.shotTypes) && tc.shotTypes.length > 0) {
      const normalizedAllowed = tc.shotTypes.map((st) => normalizeShotTypeKey(st));
      const directMatch = Boolean(normalizedShotType && normalizedAllowed.includes(normalizedShotType));
      const otsMentionMatch =
        normalizedAllowed.includes('over_shoulder') && OTS_RUNE_RE.test(promptText);
      if (!directMatch && !otsMentionMatch) {
        return false;
      }
    }
    if (typeof tc.minCharacters === 'number' && tc.minCharacters >= 1) {
      const charCount = typeof ctx.characterCount === 'number' ? ctx.characterCount : 0;
      if (charCount < tc.minCharacters) {
        return false;
      }
    }
  }

  // Implicit guards for legacy Runes created without explicit triggerConditions
  const descriptorBlob = [
    rune.title,
    rune.slug.replace(/-/g, ' '),
    rune.rule_payload.prependDirective ?? '',
    rune.rule_payload.appendMotionRule ?? '',
    rune.rule_payload.audioDeliveryDirective ?? '',
  ].join(' ');

  if (STRICT_TELEPATHY_RUNE_RE.test(descriptorBlob)) {
    if (ctx.dialogueDeliveryMode !== 'telepathy_closed_mouth') {
      return false;
    }
  } else if (CLOSED_MOUTH_RUNE_RE.test(descriptorBlob)) {
    if (
      ctx.dialogueDeliveryMode !== 'telepathy_closed_mouth' &&
      ctx.dialogueDeliveryMode !== 'offscreen_vo'
    ) {
      return false;
    }
  }

  if (OTS_RUNE_RE.test(descriptorBlob)) {
    const isOtsShot = normalizedShotType === 'over_shoulder' || OTS_RUNE_RE.test(promptText);
    if (!isOtsShot) {
      return false;
    }
  }

  return true;
}

const POST_PROD_OR_AUDIO_SLUG_RE =
  /(?:^|[-_])(?:editorial[-_](?:j[-_]?cut|l[-_]?cut|jl|split|forward[-_]momentum|double[-_]?hit|match)|soundstage|four[-_]lane[-_]soundstage|broadcast[-_]3stem|loudness|ebu[-_]r128|atsc[-_]a85|lufs|gemini38[-_]tts|gemini[-_]tts|38[-_]tts|flash[-_]tts|tts[-_]paralinguistic|speech[-_]metadata|lyria4?|ost[-_]autoduck|sidechain|vsr(?:[-_]|$)|real[-_]?cugan|anime4k|seedvr2?|kandinsky[-_]vsr|flashvsr)(?:[-_]|$)/i;

const POST_PROD_OR_AUDIO_DIRECTIVE_RE =
  /(?:\b(?:speech_metadata|LUFS|LKFS|dBFS|sidechain(?:compress)?|Real-CUGAN|Anime4K|SeedVR2|J-cut|L-cut)\b|\.otio\b)/i;

const VISUAL_BLOCKING_DIRECTIVE_RE =
  /\b(?:framing|lens|focal|cel[- ]shad|lineart|silhouette|camera\s+(?:orbit|pan|tilt|crane|dolly|tracking)|over[- ]the[- ]shoulder|close[- ]up|wide\s+shot|two[- ]shot|screen\s+side|eyeline|lips\s+firmly\s+sealed)\b/i;

function isGoogleVideoEngineToken(token: string): boolean {
  if (!token || token.includes('elevenlabs')) return false;
  return (
    token === 'veo' ||
    token === 'gemini' ||
    token === 'gemini_veo' ||
    /\b(?:veo|gemini)\b/.test(token)
  );
}

function isWanHailuoEngineToken(token: string): boolean {
  return /\b(?:wan|hailuo)\b/.test(token);
}

export function areEquivalentOdinVideoEngines(
  engineA: string,
  engineB: string
): boolean {
  const a = engineA.trim().toLowerCase();
  const b = engineB.trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  if (isGoogleVideoEngineToken(a) && isGoogleVideoEngineToken(b)) {
    return true;
  }
  if (isWanHailuoEngineToken(a) && isWanHailuoEngineToken(b)) {
    return true;
  }
  return false;
}

export function isPostProductionOrAudioApiOnlyRune(
  rune:
    | Pick<OdinKnowledgeRune, 'slug' | 'title' | 'rule_payload'>
    | Pick<OdinRuneProposalInput, 'slug' | 'title' | 'rulePayload'>
): boolean {
  const slug = (rune.slug ?? '').trim();
  if (slug && POST_PROD_OR_AUDIO_SLUG_RE.test(slug)) {
    return true;
  }
  const payload =
    'rule_payload' in rune ? rune.rule_payload : rune.rulePayload;
  const directiveBlob = [
    payload.prependDirective ?? '',
    payload.appendMotionRule ?? '',
    payload.audioDeliveryDirective ?? '',
    ...(payload.extraNegativeGuardrails ?? []),
  ]
    .filter(Boolean)
    .join(' ');
  if (
    directiveBlob &&
    POST_PROD_OR_AUDIO_DIRECTIVE_RE.test(directiveBlob) &&
    !VISUAL_BLOCKING_DIRECTIVE_RE.test(directiveBlob)
  ) {
    return true;
  }
  return false;
}

export function selectPostProductionGuidanceRunes(
  runes: ReadonlyArray<OdinKnowledgeRune>,
  mediumTag?: OdinMediumTag | null
): OdinKnowledgeRune[] {
  const scopePriority: Record<OdinRuneScope, number> = {
    series: 3,
    maker: 2,
    global: 1,
  };
  const resolvedMedium =
    mediumTag && mediumTag !== 'all' ? mediumTag : null;
  return runes
    .filter(
      (r) =>
        r.status === 'active' &&
        r.golden_eval_passed &&
        isPostProductionOrAudioApiOnlyRune(r) &&
        (!resolvedMedium || runeMatchesMedium(r.medium_tags, resolvedMedium))
    )
    .slice()
    .sort((a, b) => {
      const scopeDiff = scopePriority[b.scope] - scopePriority[a.scope];
      if (scopeDiff !== 0) return scopeDiff;
      return a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug);
    });
}

function normalizeLintSearchText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchLintHeuristicKeywords(
  rune: Pick<OdinKnowledgeRune, 'rule_payload'>,
  shotTextBlob: string
): {
  triggered: boolean;
  matchedTrigger: string | null;
  matchedConflict: string | null;
} {
  const triggers = (rune.rule_payload.lintTriggerKeywords ?? [])
    .map((kw) => normalizeLintSearchText(kw))
    .filter(Boolean);
  if (triggers.length === 0) {
    return { triggered: false, matchedTrigger: null, matchedConflict: null };
  }
  const normalizedBlob = normalizeLintSearchText(shotTextBlob);
  if (!normalizedBlob) {
    return { triggered: false, matchedTrigger: null, matchedConflict: null };
  }
  const matchedTrigger =
    triggers.find((kw) => normalizedBlob.includes(kw)) ?? null;
  if (!matchedTrigger) {
    return { triggered: false, matchedTrigger: null, matchedConflict: null };
  }
  const conflicts = (rune.rule_payload.lintConflictKeywords ?? [])
    .map((kw) => normalizeLintSearchText(kw))
    .filter(Boolean);
  if (conflicts.length === 0) {
    return { triggered: true, matchedTrigger, matchedConflict: null };
  }
  const matchedConflict =
    conflicts.find((kw) => normalizedBlob.includes(kw)) ?? null;
  return {
    triggered: Boolean(matchedConflict),
    matchedTrigger,
    matchedConflict,
  };
}

export interface OdinLintHeuristicAuditIssue {
  id: string;
  severity: 'high' | 'medium' | 'tip';
  shotNumber: number;
  category: 'camera_axis';
  title: string;
  fixSuggestion: string;
  runeSlug: string;
}

const HIGH_SEVERITY_LINT_WARNING_RE =
  /\b(?:ttl|expired|draft_id|draft_task_id|multi_prompt|ref[- ]?cap|exceed|mutually\s+exclusive|deprecated|first_frame|image_ref|lip[- ]?sync\s+paradox|axis\s+flip|missing\s+keyframe|blocked|invalid)\b/i;

export function evaluateActiveLintHeuristicRunes(input: {
  shots: ReadonlyArray<
    Pick<
      ForgeShotCard,
      | 'id'
      | 'shot_number'
      | 'shot_type'
      | 'camera_motion'
      | 'aspect_ratio'
      | 'target_model'
      | 'visual_prompt'
      | 'sfx_ambient_note'
      | 'dialogue_line'
      | 'character_asset_ids'
      | 'lens_asset_id'
    > & {
      dialogue_delivery_mode?: ForgeDialogueDeliveryMode;
      human_craft_note?: string | null;
    }
  >;
  worldAssets?: ReadonlyArray<ForgeWorldAsset>;
  activeRunes: ReadonlyArray<OdinKnowledgeRune>;
  mediumTag?: OdinMediumTag | null;
  targetEngine?: string | null;
  seriesGenres?: ReadonlyArray<string>;
}): OdinLintHeuristicAuditIssue[] {
  const lintRunes = input.activeRunes.filter(
    (r) =>
      r.status === 'active' &&
      r.golden_eval_passed &&
      r.rune_type === 'lint_heuristic' &&
      Boolean(r.rule_payload.lintWarningMessage?.trim())
  );
  if (lintRunes.length === 0 || input.shots.length === 0) {
    return [];
  }

  const assetById = new Map<string, ForgeWorldAsset>(
    (input.worldAssets ?? []).map((a) => [a.id, a])
  );
  const issues: OdinLintHeuristicAuditIssue[] = [];

  for (const shot of input.shots) {
    const lens = shot.lens_asset_id ? assetById.get(shot.lens_asset_id) ?? null : null;
    const shotEngine = input.targetEngine?.trim() || shot.target_model?.trim() || 'veo';
    const shotAspect = (shot.aspect_ratio || '16:9').trim();
    const shotMedium: Exclude<OdinMediumTag, 'all'> =
      input.mediumTag && input.mediumTag !== 'all'
        ? input.mediumTag
        : detectShotMediumTag({
            visualPrompt: shot.visual_prompt ?? '',
            targetModel: shotEngine,
            seriesGenres: input.seriesGenres,
            lensPrompt: lens?.visual_prompt ?? null,
          });
    const baseBlob = [
      shot.visual_prompt ?? '',
      shot.sfx_ambient_note ?? '',
      shot.human_craft_note ?? '',
      shot.dialogue_line ?? '',
      (shot.camera_motion ?? '').replace(/_/g, ' '),
    ].join(' ');
    const shotNum = Number.isFinite(shot.shot_number) ? shot.shot_number : 1;

    for (const rune of lintRunes) {
      if (!runeMatchesEngine(rune.target_engine, shotEngine)) continue;
      if (!runeMatchesMedium(rune.medium_tags, shotMedium)) continue;
      if (!runeMatchesAspectRatio(rune.aspect_ratios, shotAspect)) continue;
      if (
        !runeMatchesSituation(rune, {
          shotType: shot.shot_type,
          dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
          characterCount: shot.character_asset_ids?.length ?? 0,
          visualPrompt: shot.visual_prompt ?? '',
        })
      ) {
        continue;
      }

      const lintBlob =
        rune.slug.includes('global-look') && lens?.visual_prompt
          ? `${baseBlob} ${lens.visual_prompt}`
          : baseBlob;
      const match = matchLintHeuristicKeywords(rune, lintBlob);
      if (!match.triggered || !rune.rule_payload.lintWarningMessage) continue;

      const hasConflictKeywords = (rune.rule_payload.lintConflictKeywords?.length ?? 0) > 0;
      const isBlockingHigh =
        hasConflictKeywords &&
        HIGH_SEVERITY_LINT_WARNING_RE.test(rune.rule_payload.lintWarningMessage);
      const hasStrictTrigger =
        hasConflictKeywords ||
        Boolean(rune.rule_payload.triggerConditions) ||
        rune.target_engine !== 'all';

      issues.push({
        id: `rune-lint-${rune.id || rune.slug}-${shot.id || shotNum}`,
        severity: isBlockingHigh ? 'high' : hasStrictTrigger ? 'medium' : 'tip',
        shotNumber: shotNum,
        category: 'camera_axis',
        title: `Sh. ${String(shotNum).padStart(2, '0')} · ${rune.title}`,
        fixSuggestion: rune.rule_payload.lintWarningMessage,
        runeSlug: rune.slug,
      });
    }
  }

  return issues;
}

function runeMatchesEngine(runeEngine: string, shotEngine: string): boolean {
  const r = runeEngine.trim().toLowerCase();
  if (!r || r === 'all') return true;
  const s = shotEngine.trim().toLowerCase();
  if (!s) return false;
  if (areEquivalentOdinVideoEngines(r, s)) return true;
  if (s.includes(r) || r.includes(s)) return true;
  return false;
}

function runeMatchesMedium(
  runeMediums: ReadonlyArray<OdinMediumTag>,
  shotMedium: Exclude<OdinMediumTag, 'all'>
): boolean {
  if (!Array.isArray(runeMediums) || runeMediums.length === 0) return false;
  return runeMediums.includes('all') || runeMediums.includes(shotMedium);
}

function runeMatchesAspectRatio(
  runeRatios: ReadonlyArray<string>,
  shotRatio: string
): boolean {
  if (!Array.isArray(runeRatios) || runeRatios.length === 0) return true;
  const cleaned = runeRatios.map((r) => r.trim().toLowerCase()).filter(Boolean);
  if (cleaned.length === 0 || cleaned.includes('all')) return true;
  const target = shotRatio.trim().toLowerCase();
  return Boolean(target) && cleaned.includes(target);
}

export function scoreRuneSpecificityForShot(
  rune: OdinKnowledgeRune,
  ctx: {
    targetEngine: string;
    mediumTag: Exclude<OdinMediumTag, 'all'>;
    aspectRatio: string;
    shotType?: string;
    cameraMotion?: string;
    motionBlueprintSlug?: string | null;
    dialogueDeliveryMode?: ForgeDialogueDeliveryMode;
    characterCount: number;
    visualPrompt: string;
  }
): number {
  let score = 0;
  let hasSpecificMatch = false;

  // Scope priority: series (+45) > maker (+28) > global (+10)
  if (rune.scope === 'series') score += 45;
  else if (rune.scope === 'maker') score += 28;
  else score += 10;

  // Non-empty satisfied triggerConditions (+35 base + multi-dimension bonus + non-default vocal delivery boost)
  const tc = rune.rule_payload.triggerConditions;
  if (tc) {
    let matchedDims = 0;
    if (Array.isArray(tc.deliveryModes) && tc.deliveryModes.length > 0) {
      matchedDims += 1;
      if (
        ctx.dialogueDeliveryMode &&
        ctx.dialogueDeliveryMode !== 'lip_sync' &&
        tc.deliveryModes.includes(ctx.dialogueDeliveryMode)
      ) {
        score += 22;
      }
    }
    if (Array.isArray(tc.shotTypes) && tc.shotTypes.length > 0) {
      matchedDims += 1;
    }
    if (typeof tc.minCharacters === 'number' && tc.minCharacters >= 1) {
      matchedDims += 1;
    }
    if (matchedDims > 0) {
      score += 35 + Math.max(0, matchedDims - 1) * 6;
      hasSpecificMatch = true;
    }
  }

  const descriptor = `${rune.slug} ${rune.title}`.toLowerCase();
  const normalizedShotAspect = ctx.aspectRatio.trim().toLowerCase();

  // Concrete non-'all' aspectRatios match (+22 exact single-ratio, +12 multi-ratio list)
  const concreteRatios = (rune.aspect_ratios ?? [])
    .map((r) => r.trim().toLowerCase())
    .filter((r) => r.length > 0 && r !== 'all');
  if (
    concreteRatios.length > 0 &&
    concreteRatios.includes(normalizedShotAspect)
  ) {
    score += concreteRatios.length === 1 ? 22 : 12;
    hasSpecificMatch = true;
  } else if (concreteRatios.length === 0) {
    // Infer virtual aspect affinity from slug/title on legacy Runes without explicit aspectRatios.
    const virtualRatios: string[] = [];
    if (/(?:^|[^0-9])9[:x×_-]16(?:$|[^0-9])|\bvertical\b/.test(descriptor)) {
      virtualRatios.push('9:16');
    }
    if (/(?:^|[^0-9])16[:x×_-]9(?:$|[^0-9])|\bwidescreen\b/.test(descriptor)) {
      virtualRatios.push('16:9');
    }
    if (/2\.35(?::1)?|\banamorphic\b/.test(descriptor)) {
      virtualRatios.push('2.35:1');
    }
    if (/(?:^|[^0-9])4[:x×_-]3(?:$|[^0-9])|\bova\b|\bacademy\b/.test(descriptor)) {
      virtualRatios.push('4:3');
    }
    if (virtualRatios.length > 0 && normalizedShotAspect) {
      if (virtualRatios.includes(normalizedShotAspect)) {
        score += 10;
        hasSpecificMatch = true;
      } else {
        score -= 16;
      }
    }
  }

  // Infer virtual shotType and vocal delivery affinity on legacy Runes omitting triggerConditions.
  if (!tc?.shotTypes?.length) {
    const normShotType = normalizeShotTypeKey(ctx.shotType);
    if (OTS_RUNE_RE.test(descriptor) && normShotType === 'over_shoulder') {
      score += 10;
      hasSpecificMatch = true;
    } else if (/\btwo[-_ ]?shot\b/.test(descriptor) && normShotType === 'two_shot') {
      score += 10;
      hasSpecificMatch = true;
    } else if (
      /\b(?:ecu|macro|extreme[-_ ]?close[-_ ]?up)\b/.test(descriptor) &&
      (normShotType === 'extreme_close_up' || normShotType === 'insert')
    ) {
      score += 10;
      hasSpecificMatch = true;
    }
  }
  if (
    !tc?.deliveryModes?.length &&
    /\b(?:telepath\w*|sealed[-_ ]lips?|closed[-_ ]mouth)\b/.test(descriptor) &&
    ctx.dialogueDeliveryMode === 'telepathy_closed_mouth'
  ) {
    score += 10;
    hasSpecificMatch = true;
  }

  // 2-person (OTS / two-shot) vs 3-person (triangle / trio / dinner triangle) participant affinity
  const isTrioRune =
    /\b(?:triangle|trio|dinner[-_ ]?triangle|three[-_ ]?(?:person|way|character))\b/i.test(
      descriptor
    );
  const isTwoPersonRune =
    /\b(?:two[-_ ]?(?:shot|person|character)|\bots\b|over[-_ ]?(?:the[-_ ]?)?shoulder)\b/i.test(
      descriptor
    );
  if (isTrioRune) {
    if (ctx.characterCount >= 3) {
      score += 10;
      hasSpecificMatch = true;
    } else if (ctx.characterCount === 2) {
      score -= 8;
    }
  } else if (isTwoPersonRune && ctx.characterCount === 2) {
    score += 10;
    hasSpecificMatch = true;
  }

  // Specific non-'all' targetEngine match (+18)
  const runeEngine = (rune.target_engine ?? '').trim().toLowerCase();
  if (
    runeEngine &&
    runeEngine !== 'all' &&
    runeMatchesEngine(runeEngine, ctx.targetEngine)
  ) {
    score += 18;
    hasSpecificMatch = true;
  }

  // Narrow mediumTags specificity (length === 1: +12, length === 2: +6)
  const concreteMediums = (rune.medium_tags ?? []).filter((m) => m !== 'all');
  if (concreteMediums.length === 1) score += 12;
  else if (concreteMediums.length === 2) score += 6;

  // Lexical token overlap with visualPrompt, cameraMotion, and motionBlueprintSlug (+0..36)
  let overlapCount = 0;
  const shotTokens = new Set(
    tokenizeForRuneMatch(
      [
        ctx.visualPrompt,
        (ctx.cameraMotion ?? '').replace(/_/g, ' '),
        (ctx.motionBlueprintSlug ?? '').replace(/[-_]/g, ' '),
      ].join(' ')
    ).filter((t) => t.length >= 3 && !SHOT_OVERLAP_IGNORED_TOKENS.has(t))
  );
  if (shotTokens.size > 0) {
    const runeTokens = new Set(
      tokenizeForRuneMatch(
        [
          rune.title,
          rune.slug.replace(/[-_]/g, ' '),
          rune.rule_payload.prependDirective ?? '',
          rune.rule_payload.appendMotionRule ?? '',
        ].join(' ')
      ).filter((t) => t.length >= 3 && !SHOT_OVERLAP_IGNORED_TOKENS.has(t))
    );
    for (const tok of shotTokens) {
      if (runeTokens.has(tok)) overlapCount += 1;
    }
    score += Math.min(36, overlapCount * 4);
  }

  // Penalize generic fallback Runes with zero lexical overlap and no specific affinity match.
  if (overlapCount === 0 && !hasSpecificMatch) {
    score -= 12;
  }

  // Empirical crown win-rate tiebreaker (+0..4)
  if (rune.applied_count > 0 && Number.isFinite(rune.crowned_count)) {
    score += Math.min(4, Math.max(0, (rune.crowned_count / rune.applied_count) * 4));
  }

  return Math.round(score * 1000) / 1000;
}

function escapeRegExpLiteral(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSuppressTokenRegex(tok: string): RegExp {
  const unwrapped = tok.replace(/^<\s*|\s*>$/g, '');
  const isBracketWrapped = /^<[^<>]+>$/.test(tok);
  const isPlaceholderToken = /^[A-Z][A-Z0-9_]{2,}$/.test(unwrapped);

  if (isPlaceholderToken || isBracketWrapped) {
    const escaped = escapeRegExpLiteral(unwrapped).replace(/\s+/g, '\\s+');
    const lead = /^[A-Za-z0-9_]/.test(unwrapped) ? '\\b' : '';
    const trail = /[A-Za-z0-9_]$/.test(unwrapped) ? '\\b' : '';
    return new RegExp(`(?:<\\s*${escaped}\\s*>|${lead}${escaped}${trail})`, 'gi');
  }

  if (/^f\/\d+(?:\.\d+)?$/i.test(tok)) {
    const escaped = escapeRegExpLiteral(tok).replace('/', '\\s*\\/\\s*');
    return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])(?!\\.\\d)`, 'gi');
  }

  const escaped = escapeRegExpLiteral(tok).replace(/\s+/g, '\\s+');
  const lead = /^[A-Za-z0-9_]/.test(tok) ? '\\b' : '';
  const trail = /[A-Za-z0-9_]$/.test(tok) ? '\\b' : '';
  return new RegExp(`${lead}${escaped}${trail}`, 'gi');
}

const TRAILING_DANGLING_CONNECTOR_RE =
  /(?:[ \t]+\b(?:and|or|with|to|into|from|while|at|of|a|an|the|for|in|on|by)\b)+(?=[.,;!?]|$)/gi;

const COLLAPSE_CONNECTOR_STUB_RE =
  /\b(?:with|into|from|of|at|for|to|while|a|an|the)[ \t]+(and|or|while|to)(?![ \t]+fro\b)\b/gi;

const LEADING_DANGLING_STUB_RE =
  /^[ \t]*(?:and|or|with|to|into|from|while|at|of)[ \t]+(?=[.,;!?]|$)/i;

const TRAILING_CLAUSE_STOP_RE =
  /(?:\s+\b(?:and|or|but|with|to|into|for|of|than|rather|excluding|exclude|keep|without|while|under|over|between|against|across|through|using|via|no|not|never)\b)+\s*$/i;

function cleanupModifiedScrubbedLine(rawLine: string): string {
  let line = rawLine;
  for (let pass = 0; pass < 2; pass += 1) {
    line = line
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\(\s*\)/g, '')
      .replace(/\[\s*\]/g, '')
      .replace(/\(\s*[,;:]+\s*/g, '(')
      .replace(/\s*[,;:]+\s*\)/g, ')')
      .replace(/(?<=\s)\/(?=\s|[.,;!?]|$)/g, '')
      .replace(/[ \t]+([,.;:!?])/g, '$1')
      .replace(/(?:,[ \t]*){2,}/g, ', ')
      .replace(/(?:;[ \t]*){2,}/g, '; ')
      .replace(/([,;])[ \t]*([.!?])/g, '$2')
      .replace(/\.[ \t]*[,;]+/g, '.')
      .replace(COLLAPSE_CONNECTOR_STUB_RE, '$1')
      .replace(TRAILING_DANGLING_CONNECTOR_RE, '')
      .replace(LEADING_DANGLING_STUB_RE, '')
      .replace(/\b(Action|Setting cue|Look|Style|Texture|Optics|Grade\/LUT|Motion Action|Lighting|Cinematography):[ \t]*[,.;]+(?=[ \t]*$|[ \t]+[A-Z])/gi, '')
      .replace(/[ \t]+([,.;:!?])/g, '$1')
      .replace(/\.[ \t]*\./g, '.')
      .replace(/^[ \t]*[,;][ \t]*/g, '')
      .replace(/[ \t]*[,;][ \t]*$/g, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }
  return line;
}

export function scrubSuppressedPositiveTokensRespectingQuotes(
  rawText: string,
  suppressTokens: ReadonlyArray<string>
): { cleanedText: string; suppressedTokens: string[] } {
  if (!rawText || !Array.isArray(suppressTokens) || suppressTokens.length === 0) {
    return { cleanedText: rawText, suppressedTokens: [] };
  }

  const uniqueTokens: string[] = [];
  const seenTokens = new Set<string>();
  for (const raw of suppressTokens) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seenTokens.has(key)) {
      seenTokens.add(key);
      uniqueTokens.push(trimmed);
    }
  }
  if (uniqueTokens.length === 0) {
    return { cleanedText: rawText, suppressedTokens: [] };
  }
  uniqueTokens.sort((a, b) => b.length - a.length);

  let quotePrefix = '__FF_Q_';
  while (rawText.includes(quotePrefix)) {
    quotePrefix += '_';
  }
  const maskedQuotes: string[] = [];
  const working = rawText.replace(/"[^"]*"|“[^”]*”/g, (match) => {
    const token = `${quotePrefix}${maskedQuotes.length}__`;
    maskedQuotes.push(match);
    return token;
  });

  const tokenSpecs = uniqueTokens.map((tok) => ({
    tok,
    re: buildSuppressTokenRegex(tok),
  }));

  const matchedTokenSet = new Set<string>();
  const matchedTokens: string[] = [];
  const lines = working.split('\n');
  let anyLineModified = false;

  const cleanedLines = lines.map((origLine) => {
    let line = origLine;
    let lineModified = false;
    for (const spec of tokenSpecs) {
      spec.re.lastIndex = 0;
      if (spec.re.test(line)) {
        spec.re.lastIndex = 0;
        line = line.replace(spec.re, ' ');
        lineModified = true;
        if (!matchedTokenSet.has(spec.tok)) {
          matchedTokenSet.add(spec.tok);
          matchedTokens.push(spec.tok);
        }
      }
    }
    if (!lineModified) return origLine;
    anyLineModified = true;
    return cleanupModifiedScrubbedLine(line);
  });

  if (!anyLineModified) {
    return { cleanedText: rawText, suppressedTokens: [] };
  }

  const cleanedUnquoted = cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const restored = cleanedUnquoted.replace(
    new RegExp(`${escapeRegExpLiteral(quotePrefix)}(\\d+)__`, 'g'),
    (_full, idxRaw: string) => maskedQuotes[Number(idxRaw)] ?? ''
  );

  return {
    cleanedText: restored,
    suppressedTokens: matchedTokens,
  };
}

function trimClauseWordSafe(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  let candidate: string;
  if (words.length <= maxWords) {
    candidate = words.join(' ').replace(/[,;:\s]+$/, '').trim();
  } else {
    const slice = words.slice(0, maxWords);
    candidate = slice.join(' ');
    const minBreakIdx = Math.floor(candidate.length * 0.55);
    const bestBreak = Math.max(
      candidate.lastIndexOf('.'),
      candidate.lastIndexOf(';'),
      candidate.lastIndexOf(',')
    );
    if (bestBreak >= minBreakIdx) {
      candidate = candidate.slice(0, bestBreak);
    }
    candidate = candidate.replace(/[,;:\s]+$/, '').trim();
  }
  for (let i = 0; i < 4; i += 1) {
    const stripped = candidate
      .replace(TRAILING_CLAUSE_STOP_RE, '')
      .replace(/[,;:\s]+$/, '')
      .trim();
    if (stripped === candidate) break;
    candidate = stripped;
  }
  return candidate || words.slice(0, maxWords).join(' ').replace(/[,;:\s]+$/, '').trim();
}

function formatRuneTailClause(rune: {
  title: string;
  rule_payload: OdinRunePayloadV1;
  isCompactI2v?: boolean;
}): string {
  const payload = rune.rule_payload;
  const snippets = [
    payload.prependDirective?.trim(),
    payload.appendMotionRule?.trim(),
    payload.audioDeliveryDirective?.trim(),
  ].filter((s): s is string => Boolean(s && s.length > 0));
  if (snippets.length === 0) return '';
  const body = rune.isCompactI2v
    ? trimClauseWordSafe(snippets.join('; '), 20)
    : trimClauseWordSafe(snippets.join('; '), 38);
  if (!body) return '';
  return `[Odin Rune — ${rune.title}: ${body}]`;
}

function filterAndRankEligibleOdinRunesForShot(input: {
  targetEngine: string;
  mediumTag: Exclude<OdinMediumTag, 'all'>;
  aspectRatio: AspectRatio | string;
  shotType?: ForgeShotType | string;
  cameraMotion?: ForgeCameraMotion | string;
  motionBlueprintSlug?: string | null;
  sfxAmbientNote?: string | null;
  dialogueDeliveryMode?: ForgeDialogueDeliveryMode;
  characterCount: number;
  visualPrompt: string;
  activeRunes: ReadonlyArray<OdinKnowledgeRune>;
}): OdinKnowledgeRune[] {
  const lintBlob = [
    input.visualPrompt,
    input.sfxAmbientNote ?? '',
    (input.cameraMotion ?? '').replace(/_/g, ' '),
  ].join(' ');

  const scoreCtx = {
    targetEngine: input.targetEngine,
    mediumTag: input.mediumTag,
    aspectRatio: input.aspectRatio,
    shotType: input.shotType,
    cameraMotion: input.cameraMotion,
    motionBlueprintSlug: input.motionBlueprintSlug,
    dialogueDeliveryMode: input.dialogueDeliveryMode,
    characterCount: input.characterCount,
    visualPrompt: input.visualPrompt,
  };

  return input.activeRunes
    .filter((r) => {
      if (r.status !== 'active' || !r.golden_eval_passed) return false;
      if (isPostProductionOrAudioApiOnlyRune(r)) return false;
      if (!runeMatchesEngine(r.target_engine, input.targetEngine)) return false;
      if (!runeMatchesMedium(r.medium_tags, input.mediumTag)) return false;
      if (!runeMatchesAspectRatio(r.aspect_ratios, input.aspectRatio)) return false;
      if (
        !runeMatchesSituation(r, {
          shotType: input.shotType,
          dialogueDeliveryMode: input.dialogueDeliveryMode,
          characterCount: input.characterCount,
          visualPrompt: input.visualPrompt,
        })
      ) {
        return false;
      }
      if (r.rune_type === 'lint_heuristic') {
        const lintMatch = matchLintHeuristicKeywords(r, lintBlob);
        if (!lintMatch.triggered) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const diff =
        scoreRuneSpecificityForShot(b, scoreCtx) -
        scoreRuneSpecificityForShot(a, scoreCtx);
      if (diff !== 0) return diff;
      return a.slug.localeCompare(b.slug);
    });
}

function selectEligibleOdinRunesForShot(input: {
  targetEngine: string;
  mediumTag: Exclude<OdinMediumTag, 'all'>;
  aspectRatio: AspectRatio | string;
  shotType?: ForgeShotType | string;
  cameraMotion?: ForgeCameraMotion | string;
  motionBlueprintSlug?: string | null;
  sfxAmbientNote?: string | null;
  dialogueDeliveryMode?: ForgeDialogueDeliveryMode;
  characterCount: number;
  visualPrompt: string;
  activeRunes: ReadonlyArray<OdinKnowledgeRune>;
}): OdinKnowledgeRune[] {
  return filterAndRankEligibleOdinRunesForShot(input).slice(
    0,
    ODIN_MAX_ACTIVE_RUNES_PER_SHOT
  );
}

export function collectMatchingRuneSuppressTokens(input: {
  targetEngine: string;
  mediumTag: Exclude<OdinMediumTag, 'all'>;
  aspectRatio: AspectRatio | string;
  shotType?: ForgeShotType | string;
  cameraMotion?: ForgeCameraMotion | string;
  motionBlueprintSlug?: string | null;
  sfxAmbientNote?: string | null;
  dialogueDeliveryMode?: ForgeDialogueDeliveryMode;
  characterCount: number;
  visualPrompt: string;
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
}): string[] {
  const runes = input.activeRunes ?? [];
  if (runes.length === 0) return [];
  const eligible = filterAndRankEligibleOdinRunesForShot({
    ...input,
    activeRunes: runes,
  });
  if (eligible.length === 0) return [];

  const seen = new Set<string>();
  const out: string[] = [];
  for (const rune of eligible) {
    if (!Array.isArray(rune.rule_payload.suppressPositiveTokens)) continue;
    for (const rawTok of rune.rule_payload.suppressPositiveTokens) {
      const trimmed = rawTok.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(trimmed);
      }
    }
  }
  return out;
}

export function applyActiveOdinRunesToShot(input: {
  positivePrompt: string;
  negativePrompt: string;
  targetEngine: string;
  mediumTag: Exclude<OdinMediumTag, 'all'>;
  aspectRatio: AspectRatio | string;
  isCompactI2v?: boolean;
  characters?: ForgeWorldAsset[];
  characterStateMap?: Record<string, string>;
  fallbackWardrobeLabel?: string | null;
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
  shotType?: ForgeShotType | string;
  cameraMotion?: ForgeCameraMotion | string;
  motionBlueprintSlug?: string | null;
  sfxAmbientNote?: string | null;
  dialogueDeliveryMode?: ForgeDialogueDeliveryMode;
  characterCount?: number;
  visualPrompt?: string;
}): {
  positivePrompt: string;
  negativePrompt: string;
  appliedRunes: OdinAppliedRuneBadge[];
  suppressedTokens: string[];
} {
  const basePositive = input.positivePrompt;
  const baseNegative = input.negativePrompt;
  const runes = input.activeRunes ?? [];
  if (runes.length === 0) {
    return {
      positivePrompt: basePositive,
      negativePrompt: baseNegative,
      appliedRunes: [],
      suppressedTokens: [],
    };
  }

  const resolvedCharCount =
    typeof input.characterCount === 'number'
      ? input.characterCount
      : (input.characters?.length ?? 0);
  const resolvedVisualPrompt = input.visualPrompt ?? basePositive;
  const eligible = selectEligibleOdinRunesForShot({
    targetEngine: input.targetEngine,
    mediumTag: input.mediumTag,
    aspectRatio: input.aspectRatio,
    shotType: input.shotType,
    cameraMotion: input.cameraMotion,
    motionBlueprintSlug: input.motionBlueprintSlug,
    sfxAmbientNote: input.sfxAmbientNote,
    dialogueDeliveryMode: input.dialogueDeliveryMode,
    characterCount: resolvedCharCount,
    visualPrompt: resolvedVisualPrompt,
    activeRunes: runes,
  });

  if (eligible.length === 0) {
    return {
      positivePrompt: basePositive,
      negativePrompt: baseNegative,
      appliedRunes: [],
      suppressedTokens: [],
    };
  }

  const tailClauses: string[] = [];
  const extraNegatives: string[] = [];
  const suppressCandidates = collectMatchingRuneSuppressTokens({
    targetEngine: input.targetEngine,
    mediumTag: input.mediumTag,
    aspectRatio: input.aspectRatio,
    shotType: input.shotType,
    cameraMotion: input.cameraMotion,
    motionBlueprintSlug: input.motionBlueprintSlug,
    sfxAmbientNote: input.sfxAmbientNote,
    dialogueDeliveryMode: input.dialogueDeliveryMode,
    characterCount: resolvedCharCount,
    visualPrompt: resolvedVisualPrompt,
    activeRunes: runes,
  });
  const suppressCandidateSet = new Set<string>(
    suppressCandidates.map((t) => t.toLowerCase())
  );
  const appliedRunes: OdinAppliedRuneBadge[] = [];

  for (const rune of eligible) {
    if (Array.isArray(rune.rule_payload.suppressPositiveTokens)) {
      for (const tok of rune.rule_payload.suppressPositiveTokens) {
        const clean = tok.trim();
        if (clean && !suppressCandidateSet.has(clean.toLowerCase())) {
          suppressCandidateSet.add(clean.toLowerCase());
          suppressCandidates.push(clean);
        }
      }
    }
    const clause = formatRuneTailClause({
      title: rune.title,
      rule_payload: rune.rule_payload,
      isCompactI2v: input.isCompactI2v,
    });
    if (clause && !basePositive.includes(`[Odin Rune — ${rune.title}:`)) {
      tailClauses.push(clause);
    }
    if (Array.isArray(rune.rule_payload.extraNegativeGuardrails)) {
      for (const neg of rune.rule_payload.extraNegativeGuardrails) {
        if (neg.trim()) extraNegatives.push(neg.trim());
      }
    }
    appliedRunes.push({
      id: rune.id,
      title: rune.title,
      scope: rune.scope,
      runeType: rune.rune_type,
      targetEngine: rune.target_engine,
    });
  }

  const scrubResult =
    suppressCandidates.length > 0
      ? scrubSuppressedPositiveTokensRespectingQuotes(basePositive, suppressCandidates)
      : { cleanedText: basePositive, suppressedTokens: [] as string[] };

  // Append directives at tail after quote-safe positive token suppression.
  const positivePrompt =
    tailClauses.length > 0
      ? `${scrubResult.cleanedText.trimEnd()} ${tailClauses.join(' ')}`.trim()
      : scrubResult.cleanedText;

  let negativePrompt = baseNegative;
  if (extraNegatives.length > 0) {
    const merged = sanitizeMergedNegativePrompt({
      baseNegatives: [baseNegative, ...extraNegatives],
      taggedCharacters: input.characters ?? [],
      characterStateMap: input.characterStateMap,
      fallbackWardrobeLabel: input.fallbackWardrobeLabel,
    });
    negativePrompt = merged.sanitizedNegativePrompt;
  }

  return {
    positivePrompt,
    negativePrompt,
    appliedRunes,
    suppressedTokens: scrubResult.suppressedTokens,
  };
}

function detectsRawCharacterCollision(
  extraNegatives: ReadonlyArray<string>,
  characters: ReadonlyArray<ForgeWorldAsset>
): string | null {
  if (extraNegatives.length === 0 || characters.length < 2) return null;
  const positiveTokensBlob = characters
    .map((c) => `${c.name} ${c.visual_prompt}`)
    .join(' ')
    .toLowerCase();

  for (const neg of extraNegatives) {
    const cleaned = neg.trim().toLowerCase();
    if (cleaned.length < 4) continue;
    if (positiveTokensBlob.includes(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

export function runOdinGoldenEvalGate(
  candidate: OdinRuneProposalInput
): OdinGoldenEvalReport {
  const failureReasons: string[] = [];
  let passedCount = 0;
  let sampleBeforePrompt = ODIN_GOLDEN_FIXTURES[0].positivePrompt;
  let sampleAfterPrompt = sampleBeforePrompt;
  let capturedSample = false;

  const syntheticRune: OdinKnowledgeRune = {
    id: 'candidate-eval',
    scope: 'series',
    status: 'active',
    owner_user_id: null,
    series_id: 'golden-series',
    rune_type: candidate.runeType,
    slug: slugifyOdinRune(candidate.slug ?? candidate.title),
    title: candidate.title,
    target_engine: candidate.targetEngine ?? 'all',
    medium_tags: candidate.mediumTags,
    aspect_ratios: candidate.aspectRatios ?? [],
    rule_payload: candidate.rulePayload,
    source_citations: candidate.citations ?? [],
    evidence_take_id: candidate.evidenceTakeId ?? null,
    golden_eval_passed: true,
    golden_eval_report: {
      passed: true,
      passedCount: 10,
      totalCount: 10,
      sampleBeforePrompt: '',
      sampleAfterPrompt: '',
      failureReasons: [],
    },
    quarantine_reason: null,
    applied_count: 0,
    crowned_count: 0,
    version: 1,
    sha256_hash: '',
    promoted_from_series_id: null,
    created_at: '',
    updated_at: '',
  };

  for (const fixture of ODIN_GOLDEN_FIXTURES) {
    const fixtureReasons: string[] = [];
    const matchesMedium = runeMatchesMedium(candidate.mediumTags, fixture.mediumTag);

    const applied = applyActiveOdinRunesToShot({
      positivePrompt: fixture.positivePrompt,
      negativePrompt: fixture.negativePrompt,
      targetEngine: fixture.targetEngine,
      mediumTag: fixture.mediumTag,
      aspectRatio: fixture.aspectRatio,
      isCompactI2v: fixture.isCompactI2v,
      characters: fixture.characters,
      shotType: fixture.shotType,
      dialogueDeliveryMode: fixture.dialogueDeliveryMode,
      characterCount: fixture.characters.length,
      visualPrompt: fixture.positivePrompt,
      activeRunes: [syntheticRune],
    });

    // Rule A: Zero cross-medium pollution
    if (!matchesMedium && applied.positivePrompt !== fixture.positivePrompt) {
      fixtureReasons.push(`${fixture.id}: cross-medium pollution leaked into ${fixture.mediumTag}.`);
    }

    // Rule B: Never introduce cross-character negative collisions on matching multi-char fixtures
    if (matchesMedium) {
      const collision = detectsRawCharacterCollision(
        candidate.rulePayload.extraNegativeGuardrails ?? [],
        fixture.characters
      );
      if (collision) {
        fixtureReasons.push(
          `${fixture.id}: negative guardrail "${collision}" collides with a tagged character descriptor.`
        );
      }
    }

    // Rule C: Strict word budget ceilings
    const maxWords = fixture.isCompactI2v ? ODIN_I2V_WORD_CEILING : ODIN_T2V_WORD_CEILING;
    const afterWordCount = countWords(applied.positivePrompt);
    if (afterWordCount > maxWords) {
      fixtureReasons.push(
        `${fixture.id}: word count ${afterWordCount} exceeds ${fixture.isCompactI2v ? 'I2V' : 'T2V'} ceiling (${maxWords}).`
      );
    }

    // Rule D: Static prompt prefix invariance (allowing quote-safe suppressPositiveTokens scrubbing on matching mediums)
    const expectedScrubbedBase =
      matchesMedium && applied.appliedRunes.length > 0
        ? scrubSuppressedPositiveTokensRespectingQuotes(
            fixture.positivePrompt,
            candidate.rulePayload.suppressPositiveTokens ?? []
          ).cleanedText
        : fixture.positivePrompt;
    if (!applied.positivePrompt.startsWith(expectedScrubbedBase.trimEnd())) {
      fixtureReasons.push(`${fixture.id}: Rune mutated static prompt prefix instead of appending at tail.`);
    }

    if (!capturedSample && matchesMedium && applied.appliedRunes.length > 0) {
      sampleBeforePrompt = fixture.positivePrompt;
      sampleAfterPrompt = applied.positivePrompt;
      capturedSample = true;
    }

    if (fixtureReasons.length === 0) {
      passedCount += 1;
    } else {
      failureReasons.push(...fixtureReasons);
    }
  }

  return {
    passed: passedCount === ODIN_GOLDEN_FIXTURES.length && failureReasons.length === 0,
    passedCount,
    totalCount: ODIN_GOLDEN_FIXTURES.length,
    sampleBeforePrompt,
    sampleAfterPrompt,
    failureReasons,
  };
}

// ============================================================================
// GATE 4: Auto-Active Series Sandbox -> Explicit Maker Approval & Auto-Demotion
// ============================================================================

export function resolveOdinRuneLifecyclePlacement(input: {
  allGatesPassed: boolean;
  seriesId?: string | null;
  failureSummary?: string | null;
}): OdinRuneLifecyclePlacement {
  const hasSeries = Boolean(input.seriesId && input.seriesId.trim().length > 0);
  if (input.allGatesPassed && hasSeries) {
    return {
      scope: 'series',
      status: 'active',
      auditEvent: 'auto_activate_series',
      quarantineReason: null,
    };
  }
  return {
    scope: 'series',
    status: 'quarantined',
    auditEvent: 'quarantine_failed_gate',
    quarantineReason:
      input.failureSummary?.trim() ||
      (hasSeries
        ? 'Candidate Rune failed one or more 5-Gate safety or golden evaluation checks.'
        : 'Research ran without an active series sandbox; Rune staged in quarantine until assigned.'),
  };
}

export function shouldAutoDemoteRune(input: {
  appliedCount: number;
  crownedCount: number;
}): boolean {
  return (
    Number.isFinite(input.appliedCount) &&
    Number.isFinite(input.crownedCount) &&
    input.appliedCount >= ODIN_AUTO_DEMOTE_MIN_APPLIED &&
    input.crownedCount === 0
  );
}

// ============================================================================
// GATE 5: Canonical Deterministic SHA-256 Digest & Promotion Diff
// ============================================================================

function canonicalizeForHash(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeForHash(item));
  }
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const sortedKeys = Object.keys(rec).sort();
    const out: Record<string, unknown> = {};
    for (const k of sortedKeys) {
      if (rec[k] !== undefined) {
        out[k] = canonicalizeForHash(rec[k]);
      }
    }
    return out;
  }
  return value;
}

export function computeOdinRuneSha256(input: unknown): string {
  const canonicalJson = JSON.stringify(canonicalizeForHash(input));
  return sha256Hex(canonicalJson);
}

export function buildMakerPromotionDiff(rune: {
  title: string;
  target_engine: string;
  medium_tags: OdinMediumTag[];
  aspect_ratios: string[];
  rule_payload: OdinRunePayloadV1;
  golden_eval_report?: OdinGoldenEvalReport;
}): OdinMakerPromotionDiff {
  const matchingFixture =
    ODIN_GOLDEN_FIXTURES.find((f) => runeMatchesMedium(rune.medium_tags, f.mediumTag)) ??
    ODIN_GOLDEN_FIXTURES[0];

  const beforePrompt =
    rune.golden_eval_report?.sampleBeforePrompt?.trim() || matchingFixture.positivePrompt;

  const tailClause = formatRuneTailClause({
    title: rune.title,
    rule_payload: rune.rule_payload,
    isCompactI2v: matchingFixture.isCompactI2v,
  });

  const afterPrompt =
    rune.golden_eval_report?.sampleAfterPrompt?.trim() &&
    rune.golden_eval_report.sampleAfterPrompt !== beforePrompt
      ? rune.golden_eval_report.sampleAfterPrompt.trim()
      : tailClause
        ? `${beforePrompt.trimEnd()} ${tailClause}`
        : beforePrompt;

  const extras: string[] = [];
  if (tailClause) extras.push(`Appends tail directive for ${rune.medium_tags.join(', ')} (${rune.target_engine}).`);
  if ((rune.rule_payload.extraNegativeGuardrails ?? []).length > 0) {
    extras.push(
      `Adds sanitized negatives: ${(rune.rule_payload.extraNegativeGuardrails ?? []).join(', ')}.`
    );
  }
  if ((rune.rule_payload.suppressPositiveTokens ?? []).length > 0) {
    extras.push(
      `Flags positive tokens: ${(rune.rule_payload.suppressPositiveTokens ?? []).join(', ')}.`
    );
  }

  const diffSummary = extras.join(' ') || `Applies declarative rule "${rune.title}" across matching shots.`;
  const diffSha256 = computeOdinRuneSha256({
    title: rune.title,
    target_engine: rune.target_engine,
    medium_tags: rune.medium_tags,
    aspect_ratios: rune.aspect_ratios,
    rule_payload: rune.rule_payload,
    beforePrompt,
    afterPrompt,
  });

  return {
    beforePrompt,
    afterPrompt,
    diffSummary,
    diffSha256,
  };
}

export function evaluateCandidateOdinRune(input: {
  proposal: OdinRuneProposalInput;
  seriesId?: string | null;
  untrustedContextFlags?: string[];
}): OdinGateEvaluationResult {
  const gate1Flags = [...(input.untrustedContextFlags ?? [])];
  const gate1Passed = !gate1Flags.some((f) => f.startsWith('blocked_'));

  const g2 = validateOdinRuneDslAndProvenance(input.proposal);
  const gate3Report = runOdinGoldenEvalGate(g2.sanitizedProposal);

  const allGatesPassed = gate1Passed && g2.passed && gate3Report.passed;
  const reasons = [
    ...(!gate1Passed ? [`Gate 1 blocked untrusted input: ${gate1Flags.filter((f) => f.startsWith('blocked_')).join(', ')}`] : []),
    ...g2.errors,
    ...gate3Report.failureReasons,
  ];
  const placement = resolveOdinRuneLifecyclePlacement({
    allGatesPassed,
    seriesId: input.seriesId,
    failureSummary: reasons.length > 0 ? reasons.slice(0, 4).join(' | ') : null,
  });

  const sha256Hash = computeOdinRuneSha256({
    slug: g2.sanitizedProposal.slug,
    title: g2.sanitizedProposal.title,
    runeType: g2.sanitizedProposal.runeType,
    targetEngine: g2.sanitizedProposal.targetEngine,
    mediumTags: g2.sanitizedProposal.mediumTags,
    aspectRatios: g2.sanitizedProposal.aspectRatios ?? [],
    rulePayload: g2.sanitizedProposal.rulePayload,
    citations: g2.sanitizedProposal.citations ?? [],
    evidenceTakeId: g2.sanitizedProposal.evidenceTakeId ?? null,
    scope: placement.scope,
    status: placement.status,
  });

  const promotionDiff = buildMakerPromotionDiff({
    title: g2.sanitizedProposal.title,
    target_engine: g2.sanitizedProposal.targetEngine ?? 'all',
    medium_tags: g2.sanitizedProposal.mediumTags,
    aspect_ratios: g2.sanitizedProposal.aspectRatios ?? [],
    rule_payload: g2.sanitizedProposal.rulePayload,
    golden_eval_report: gate3Report,
  });

  return {
    allGatesPassed,
    gate1Passed,
    gate1Flags,
    gate2Passed: g2.passed,
    gate2Errors: g2.errors,
    gate3Report,
    sanitizedProposal: g2.sanitizedProposal,
    placement,
    sha256Hash,
    promotionDiff,
  };
}

export const MIGRATION_0016_SQL = `-- 0016_odin_active_multimodal_directory.sql
-- Additive, idempotent migration for Phase 18:
--   Eye of Odin 2.0 — Active Multimodal Video Take Autopsy, Grounded Web Research,
--   5-Gate Self-Upgrade Guardrail Directory & Append-Only SHA-256 Audit Ledger.
-- Safe & idempotent: preserves migrations 0001 through 0015 untouched.

CREATE TABLE IF NOT EXISTS public.odin_knowledge_directory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope TEXT NOT NULL CHECK (scope IN ('series', 'maker', 'global')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'quarantined', 'archived')),
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE CASCADE,
  rune_type TEXT NOT NULL CHECK (
    rune_type IN (
      'dialect_rule',
      'lint_heuristic',
      'cinematography_recipe',
      'take_autopsy_lesson'
    )
  ),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  target_engine TEXT NOT NULL DEFAULT 'all',
  medium_tags TEXT[] NOT NULL DEFAULT '{}',
  aspect_ratios TEXT[] NOT NULL DEFAULT '{}',
  rule_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_take_id UUID REFERENCES public.forge_shot_takes(id) ON DELETE SET NULL,
  golden_eval_passed BOOLEAN NOT NULL DEFAULT FALSE,
  golden_eval_report JSONB NOT NULL DEFAULT '{}'::jsonb,
  quarantine_reason TEXT,
  applied_count INTEGER NOT NULL DEFAULT 0 CHECK (applied_count >= 0),
  crowned_count INTEGER NOT NULL DEFAULT 0 CHECK (crowned_count >= 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  sha256_hash TEXT NOT NULL,
  promoted_from_series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_odin_directory_scope_slug
  ON public.odin_knowledge_directory (
    scope,
    COALESCE(owner_user_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(series_id, '00000000-0000-0000-0000-000000000000'::uuid),
    slug
  );

CREATE INDEX IF NOT EXISTS idx_odin_directory_owner_scope_status
  ON public.odin_knowledge_directory (owner_user_id, scope, status);

CREATE INDEX IF NOT EXISTS idx_odin_directory_series_status
  ON public.odin_knowledge_directory (series_id, status);

CREATE INDEX IF NOT EXISTS idx_odin_directory_title_fts
  ON public.odin_knowledge_directory
  USING GIN (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(slug, '')));

CREATE TABLE IF NOT EXISTS public.odin_take_autopsies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  take_id UUID NOT NULL REFERENCES public.forge_shot_takes(id) ON DELETE CASCADE,
  shot_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alignment_score INTEGER NOT NULL CHECK (alignment_score BETWEEN 0 AND 100),
  verdict TEXT NOT NULL CHECK (verdict IN ('pass', 'needs_tweak', 'reshoot_recommended')),
  summary TEXT NOT NULL,
  timestamp_findings JSONB NOT NULL DEFAULT '[]'::jsonb,
  suggested_shot_patch JSONB NOT NULL DEFAULT '{}'::jsonb,
  spawned_rune_id UUID REFERENCES public.odin_knowledge_directory(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_odin_autopsies_series_created
  ON public.odin_take_autopsies (series_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_odin_autopsies_take_created
  ON public.odin_take_autopsies (take_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.odin_directory_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rune_id UUID REFERENCES public.odin_knowledge_directory(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'auto_activate_series',
      'quarantine_failed_gate',
      'promote_to_maker',
      'promote_to_global',
      'revert_quarantine',
      'auto_demote_low_winrate'
    )
  ),
  previous_state JSONB,
  next_state JSONB NOT NULL,
  sha256_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_odin_audit_rune_created
  ON public.odin_directory_audit_log (rune_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_odin_audit_actor_created
  ON public.odin_directory_audit_log (actor_user_id, created_at DESC);

ALTER TABLE public.odin_knowledge_directory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_directory_select_visible" ON public.odin_knowledge_directory;
CREATE POLICY "odin_directory_select_visible"
  ON public.odin_knowledge_directory
  FOR SELECT
  TO authenticated
  USING (scope = 'global' OR auth.uid() = owner_user_id);

DROP POLICY IF EXISTS "odin_directory_anon_read_global" ON public.odin_knowledge_directory;
CREATE POLICY "odin_directory_anon_read_global"
  ON public.odin_knowledge_directory
  FOR SELECT
  TO anon
  USING (scope = 'global' AND status = 'active');

ALTER TABLE public.odin_take_autopsies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_autopsies_owner_select" ON public.odin_take_autopsies;
CREATE POLICY "odin_autopsies_owner_select"
  ON public.odin_take_autopsies
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

ALTER TABLE public.odin_directory_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_audit_actor_select" ON public.odin_directory_audit_log;
CREATE POLICY "odin_audit_actor_select"
  ON public.odin_directory_audit_log
  FOR SELECT
  TO authenticated
  USING (auth.uid() = actor_user_id);`;
