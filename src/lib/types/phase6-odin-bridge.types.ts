import type { OdinShotDnaEntry } from '@/lib/forge/odin-cortex-adapters';
import type {
  OdinAppliedRuneBadge,
  OdinDirectoryAuditEntry,
  OdinKnowledgeRune,
  OdinTakeAutopsyResult,
} from '@/lib/forge/odin-directory-guardrails';
import type { OdinMotionBlueprint } from '@/lib/forge/odin-motion-blueprints';
import type { R2TakeStorageStatus } from '@/lib/forge/r2-vault-contract';
import type { AspectRatio, VideoProvider } from '@/lib/types/database.types';
import type {
  ForgeDialogueDeliveryMode,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeTempoPacing,
  ForgeWorldAsset,
  StrippedNegativeClause,
  ForgeBeatRole,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  OdinCounselActionExecutionResult,
  OdinCounselFocusTarget,
  OdinCounselWorkspaceAction,
  OdinDockDisplayMode,
} from '@/lib/types/phase21-odin-counsel.types';
import type { ForgeFinishingProfile } from '@/lib/types/phase8-finishing-nle.types';
import type {
  BifrostBillingMode,
  ShotTakeBillingMode,
} from '@/lib/types/spark-credits.types';

export type OdinPlatformSlug =
  | 'seedance'
  | 'kling'
  | 'higgsfield'
  | 'veo'
  | 'runway'
  | 'luma'
  | 'hailuo'
  | 'comfyui'
  | 'elevenlabs';

export type VideoPlatformSlug = OdinPlatformSlug;

export type ByokProviderSlug =
  | 'runware'
  | 'vertex_veo'
  | 'groq'
  | 'gemini_veo'
  | 'fal_ai'
  | 'seedance'
  | 'kling'
  | 'luma'
  | 'higgsfield'
  | 'runway'
  | 'hailuo'
  | 'replicate'
  | 'openrouter'
  | 'openai'
  | 'comfyui';

export type KeyframeMotionVectorKind = 'camera_move' | 'character_path';

export interface KeyframeMotionVectorPoint {
  x: number;
  y: number;
}

export interface KeyframeMotionVectorV1 {
  id: string;
  kind: KeyframeMotionVectorKind;
  points: KeyframeMotionVectorPoint[];
  characterTag?: string | null;
  label?: string;
  durationRatio?: number;
}

export type NidavellirPassType =
  | 'lipsync_dub'
  | 'upscale_4k'
  | 'masked_inpaint'
  | 'motion_transfer'
  | 'parallax_2_5d';

export type ForgeTakePassType =
  | 'base_render'
  | 'code_canvas_plate'
  | NidavellirPassType
  | 'surgical_edit';

export type DrivingMotionSource =
  | 'webcam_acting'
  | 'uploaded_clip'
  | 'odin_motion_rig';

export type EconomyTierOverride =
  | 'auto'
  | 'code_canvas_plate'
  | 'parallax_2_5d'
  | 'vertex_veo_lite'
  | 'wholesale_hub';

export type EconomyWaterfallTier = 0 | 1 | 2 | 3 | 4;

export interface EconomyWaterfallEvaluation {
  tier: EconomyWaterfallTier;
  tierSlug: Exclude<EconomyTierOverride, 'auto'> | 'modal_post';
  badgeLabel: string;
  engineLabel: string;
  recommendedPlatform: OdinPlatformSlug;
  estimatedRateUsdPerSec: number;
  estimatedCostUsd: number;
  allHdBaselineCostUsd: number;
  estimatedSavingsUsd: number;
  chainedPostPasses: NidavellirPassType[];
  rationale: string;
  silentAudioOptimized: boolean;
  usedOverride: boolean;
}

export type BifrostHealthStatus =
  | 'verified'
  | 'invalid_key'
  | 'quota_exceeded'
  | 'unreachable';

export type BifrostConnectionMode =
  | 'connected_direct'
  | 'connected_via_hub'
  | 'local_gpu_online'
  | 'launchpad_only';

export type BifrostRoutingPreference = 'odin_auto_connected' | VideoPlatformSlug;

export type SeedanceVariant = 'seedance_pro' | 'seedance_lite';
export type SeedanceResolution = '480p' | '720p' | '1080p';
export type SeedanceRegion = 'ap-southeast' | 'cn-beijing';

export interface SeedanceRenderOptions {
  variant: SeedanceVariant;
  resolution: SeedanceResolution;
  durationSeconds: number;
  cameraFixed: boolean;
  endpointId?: string;
  region?: SeedanceRegion;
}

export type OdinResolutionTier = '360p' | '480p' | '720p' | '1080p' | '4k';

export interface OdinCostEstimationOptions {
  resolutionTier?: OdinResolutionTier;
  isDraftScout?: boolean;
  lumaHdrMode?: 'sdr' | 'hdr' | 'hdr_exr';
  runwayAlephSurgical?: boolean;
  includeLyriaCueUsd?: boolean;
  targetModelHint?: string | null;
  visualPromptHint?: string | null;
  humanCraftNoteHint?: string | null;
}

export interface HiggsfieldOpticalPackage {
  focalLengthMm: string;
  apertureTStop: string;
  sensorOrLensStock: string;
  derivedFromWorldCard: boolean;
}

export interface HiggsfieldPersistentCastRef {
  slotIndex: number;
  characterId: string;
  name: string;
  primaryImageUrl: string | null;
  angleImageUrls: string[];
  soulIdLocked: boolean;
}

export interface HiggsfieldCortexNativeExtras {
  opticalPackage: HiggsfieldOpticalPackage;
  primaryMotionRigSlug: string | null;
  secondaryMixRigSlug?: string | null;
  tempoMode: ForgeTempoPacing;
  persistentCastRefs: HiggsfieldPersistentCastRef[];
  draftUpscalePipeline:
    | '480p_scout_to_line_clean_hd'
    | '480p_scout_to_cinema_hd'
    | 'native_hd';
}

export interface LumaKeyframeSplinePoint {
  positionNormalized: 0 | 0.5 | 1;
  role: 'start_anchor' | 'mid_inflection' | 'end_target';
  imageUri?: string | null;
  spatialStateDirective: string;
}

export interface LumaCortexNativeExtras {
  keyframeSplines: LumaKeyframeSplinePoint[];
  loopLocked: boolean;
  cutThroughPhysicsDirective: string;
  hdrEnabled: boolean;
  exrExportEnabled: boolean;
  colorSpace: 'Rec.709' | 'HDR10_HLG' | 'ACES2065-1';
  creditMultiplier: 1 | 2 | 3;
}

export interface RunwayMultiShotSequenceSlot {
  slotIndex: number;
  totalConnectedCuts: number;
  axisContinuityLock: string;
}

export interface RunwayAlephSurgicalDirective {
  mode: 're_angle' | 'relight' | 'object_replace' | 'in_place_refine' | 'none';
  sourceTakeRef?: string | null;
  preservePerformanceWindow?: string | null;
  editInstruction?: string | null;
}

export interface RunwayCortexNativeExtras {
  multiShotSequenceSlot?: RunwayMultiShotSequenceSlot | null;
  alephSurgicalDirective?: RunwayAlephSurgicalDirective;
}

export interface KlingDraftPromotionMeta {
  model: 'kling_4_5' | 'kling_3_0';
  draftTaskId: string | null;
  ttlDays: 7 | 14;
}

export interface SeedanceDraftPromotionMeta {
  variant: 'seedance_2_5' | 'seedance_2_6' | 'seedance_flash';
  draft: boolean;
  draft_id: string | null;
  ttlDays: 14;
}

export interface CortexNativeExtras {
  higgsfield?: HiggsfieldCortexNativeExtras;
  luma?: LumaCortexNativeExtras;
  runway?: RunwayCortexNativeExtras;
  klingDraftPromotion?: KlingDraftPromotionMeta;
  seedanceDraftPromotion?: SeedanceDraftPromotionMeta;
  prunedReferenceWarnings?: string[];
}

export interface ByokProviderConfig {
  variant?: string;
  endpointId?: string;
  region?: SeedanceRegion;
  defaultResolution?: string;
  defaultEngine?: string;
  gcpProjectId?: string;
  gcpLocation?: string;
  runwareDefaultModel?: string;
  falTier?: 'flash_default' | 'standard_50ref';
  tier?: 'flash_default' | 'standard_50ref';
  modalEndpointUrl?: string;
}

export type BifrostNormalizedErrorCode =
  | 'invalid_key'
  | 'quota_exhausted'
  | 'safety_blocked'
  | 'endpoint_not_found'
  | 'rate_limited'
  | 'upstream_unavailable'
  | 'timeout';

export interface BifrostNormalizedError {
  code: BifrostNormalizedErrorCode;
  headline: string;
  recoveryHint: string;
  retryable: boolean;
}

export interface BifrostKeyVerifyResult {
  ok: boolean;
  provider: ByokProviderSlug;
  status: BifrostHealthStatus;
  latencyMs: number;
  unlockedEngines: VideoPlatformSlug[];
  message: string;
  verifiedAt?: string;
}

export interface BifrostEngineCardDescriptor {
  platform: VideoPlatformSlug;
  displayName: string;
  shortName: string;
  tagline: string;
  craftStrengths: string[];
  directProvider: ByokProviderSlug | null;
  hubProvider: ByokProviderSlug | null;
  supportsDirectApi: boolean;
  supportsLocalGpu: boolean;
  supportsNativeAudio: boolean;
  supportedAspectRatios: AspectRatio[];
  resolutionBadges: string[];
  typicalDraftCostLabel: string;
  affiliateToolSlug: string;
  keyPortalUrl: string;
  keyPlaceholder: string;
}

export interface ResolvedEngineConnectionState {
  platform: VideoPlatformSlug;
  mode: BifrostConnectionMode;
  activeProvider: ByokProviderSlug | null;
  viaHub: boolean;
  keyHint: string | null;
  storageMode: ByokStorageMode | 'local_gpu' | null;
  healthStatus: BifrostHealthStatus | null;
  latencyMs: number | null;
  lastVerifiedAt: string | null;
  providerConfig: ByokProviderConfig;
  isReady: boolean;
}

export type GeminiVideoResolution = '360p' | '720p' | '1080p';

export type OdinExecutionMode = 'launchpad' | 'byok_api' | 'manual_embed';

export type OdinTakeStatus =
  | 'awaiting_external'
  | 'queued'
  | 'rendering'
  | 'succeeded'
  | 'failed';

export type OdinTakeEditMode = 'fresh_generate' | 'surgical_edit' | 'extend';

export type OdinDirectiveMode =
  | 'scene_expansion'
  | 'platform_routing'
  | 'continuity_audit'
  | 'dialect_compile';

export type OdinEngineSource =
  | 'heuristic'
  | 'gemini_server'
  | 'byok_llm'
  | 'user_byok_groq'
  | 'server_groq_env'
  | 'server_openrouter_env';

export interface OdinPlatformSpec {
  slug: OdinPlatformSlug;
  displayName: string;
  targetModelLabel: string;
  shortTagline: string;
  strengths: string[];
  maxDurationSeconds: number;
  supportedAspectRatios: AspectRatio[];
  supportsNativeDialogueAudio: boolean;
  supportsCameraRigControls: boolean;
  supportsMultiCharacterRefs: boolean;
  affiliateToolSlug: string;
  byokProviderSlug: ByokProviderSlug | null;
  typicalUsdPerSecond: number;
}

export interface OdinShotPlatformRecommendation {
  shotId?: string;
  shotNumber?: number;
  recommendedPlatform: OdinPlatformSlug;
  targetModelLabel: string;
  confidence: number;
  shortReason: string;
  detailedRationale: string;
  estimatedCostUsd: number;
  alternatePlatforms: Array<{
    platform: OdinPlatformSlug;
    score: number;
    note: string;
  }>;
}

export interface OdinDialectPacket {
  platform: OdinPlatformSlug;
  platformDisplayName: string;
  formattedPrompt: string;
  negativePrompt: string;
  structuredParameters: Record<string, string>;
  referenceChecklist: string[];
  launchpadOutUrl: string;
  estimatedCostUsd: number;
  recommendedReason?: string;
  strippedNegativeClauses?: StrippedNegativeClause[];
  suppressedLookTokens?: string[];
  isCompactI2vMode?: boolean;
  dialogueDeliveryMode?: ForgeDialogueDeliveryMode;
  appliedRunes?: OdinAppliedRuneBadge[];
}

export type OdinContinuitySeverity = 'high' | 'medium' | 'tip';

export type OdinContinuityCategory =
  | 'wardrobe'
  | 'seed_lock'
  | 'match_cut'
  | 'aspect_ratio'
  | 'dialogue_audio'
  | 'camera_axis';

export type OdinSemanticLintRuleCode =
  | 'CROSS_CHAR_NEGATIVE_COLLISION'
  | 'OTS_LIPSYNC_PARADOX'
  | 'INTERNAL_EDITORIAL_CUT_TRAP'
  | 'GLOBAL_LOOK_CLIMAX_CONTAMINATION'
  | 'VERTICAL_360P_DEEP_TWOSHOT'
  | 'ANIME_T2V_MISSING_KEYFRAME'
  | 'SPEECH_RATE_CUTOFF';

export type OdinSemanticAutoFixKind =
  | 'split_shot'
  | 'switch_3q_profile'
  | 'scrub_look_climax'
  | 'clean_char_negatives'
  | 'generate_keyframe'
  | 'auto_fit_speech_duration';

export interface OdinContinuityIssue {
  id: string;
  severity: OdinContinuitySeverity;
  shotNumber?: number;
  episodeNumber?: number;
  category: OdinContinuityCategory;
  title: string;
  fixSuggestion: string;
  ruleCode?: OdinSemanticLintRuleCode;
  autoFixKind?: OdinSemanticAutoFixKind;
  shotId?: string;
  targetAssetId?: string;
  recommendedDurationSeconds?: number;
}

export interface OdinDirectiveResponse {
  ok: boolean;
  directiveMode: OdinDirectiveMode;
  engineSource: OdinEngineSource;
  summaryHeadline: string;
  continuityScore?: number;
  issues?: OdinContinuityIssue[];
  recommendations?: OdinShotPlatformRecommendation[];
  generatedShots?: ForgeShotDraft[];
  dialectPacket?: OdinDialectPacket;
  totalEstimatedCostUsd?: number;
  platformSplit?: Record<string, number>;
  migration0006Required?: boolean;
  notice?: string;
}

export interface ForgeShotTake {
  id: string;
  shot_card_id: string | null;
  series_id: string;
  episode_plan_id: string | null;
  take_number: number;
  platform_slug: OdinPlatformSlug;
  execution_mode: OdinExecutionMode;
  compiled_prompt: string;
  dialect_payload: Record<string, string>;
  provider_job_id: string | null;
  provider_status_url: string | null;
  status: OdinTakeStatus;
  preview_video_url: string | null;
  preview_expires_at: string | null;
  embed_provider: VideoProvider | null;
  embed_external_id: string | null;
  duration_seconds: number | null;
  estimated_cost_usd: number | null;
  is_winning_take: boolean;
  selection_rationale: string;
  error_message: string | null;
  billing_mode?: ShotTakeBillingMode;
  spark_credits_charged?: number;
  spark_hold_id?: string | null;
  upstream_draft_id?: string | null;
  compiler_signature?: string | null;
  parent_take_id?: string | null;
  edit_mode?: OdinTakeEditMode;
  edit_instruction?: string | null;
  is_sequence_master_take?: boolean;
  covered_shot_ids?: string[];
  beat_timecodes_json?: SequenceBeatTimecode[];
  r2_object_key?: string | null;
  r2_size_bytes?: number | null;
  r2_sha256?: string | null;
  r2_synced_at?: string | null;
  is_pinned?: boolean;
  storage_status?: R2TakeStorageStatus;
  pass_type?: ForgeTakePassType;
  driving_video_r2_key?: string | null;
  mask_r2_key?: string | null;
  provider_meta?: Record<string, unknown>;
  r2PlaybackUrl?: string | null;
  r2DownloadUrl?: string | null;
  created_at: string;
  updated_at: string;
}

export type SequenceTopologyMode =
  | 'atomic_shots'
  | 'single_pass_edl'
  | 'kling_multi_prompt'
  | 'auto_chain_macro'
  | 'magi2_omni_edl';

export interface SequenceBeatTimecode {
  shotId: string;
  shotNumber: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  beatRole: ForgeBeatRole;
  characterCode?: string;
}

export interface SequenceMacroShotTask {
  shotId: string;
  shotNumber: number;
  engineSlug: OdinPlatformSlug;
  durationSeconds: number;
  beatRole: ForgeBeatRole;
  dependsOnShotId: string | null;
  lockSnapbackEndFrame: boolean;
  sharedElementSheetUrls: string[];
  compiledPrompt: string;
  startFrameUrl: string | null;
  endFrameUrl: string | null;
}

export interface SequenceMacroWave {
  waveIndex: number;
  maxConcurrency: number;
  tasks: SequenceMacroShotTask[];
}

export interface SequenceMacroWavePlan {
  maxConcurrency: number;
  totalShots: number;
  totalDurationSeconds: number;
  waves: SequenceMacroWave[];
  precomputedEditDecisions: Record<
    string,
    {
      shotCardId: string;
      trimInSeconds: number;
      trimOutSeconds: number;
      jlAudioOffsetSeconds: number;
      transition: 'hard_cut' | 'match_cut' | 'cross_dissolve' | 'dip_to_espresso';
    }
  >;
  silenceWindows: Array<{
    id: string;
    startSec: number;
    endSec: number;
    fadeMs: number;
    label: string;
  }>;
  impactFlashMarkers: Array<{
    id: string;
    atSec: number;
    durationFrames: 2 | 3;
    contrastMode: 'bw_high_contrast' | 'inverted_ink';
    label: string;
  }>;
}

export type SequenceLintRuleCode =
  | 'SEQUENCE_DURATION_OVERFLOW'
  | 'SEQUENCE_CHAR_BUDGET_EXCEEDED'
  | 'RAW_PHOTO_ELEMENT_CONTAMINATION'
  | 'COMIC_HOLD_VFX_LEAK'
  | 'UNBOUNDED_ELASTIC_SNAPBACK';

export type SequenceLintAutoFixKind =
  | 'switch_to_auto_chain_macro'
  | 'compact_sequence_prompt'
  | 'switch_binding_to_stylized_sheet'
  | 'strip_premature_vfx'
  | 'enable_snapback_lock';

export interface SequenceLintIssue {
  id: string;
  code: SequenceLintRuleCode;
  severity: 'high' | 'medium';
  title: string;
  detail: string;
  autoFixKind: SequenceLintAutoFixKind;
  autoFixLabel: string;
  shotId?: string;
  shotNumber?: number;
  assetId?: string;
}

export interface SequenceCompilePacket {
  topologyMode: SequenceTopologyMode;
  engineSlug: OdinPlatformSlug;
  aspectRatio: AspectRatio;
  wireAspectRatio: string;
  totalDurationSeconds: number;
  beatTimecodes: SequenceBeatTimecode[];
  compiledPrompt: string;
  characterBudgetTarget: number;
  characterBudgetHardCap: number;
  characterCount: number;
  truncatedAfterAbbreviation: boolean;
  klingMultiPrompt: Array<{
    index: number;
    durationSeconds: number;
    prompt: string;
  }>;
  elementRefs: string[];
  macroWavePlan: SequenceMacroWavePlan | null;
  lintIssues: SequenceLintIssue[];
  estimatedSparkCredits: number;
}

export type ByokStorageMode = 'device_only' | 'encrypted_cloud';

export interface ByokConnectionRecord {
  id?: string;
  provider: ByokProviderSlug;
  storage_mode: ByokStorageMode;
  key_hint: string;
  is_active: boolean;
  last_verified_at: string | null;
  provider_config?: ByokProviderConfig;
  last_health_status?: BifrostHealthStatus | null;
  last_latency_ms?: number | null;
  updated_at: string;
}

export interface DeviceByokEntry {
  provider: ByokProviderSlug;
  apiKey: string;
  sessionOnly: boolean;
  keyHint: string;
  providerConfig?: ByokProviderConfig;
  lastHealthStatus?: BifrostHealthStatus | null;
  lastLatencyMs?: number | null;
  lastVerifiedAt?: string | null;
  updatedAt: string;
}

export interface RenderSubmitPayload {
  seriesId: string;
  shotCardId: string;
  episodePlanId?: string | null;
  platformSlug: OdinPlatformSlug;
  byokProvider?: ByokProviderSlug;
  compiledPrompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  resolution?: GeminiVideoResolution | SeedanceResolution;
  seedanceOptions?: Partial<SeedanceRenderOptions>;
  providerConfig?: ByokProviderConfig;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
  dialectPayload?: Record<string, string>;
  billingMode?: BifrostBillingMode;
  parentTakeId?: string | null;
  editMode?: OdinTakeEditMode;
  editInstruction?: string | null;
  thinkingLevel?: 'low' | 'high';
  referenceImageUrls?: string[];
}

export interface RenderStatusPayload {
  seriesId: string;
  takeId: string;
  byokProvider: ByokProviderSlug;
  providerJobId?: string | null;
  interactionId?: string | null;
  providerStatusUrl?: string | null;
  platformSlug: OdinPlatformSlug;
  billingMode?: BifrostBillingMode;
}

export interface GeminiRenderMediaFields {
  requiresMediaProxy?: boolean;
  inlineVideoBase64?: string | null;
  inlineVideoMimeType?: string | null;
  interactionId?: string | null;
  r2PlaybackUrl?: string | null;
  r2_object_key?: string | null;
  r2_size_bytes?: number | null;
  storage_status?: R2TakeStorageStatus;
}

export interface EyeOfOdinDrawerProps {
  isOpen: boolean;
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  defaultAspectRatio: AspectRatio;
  episodePlans: ForgeEpisodePlan[];
  activeEpisodePlan: ForgeEpisodePlan | null;
  shotCards: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
  canUseAdvancedForge: boolean;
  schema0005Applied: boolean;
  onClose: () => void;
  onAppendShots: (
    episodePlanId: string,
    drafts: ForgeShotDraft[]
  ) => Promise<void>;
  onApplyPlatformRouting: (
    updatesByShotId: Record<string, string>
  ) => Promise<void>;
  onOpenByokVault: () => void;
  onOpenShotDialect: (shotId: string, platform?: OdinPlatformSlug) => void;
  onSplitShot?: (shotId: string) => Promise<void>;
  onPatchShot?: (shotId: string, patch: Partial<ForgeShotCard>) => Promise<void>;
  onCleanGlobalLookClimax?: (lensAssetId: string) => Promise<void>;
  onCleanCharacterNegatives?: (shotId: string) => Promise<void>;
  onJumpToShotKeyframe?: (shotId: string) => void;
  seriesGenres?: ReadonlyArray<string>;
  activeRunes?: OdinKnowledgeRune[];
  seriesRunes?: OdinKnowledgeRune[];
  makerRunes?: OdinKnowledgeRune[];
  globalRunes?: OdinKnowledgeRune[];
  quarantinedRunes?: OdinKnowledgeRune[];
  auditLog?: OdinDirectoryAuditEntry[];
  schema0016Applied?: boolean;
  initialOdinTab?: 'counsel' | 'director_audit' | 'research_learn' | 'directory_runes';
  displayMode?: OdinDockDisplayMode;
  onToggleDockMode?: () => void;
  takes?: ForgeShotTake[];
  finishingProfile?: ForgeFinishingProfile | null;
  makerLevel?: number;
  isCurator?: boolean;
  counselFocus?: OdinCounselFocusTarget | null;
  onClearCounselFocus?: () => void;
  onSelectCounselShot?: (shotId: string | null) => void;
  onExecuteCounselAction?: (
    action: OdinCounselWorkspaceAction
  ) => Promise<OdinCounselActionExecutionResult>;
  onRefreshDirectory?: () => Promise<void>;
  onRuneLearned?: () => void;
  motionBlueprints?: OdinMotionBlueprint[];
  matchedShotDna?: OdinShotDnaEntry[];
  onApplyMotionBlueprint?: (
    shotId: string,
    blueprintSlug: string,
    tempo?: ForgeTempoPacing
  ) => Promise<void> | void;
}

export interface OdinDialectInspectorModalProps {
  isOpen: boolean;
  seriesId: string;
  seriesSlug: string;
  creatorHandle: string;
  shot: ForgeShotCard | null;
  initialPlatform?: OdinPlatformSlug;
  worldAssets: ForgeWorldAsset[];
  activeRunes?: OdinKnowledgeRune[];
  seriesGenres?: ReadonlyArray<string>;
  motionBlueprints?: OdinMotionBlueprint[];
  matchedShotDna?: OdinShotDnaEntry[];
  onClose: () => void;
  onAdoptTargetModel: (targetModelLabel: string) => void;
  onUpdateShotPrompt: (positivePrompt: string, negativePrompt: string) => void;
  onLogLaunchpadTake: (packet: OdinDialectPacket) => Promise<void>;
}

export interface ShotPlatformBridgeBarProps {
  shot: ForgeShotCard;
  seriesSlug: string;
  creatorHandle: string;
  characters: ForgeWorldAsset[];
  location: ForgeWorldAsset | null;
  lensLut: ForgeWorldAsset | null;
  takesForShot: ForgeShotTake[];
  onAdoptTargetModel: (targetModelLabel: string) => void;
  onOpenDialectInspector: (platform?: OdinPlatformSlug) => void;
  onQuickLogLaunchpadTake: (packet: OdinDialectPacket) => Promise<void>;
  onOpenTakeBin: () => void;
}

export interface ShotTakeBinDrawerProps {
  isOpen: boolean;
  seriesId: string;
  seriesSlug: string;
  creatorHandle: string;
  shot: ForgeShotCard | null;
  episodePlan: ForgeEpisodePlan | null;
  worldAssets: ForgeWorldAsset[];
  takes: ForgeShotTake[];
  canUseAdvancedForge: boolean;
  isCurator?: boolean;
  onClose: () => void;
  onTakesUpdated: (nextTakesForSeries: ForgeShotTake[]) => void;
  onOpenByokVault: () => void;
  activeRunes?: OdinKnowledgeRune[];
  seriesGenres?: ReadonlyArray<string>;
  onPatchShot?: (shotId: string, patch: Partial<ForgeShotCard>) => Promise<void> | void;
  onRuneLearned?: (autopsy: OdinTakeAutopsyResult) => void;
  onOpenOdinDirectory?: () => void;
  onAskOdin?: (focus: OdinCounselFocusTarget) => void;
  initialSurgicalEditPrefill?: {
    takeId: string;
    instruction: string;
    nonce: number;
  } | null;
  autoPruneTakes?: boolean;
  onToggleAutoPruneTakes?: (enabled: boolean) => Promise<void> | void;
  onSingleTakeReplacedOrSynced?: (
    take: ForgeShotTake,
    prunedTakeIds?: string[]
  ) => void;
}

export interface ByokProviderVaultModalProps {
  isOpen: boolean;
  isCurator?: boolean;
  onClose: () => void;
  onVaultChanged?: () => void;
}
