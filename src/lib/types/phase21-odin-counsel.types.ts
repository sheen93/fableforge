/**
 * Pure isomorphic strict zero-`any` contracts for Phase 21:
 * Odin Counsel (Written Norse Showrunner / Sakkan Co-Director),
 * 4-Gear Gemini Compute Escalator, Desktop Split-Dock,
 * Explicit Consent-Gated Muninn pgvector Memory (`0019`),
 * and 1-Tap Staged Workspace & Media Dispatch Cards.
 * ZERO server-only or `node:*` imports.
 */
import type {
  OdinAppliedRuneBadge,
  OdinCitation,
  OdinKnowledgeRune,
  OdinMediumTag,
  OdinRuneProposalInput,
} from '@/lib/forge/odin-directory-guardrails';
import type { OdinShotDnaEntry } from '@/lib/forge/odin-cortex-adapters';
import type { OdinMotionBlueprint } from '@/lib/forge/odin-motion-blueprints';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeTempoPacing,
  ForgeWorldAsset,
  ForgeWorldAssetDraftInput,
} from '@/lib/types/phase5-episodic-forge.types';
import type { ForgeShotTake } from '@/lib/types/phase6-odin-bridge.types';
import type { GuideCueId } from '@/lib/guide/field-guide-schema';
import type {
  ForgeFinishingProfile,
  LookPresetSlug,
  LutGradeParameters,
  RoomTonePresetSlug,
} from '@/lib/types/phase8-finishing-nle.types';

export type OdinLensMode = 'app_guide' | 'project_focused';

export type OdinThreadScope = 'platform_global' | 'project_focused';

export type OdinAudienceScope = 'public' | 'maker' | 'staff_ops';

export type OdinProjectDocKind =
  | 'lore_bible'
  | 'style_mandate'
  | 'episode_outline'
  | 'client_oathring_rules'
  | 'production_notes';

export interface OdinWayfinderAction {
  actionId: string;
  label: string;
  targetHref: string;
  cueAnchor?: GuideCueId | null;
  openFieldGuide?: boolean;
  badge?: string;
}

export interface OdinProjectKnowledgeDocRecord {
  id: string;
  series_id: string;
  user_id: string;
  doc_kind: OdinProjectDocKind;
  title: string;
  content_markdown: string;
  is_pinned: boolean;
  sha256_hash: string;
  created_at: string;
  updated_at: string;
}

export interface OdinPlatformKbChunkRecord {
  id?: string;
  docSlug: string;
  chunkIndex: number;
  docTitle: string;
  sectionTitle: string;
  audienceScope: OdinAudienceScope;
  routePatterns: string[];
  cueAnchors: GuideCueId[];
  contentMarkdown: string;
  appVersionTag: string;
  sha256Hash: string;
  updatedAt?: string;
}

export interface OdinPlatformKbAtlasPack {
  schemaVersion: 'odin.platform.kb.v1';
  appVersionTag: string;
  generatedAt: string;
  totalChunks: number;
  chunks: OdinPlatformKbChunkRecord[];
}

export interface OdinAvailableProjectOption {
  id: string;
  title: string;
  slug: string;
  genreTags?: string[];
  primaryAspectRatio?: string;
}

export interface OdinRuntimeClientSensor {
  currentPathname: string;
  viewport: 'mobile' | 'desktop';
  activeForgeMode?: string | null;
  activeForgeRoom?: string | null;
}

export interface OdinUserSessionSummary {
  isAuthenticated: boolean;
  profileClass?: string;
  makerLevel?: number;
  missingSecondaryGates?: string[];
  isAlthingEligible?: boolean;
  canDispatchLocalGpu?: boolean;
  sparkAvailable?: number;
  connectedByokProviders?: string[];
  hasOpsAccess?: boolean;
}

export interface OdinWayfinderGuestRequest {
  message: string;
  currentPathname?: string;
  viewport?: 'mobile' | 'desktop';
}

export interface OdinWayfinderGuestResponse {
  ok: boolean;
  replyMarkdown: string;
  wayfinderActions: OdinWayfinderAction[];
  recalledTitles: string[];
  matchedRoutes: string[];
  billingMode: 'offline_reflex';
  sparkCreditsCharged: 0;
  signInPromptRecommended: boolean;
  error?: string;
}

export interface OdinProjectDocsApiResponse {
  ok: boolean;
  docs: OdinProjectKnowledgeDocRecord[];
  doc?: OdinProjectKnowledgeDocRecord | null;
  schema0020Applied: boolean;
  persistedToServer?: boolean;
  message?: string;
  error?: string;
}

export interface OdinPlatformKbSyncApiResponse {
  ok: boolean;
  schema0020Applied: boolean;
  totalChunks?: number;
  byScope?: { public: number; maker: number; staff_ops: number };
  docSlugs?: string[];
  latestVersionTag?: string | null;
  localArmoryAvailable?: boolean;
  syncSummary?: {
    inserted: number;
    updated: number;
    skippedUnchanged: number;
    pruned: number;
    embedded: number;
  };
  message?: string;
  error?: string;
}

export type OdinVoiceRegister =
  | 'norse_showrunner'
  | 'chief_sakkan'
  | 'allfather_architect';

export type OdinComputeOverrideMode =
  | 'auto'
  | 'deep_think'
  | 'web_docs'
  | 'python_math';

export type OdinExecutedComputeGear =
  | 'instant_reflex'
  | 'fast_flash'
  | 'deep_think'
  | 'agentic_tools_multimodal';

export type OdinAgenticSubTool =
  | 'google_search'
  | 'url_context'
  | 'code_execution'
  | 'multimodal_sight'
  | 'memory_short_circuit';

export type OdinMemoryConsentMode =
  | 'ask_every_time'
  | 'auto_with_undo'
  | 'off';

export type OdinEngramKind =
  | 'taste_preference'
  | 'series_canon_fact'
  | 'workflow_habit'
  | 'correction_lesson';

export type OdinEngramStatus = 'pending_consent' | 'active' | 'archived';

export type OdinDockDisplayMode = 'drawer' | 'docked';

export type OdinCounselSlashCommand =
  | '/audit'
  | '/rig'
  | '/dialect'
  | '/memory'
  | '/cost'
  | '/where'
  | '/guide';

export type OdinCounselBillingMode =
  | 'byok'
  | 'spark_credits'
  | 'free_daily'
  | 'offline_reflex';

export interface OdinComputeTelemetry {
  gear: OdinExecutedComputeGear;
  subToolsUsed: OdinAgenticSubTool[];
  modelUsed: string;
  reasoningSummary?: string | null;
  pythonCodeSnippet?: string | null;
  pythonResultSummary?: string | null;
  citations?: OdinCitation[];
  shortCircuitReason?: string | null;
}

export interface OdinRecalledContextSummary {
  shotDnaTitles: string[];
  runeTitles: string[];
  memorySummaries: string[];
  crownRigRates: Array<{
    motionBlueprintSlug: string;
    wins: number;
    sampleCount: number;
  }>;
  platformKbTitles?: string[];
  projectDocTitles?: string[];
}

interface OdinCounselActionBase {
  actionId: string;
  title: string;
  rationale: string;
  beforeSummary?: string;
  afterSummary: string;
  estimatedCostLabel?: string;
}

export type OdinCounselWorkspaceAction =
  | (OdinCounselActionBase & {
      kind: 'patch_shot_card';
      payload: {
        shotId: string;
        patch: Partial<ForgeShotCard>;
      };
    })
  | (OdinCounselActionBase & {
      kind: 'apply_motion_blueprint';
      payload: {
        shotId: string;
        blueprintSlug: string;
        tempoPacing?: ForgeTempoPacing;
      };
    })
  | (OdinCounselActionBase & {
      kind: 'draft_world_asset';
      payload: {
        draft: Partial<ForgeWorldAssetDraftInput> & {
          name: string;
          asset_type: ForgeWorldAsset['asset_type'];
        };
      };
    })
  | (OdinCounselActionBase & {
      kind: 'append_shot_cards';
      payload: {
        episodePlanId: string;
        drafts: ForgeShotDraft[];
      };
    })
  | (OdinCounselActionBase & {
      kind: 'recommend_finishing_grade';
      payload: {
        lookPresetSlug: LookPresetSlug;
        lutParameters?: Partial<LutGradeParameters>;
        roomTonePreset?: RoomTonePresetSlug;
        grainEnabled?: boolean;
      };
    })
  | (OdinCounselActionBase & {
      kind: 'stage_keyframe_pair';
      payload: {
        shotId: string;
        motionBlueprintSlug?: string | null;
        startPromptHint?: string;
        endPromptHint?: string;
      };
    })
  | (OdinCounselActionBase & {
      kind: 'stage_surgical_take_edit';
      payload: {
        shotId: string;
        takeId: string;
        instruction: string;
        thinkingLevel?: 'low' | 'high';
      };
    })
  | (OdinCounselActionBase & {
      kind: 'stage_tts_dialogue';
      payload: {
        shotId: string;
        characterAssetId?: string | null;
        transcript: string;
        voiceName?: string | null;
        actingStyleCue?: string | null;
      };
    })
  | (OdinCounselActionBase & {
      kind: 'stage_lyria_ost';
      payload: {
        episodePlanId?: string | null;
        presetId?: string | null;
        prompt: string;
        model?: 'lyria-3-clip-preview' | 'lyria-4';
        volumeDb?: number;
        autoDuck?: boolean;
      };
    });

export interface OdinMemoryProposal {
  proposalId: string;
  engramKind: OdinEngramKind;
  scope: 'user_global' | 'series_only';
  summary: string;
  triggerTags: string[];
  confidenceScore: number;
  sha256Hash: string;
  status: 'pending_consent' | 'active';
  engramId?: string | null;
}

export interface OdinMemoryEngramRecord {
  id: string;
  user_id: string;
  series_id: string | null;
  engram_kind: OdinEngramKind;
  summary: string;
  trigger_tags: string[];
  source_message_id: string | null;
  confidence_score: number;
  applied_count: number;
  status: OdinEngramStatus;
  sha256_hash: string;
  created_at: string;
  updated_at: string;
}

export interface OdinChatThreadRecord {
  id: string;
  user_id: string;
  series_id: string | null;
  episode_plan_id: string | null;
  thread_scope?: OdinThreadScope;
  last_route_pathname?: string | null;
  title: string;
  rolling_summary: string | null;
  voice_register: OdinVoiceRegister;
  memory_consent_mode: OdinMemoryConsentMode;
  default_compute_mode: OdinComputeOverrideMode;
  message_count: number;
  last_message_at: string;
  created_at: string;
  updated_at: string;
}

export interface OdinChatMessageRecord {
  id: string;
  thread_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  focused_shot_id: string | null;
  focused_take_id: string | null;
  compute_gear_used: OdinExecutedComputeGear;
  compute_telemetry_json: OdinComputeTelemetry;
  action_proposals_json: OdinCounselWorkspaceAction[];
  memory_proposals_json: OdinMemoryProposal[];
  recalled_context_json: OdinRecalledContextSummary;
  wayfinder_actions_json?: OdinWayfinderAction[];
  billing_mode: OdinCounselBillingMode;
  spark_credits_charged: number;
  model_used: string | null;
  created_at: string;
}

export interface OdinCounselMediaAttachment {
  kind: 'keyframe' | 'take_video' | 'youtube_url';
  label: string;
  url: string;
  shotId?: string | null;
  takeId?: string | null;
}

export interface OdinCounselFocusTarget {
  shotId?: string | null;
  takeId?: string | null;
  prefillPrompt?: string | null;
}

export interface OdinCounselWorkspaceDigest {
  seriesTitle: string;
  seriesGenres: string[];
  mediumTag: Exclude<OdinMediumTag, 'all'>;
  defaultAspectRatio: string;
  activeEpisodePlan: ForgeEpisodePlan | null;
  shotCards: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
  takes: ForgeShotTake[];
  finishingProfile?: ForgeFinishingProfile | null;
  activeRunes?: OdinKnowledgeRune[];
  motionBlueprints?: OdinMotionBlueprint[];
  matchedShotDna?: OdinShotDnaEntry[];
}

export interface OdinCounselTurnRequest {
  seriesId: string | null;
  threadId?: string | null;
  episodePlanId?: string | null;
  lensMode?: OdinLensMode;
  clientSensor?: OdinRuntimeClientSensor | null;
  localProjectDocs?: OdinProjectKnowledgeDocRecord[];
  message: string;
  voiceRegister: OdinVoiceRegister;
  computeOverride: OdinComputeOverrideMode;
  memoryConsentMode: OdinMemoryConsentMode;
  focusedShotId?: string | null;
  focusedTakeId?: string | null;
  attachment?: OdinCounselMediaAttachment | null;
  workspaceDigest?: OdinCounselWorkspaceDigest | null;
  localMemories?: OdinMemoryEngramRecord[];
  localHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface OdinCounselTurnResponse {
  ok: boolean;
  thread?: OdinChatThreadRecord | null;
  userMessage?: OdinChatMessageRecord | null;
  assistantMessage?: OdinChatMessageRecord | null;
  replyMarkdown: string;
  computeTelemetry: OdinComputeTelemetry;
  recalledContext: OdinRecalledContextSummary;
  workspaceActions: OdinCounselWorkspaceAction[];
  wayfinderActions?: OdinWayfinderAction[];
  memoryProposals: OdinMemoryProposal[];
  runeProposal?: OdinRuneProposalInput | null;
  appliedRunes?: OdinAppliedRuneBadge[];
  lensMode?: OdinLensMode;
  billingMode: OdinCounselBillingMode;
  sparkCreditsCharged: number;
  freeManagedTurnsRemaining: number;
  schema0019Applied: boolean;
  schema0020Applied?: boolean;
  persistedToServer: boolean;
  warning?: string;
  error?: string;
}

export interface OdinCounselGetResponse {
  ok: boolean;
  thread: OdinChatThreadRecord | null;
  messages: OdinChatMessageRecord[];
  activeMemories: OdinMemoryEngramRecord[];
  pendingMemories: OdinMemoryEngramRecord[];
  freeManagedTurnsRemaining: number;
  schema0019Applied: boolean;
  schema0020Applied?: boolean;
  lensMode?: OdinLensMode;
  availableProjects?: OdinAvailableProjectOption[];
  projectDocs?: OdinProjectKnowledgeDocRecord[];
  projectDocsCount?: number;
  userSessionSummary?: OdinUserSessionSummary;
  error?: string;
}

export type OdinMemoryMutationRequest =
  | {
      action: 'confirm_consent';
      engramId?: string | null;
      seriesId?: string | null;
      engramKind: OdinEngramKind;
      scope: 'user_global' | 'series_only';
      summary: string;
      triggerTags?: string[];
      sourceMessageId?: string | null;
      sha256Hash?: string;
    }
  | {
      action: 'dismiss_consent';
      engramId?: string | null;
      sha256Hash?: string;
    }
  | {
      action: 'create_manual';
      seriesId?: string | null;
      engramKind: OdinEngramKind;
      scope: 'user_global' | 'series_only';
      summary: string;
      triggerTags?: string[];
    }
  | {
      action: 'promote_curator_global';
      seriesId?: string | null;
      targetKind: 'rune' | 'shot_dna';
      runeProposal?: OdinRuneProposalInput | null;
      shotDnaEntry?: Partial<OdinShotDnaEntry> | null;
      summary?: string;
    };

export interface OdinMemoryApiResponse {
  ok: boolean;
  engram?: OdinMemoryEngramRecord | null;
  activeMemories?: OdinMemoryEngramRecord[];
  pendingMemories?: OdinMemoryEngramRecord[];
  thread?: OdinChatThreadRecord | null;
  promotedRune?: OdinKnowledgeRune | null;
  promotedShotDnaSlug?: string | null;
  schema0019Applied: boolean;
  persistedToServer?: boolean;
  message?: string;
  error?: string;
}

export interface OdinCounselActionExecutionResult {
  ok: boolean;
  message?: string;
}

export interface OdinCounselChatPanelProps {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  defaultAspectRatio: string;
  seriesGenres?: ReadonlyArray<string>;
  episodePlans: ForgeEpisodePlan[];
  activeEpisodePlan: ForgeEpisodePlan | null;
  shotCards: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
  takes: ForgeShotTake[];
  finishingProfile?: ForgeFinishingProfile | null;
  activeRunes?: OdinKnowledgeRune[];
  motionBlueprints?: OdinMotionBlueprint[];
  matchedShotDna?: OdinShotDnaEntry[];
  makerLevel?: number;
  isCurator?: boolean;
  isDocked?: boolean;
  initialLensMode?: OdinLensMode;
  lockedToForgeSeries?: boolean;
  isAuthenticated?: boolean;
  hasOpsAccess?: boolean;
  currentPathname?: string;
  activeForgeMode?: string | null;
  activeForgeRoom?: string | null;
  availableProjectsInitial?: OdinAvailableProjectOption[];
  onNavigateWayfinder?: (href: string, openFieldGuide?: boolean) => void;
  onRequestCloseShell?: () => void;
  counselFocus?: OdinCounselFocusTarget | null;
  onClearCounselFocus?: () => void;
  onSelectCounselShot?: (shotId: string | null) => void;
  onOpenByokVault: () => void;
  onKeyboardCompactChange?: (compact: boolean) => void;
  onExecuteCounselAction?: (
    action: OdinCounselWorkspaceAction
  ) => Promise<OdinCounselActionExecutionResult>;
}

export type OdinGlobalCounselPanelProps = Partial<
  Pick<
    OdinCounselChatPanelProps,
    | 'seriesId'
    | 'seriesSlug'
    | 'seriesTitle'
    | 'defaultAspectRatio'
    | 'episodePlans'
    | 'activeEpisodePlan'
    | 'shotCards'
    | 'worldAssets'
    | 'takes'
    | 'onOpenByokVault'
  >
> &
  Omit<
    OdinCounselChatPanelProps,
    | 'seriesId'
    | 'seriesSlug'
    | 'seriesTitle'
    | 'defaultAspectRatio'
    | 'episodePlans'
    | 'activeEpisodePlan'
    | 'shotCards'
    | 'worldAssets'
    | 'takes'
    | 'onOpenByokVault'
  >;
