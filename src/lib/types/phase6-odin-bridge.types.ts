import type { AspectRatio, VideoProvider } from '@/lib/types/database.types';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';

export type OdinPlatformSlug =
  | 'kling'
  | 'higgsfield'
  | 'veo'
  | 'runway'
  | 'luma'
  | 'comfyui'
  | 'elevenlabs';

export type ByokProviderSlug =
  | 'gemini_veo'
  | 'higgsfield'
  | 'fal_ai'
  | 'runway'
  | 'openrouter'
  | 'openai';

export type GeminiVideoResolution = '360p' | '720p' | '1080p';

export type OdinExecutionMode = 'launchpad' | 'byok_api' | 'manual_embed';

export type OdinTakeStatus =
  | 'awaiting_external'
  | 'queued'
  | 'rendering'
  | 'succeeded'
  | 'failed';

export type OdinDirectiveMode =
  | 'scene_expansion'
  | 'platform_routing'
  | 'continuity_audit'
  | 'dialect_compile';

export type OdinEngineSource = 'heuristic' | 'gemini_server' | 'byok_llm';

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
}

export type OdinContinuitySeverity = 'high' | 'medium' | 'tip';

export type OdinContinuityCategory =
  | 'wardrobe'
  | 'seed_lock'
  | 'match_cut'
  | 'aspect_ratio'
  | 'dialogue_audio'
  | 'camera_axis';

export interface OdinContinuityIssue {
  id: string;
  severity: OdinContinuitySeverity;
  shotNumber?: number;
  episodeNumber?: number;
  category: OdinContinuityCategory;
  title: string;
  fixSuggestion: string;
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
  created_at: string;
  updated_at: string;
}

export type ByokStorageMode = 'device_only' | 'encrypted_cloud';

export interface ByokConnectionRecord {
  id?: string;
  provider: ByokProviderSlug;
  storage_mode: ByokStorageMode;
  key_hint: string;
  is_active: boolean;
  last_verified_at: string | null;
  updated_at: string;
}

export interface DeviceByokEntry {
  provider: ByokProviderSlug;
  apiKey: string;
  sessionOnly: boolean;
  keyHint: string;
  updatedAt: string;
}

export interface RenderSubmitPayload {
  seriesId: string;
  shotCardId: string;
  episodePlanId?: string | null;
  platformSlug: OdinPlatformSlug;
  byokProvider: ByokProviderSlug;
  compiledPrompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  resolution?: GeminiVideoResolution;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
  dialectPayload?: Record<string, string>;
}

export interface RenderStatusPayload {
  seriesId: string;
  takeId: string;
  byokProvider: ByokProviderSlug;
  providerJobId?: string | null;
  interactionId?: string | null;
  providerStatusUrl?: string | null;
  platformSlug: OdinPlatformSlug;
}

export interface GeminiRenderMediaFields {
  requiresMediaProxy?: boolean;
  inlineVideoBase64?: string | null;
  inlineVideoMimeType?: string | null;
  interactionId?: string | null;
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
}

export interface OdinDialectInspectorModalProps {
  isOpen: boolean;
  seriesId: string;
  seriesSlug: string;
  creatorHandle: string;
  shot: ForgeShotCard | null;
  initialPlatform?: OdinPlatformSlug;
  worldAssets: ForgeWorldAsset[];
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
}

export interface ByokProviderVaultModalProps {
  isOpen: boolean;
  isCurator?: boolean;
  onClose: () => void;
  onVaultChanged?: () => void;
}
