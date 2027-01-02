import type { ForgeCapabilities } from '@/lib/constants/classes';
import type {
  AspectRatio,
  Episode,
  ShowBible,
} from '@/lib/types/database.types';
import type { CanonCharacterSeedLock } from '@/lib/types/phase4-bounties-maker.types';
import type {
  DrivingMotionSource,
  EconomyTierOverride,
  ForgeShotTake,
  KeyframeMotionVectorV1,
} from '@/lib/types/phase6-odin-bridge.types';

export type ForgeAssetType =
  | 'character'
  | 'location'
  | 'prop'
  | 'lens_lut'
  | 'sound_motif';

export interface ForgeStateVariant {
  id: string;
  label: string;
  episodeRange: string;
  promptDelta: string;
  referenceImageUrl?: string;
}

export interface ForgeCameraLutRules {
  lensStock?: string;
  filmGrain?: string;
  lightingPalette?: string;
  colorLut?: string;
  aspectGuidance?: string;
}

export interface CharacterReferenceSheet {
  frontImageUrl?: string;
  threeQuarterImageUrl?: string;
  expressionSheetUrl?: string;
  referenceClipUrl?: string;
  elementVoiceId?: string;
}

export interface CharacterVoiceProfile {
  voiceName?: string;
  customVoiceId?: string;
  actingStyleCue?: string;
  sampleAudioUrl?: string;
}

export type ForgeDialogueAudioMode =
  | 'native_video'
  | 'tts_overlay_keep_sfx'
  | 'tts_replace_audio';

export type ForgeTempoPacing =
  | 'snappy_sakuga'
  | 'balanced'
  | 'measured_cinema'
  | 'slow_burn';

export type ForgeReferenceBindingMode =
  | 'stylized_element_sheet'
  | 'decoupled_image_tag'
  | 'text_only';

export type ForgeBeatRole =
  | 'standard'
  | 'anticipation_coil'
  | 'impact_apex'
  | 'recoil_followthrough'
  | 'comic_hold'
  | 'elastic_snapback'
  | 'quiet_breath'
  | 'transition_wipe';

export type ExtremeActionAngleSlug =
  | 'fist_macro_lens_punch'
  | 'under_chin_uppercut_wormseye'
  | 'over_fist_cross_counter'
  | 'birdseye_canvas_knockdown'
  | 'dutch_corner_ropes_recoil'
  | 'split_focus_glove_eye_staredown'
  | 'heel_pivot_floorboard_macro'
  | 'whip_collar_clinch_ots'
  | 'silhouette_bell_backlight_wide'
  | 'rubberhose_noodle_windup_arc';

export interface CharacterAnatomyTiers {
  head?: string;
  upperTorso?: string;
  fullBody?: string;
}

export interface BeatVfxRoleRule {
  suppressTokens?: string[];
  allowTokens?: string[];
  directive?: string;
}

export type BeatVfxRulesMap = Partial<Record<ForgeBeatRole, BeatVfxRoleRule>>;

export interface ForgeWorldAsset {
  id: string;
  series_id: string;
  creator_id: string;
  asset_type: ForgeAssetType;
  name: string;
  role_tag: string;
  visual_prompt: string;
  negative_prompt: string;
  seed_lock: string | null;
  model_checkpoint: string | null;
  lora_hash: string | null;
  voice_profile: string | null;
  voice_profile_json?: CharacterVoiceProfile;
  reference_image_url: string | null;
  reference_sheet_json?: CharacterReferenceSheet;
  raw_source_photo_url?: string | null;
  stylized_turnaround_url?: string | null;
  element_sheet_urls?: string[];
  reference_binding_mode?: ForgeReferenceBindingMode;
  anatomy_tiers_json?: CharacterAnatomyTiers;
  beat_vfx_rules_json?: BeatVfxRulesMap;
  state_variants: ForgeStateVariant[];
  camera_lut_rules: ForgeCameraLutRules;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export type ForgeEpisodeStatus =
  | 'concept'
  | 'scripted'
  | 'boarding'
  | 'rendering'
  | 'published';

export interface ForgeEpisodePlan {
  id: string;
  series_id: string;
  linked_episode_id: string | null;
  season_number: number;
  episode_number: number;
  title: string;
  status: ForgeEpisodeStatus;
  logline_beat: string;
  a_plot_beat: string;
  b_plot_beat: string;
  cliffhanger_hook: string;
  continuity_notes: string;
  script_markdown: string;
  target_duration_seconds: number;
  target_aspect_ratio: AspectRatio;
  auto_prune_takes?: boolean;
  created_at: string;
  updated_at: string;
}

export type ForgeShotType =
  | 'establishing'
  | 'wide'
  | 'medium'
  | 'two_shot'
  | 'medium_close_up'
  | 'close_up'
  | 'extreme_close_up'
  | 'insert'
  | 'over_shoulder'
  | 'pov';

export type ForgeCameraMotion =
  | 'static'
  | 'slow_push_in'
  | 'pull_back'
  | 'pan_left'
  | 'pan_right'
  | 'tracking_dolly'
  | 'handheld'
  | 'crane_up'
  | 'whip_pan';

export type ForgeRenderStatus = 'planned' | 'keyframed' | 'rendered' | 'locked';

export type ForgeDialogueDeliveryMode =
  | 'lip_sync'
  | 'telepathy_closed_mouth'
  | 'offscreen_vo';

export type ForgePromptDensityMode = 'auto' | 'full_t2v' | 'compact_i2v';

export interface StrippedNegativeClause {
  clause: string;
  sourceCharacterId?: string | null;
  sourceCharacterName: string;
  collidedWithCharacterName: string;
}

export interface ForgeShotCard {
  id: string;
  episode_plan_id: string;
  series_id: string;
  shot_number: number;
  scene_slugline: string;
  shot_type: ForgeShotType;
  camera_motion: ForgeCameraMotion;
  aspect_ratio: AspectRatio;
  duration_seconds: number;
  target_model: string;
  visual_prompt: string;
  negative_prompt: string;
  seed_used: string | null;
  sampler_cfg: string | null;
  dialogue_line: string;
  speaker_name: string;
  sfx_ambient_note: string;
  override_dialogue_audio_url?: string | null;
  dialogue_audio_mode?: ForgeDialogueAudioMode;
  first_frame_url: string | null;
  last_frame_url: string | null;
  links_from_prev_end_frame: boolean;
  character_asset_ids: string[];
  wardrobe_variant_label: string | null;
  character_state_map?: Record<string, string>;
  dialogue_delivery_mode?: ForgeDialogueDeliveryMode;
  prompt_density_mode?: ForgePromptDensityMode;
  motion_blueprint_slug?: string | null;
  tempo_pacing?: ForgeTempoPacing;
  beat_role?: ForgeBeatRole;
  cut_rhythm_seconds?: number | null;
  extreme_angle_preset?: ExtremeActionAngleSlug | string | null;
  lock_snapback_end_frame?: boolean;
  location_asset_id: string | null;
  lens_asset_id: string | null;
  human_craft_note: string;
  render_status: ForgeRenderStatus;
  driving_motion_r2_key?: string | null;
  driving_motion_source?: DrivingMotionSource | null;
  keyframe_vectors_json?: KeyframeMotionVectorV1[];
  economy_tier_override?: EconomyTierOverride | null;
  created_at: string;
  updated_at: string;
}

export type ForgeShotDraft = Omit<
  ForgeShotCard,
  'id' | 'episode_plan_id' | 'series_id' | 'created_at' | 'updated_at'
>;

export interface ForgeWorkspaceSnapshot {
  seriesId: string;
  schema0005Applied: boolean;
  worldAssets: ForgeWorldAsset[];
  episodePlans: ForgeEpisodePlan[];
  shotCards: ForgeShotCard[];
  takes?: ForgeShotTake[];
  r2VaultConfigured?: boolean;
  existingShowBible: ShowBible | null;
  publishedEpisodes: Episode[];
  capabilities: ForgeCapabilities;
}

export interface ForgeCompileSummary {
  generationStackCount: number;
  characterSheetCount: number;
  promptLedgerCount: number;
  episodeBeatCount: number;
  worldLoreLineCount: number;
  humanCraftNotesCount: number;
  estimatedCraftHours: number;
  uscoReady: boolean;
}

export interface BountyWorldKitHandoff {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  requiredAspectRatio: AspectRatio;
  worldRulesMarkdown: string;
  promptBriefSuggestion: string;
  lockedCharacterSeeds: CanonCharacterSeedLock[];
  exportedAt: string;
}

export type ForgeWorldAssetDraftInput = Omit<
  ForgeWorldAsset,
  'id' | 'series_id' | 'creator_id' | 'created_at' | 'updated_at'
>;

export type ForgeEpisodePlanUpsertInput = Omit<
  ForgeEpisodePlan,
  'created_at' | 'updated_at'
>;

export interface SeasonBeatBoardProps {
  seriesId: string;
  defaultAspectRatio: AspectRatio;
  episodePlans: ForgeEpisodePlan[];
  shotCards: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
  selectedEpisodePlanId: string | null;
  canUseAdvancedForge: boolean;
  busyAction: string | null;
  onSelectEpisodePlan: (episodePlanId: string) => void;
  onSaveEpisodePlan: (plan: ForgeEpisodePlanUpsertInput) => Promise<void>;
  onDeleteEpisodePlan: (episodePlanId: string) => Promise<void>;
  onSeedSeasonArc: (episodeCount: 6 | 10 | 12) => Promise<void>;
  onGenerateShotsFromScript: (
    episodePlanId: string,
    drafts: ForgeShotDraft[],
    replaceExisting: boolean
  ) => Promise<void>;
}

export interface WorldVaultPanelProps {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  defaultAspectRatio: AspectRatio;
  worldAssets: ForgeWorldAsset[];
  canUseAdvancedForge: boolean;
  canExportBountyKit: boolean;
  busyAction: string | null;
  onCreateWorldAsset: (input: ForgeWorldAssetDraftInput) => Promise<void>;
  onUpdateWorldAsset: (asset: ForgeWorldAsset) => Promise<void>;
  onDeleteWorldAsset: (assetId: string) => Promise<void>;
  onExportBountyKit: (selectedAssets: ForgeWorldAsset[]) => void;
}

export interface ShotSequencerRoomProps {
  seriesId: string;
  episodePlans: ForgeEpisodePlan[];
  selectedEpisodePlanId: string | null;
  shotCards: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
  canUseAdvancedForge: boolean;
  busyAction: string | null;
  onSelectEpisodePlan: (episodePlanId: string) => void;
  onSaveShotsForEpisode: (
    episodePlanId: string,
    nextShots: ForgeShotCard[]
  ) => Promise<void>;
  onOpenAnimatic: () => void;
}

export interface AnimaticPreviewModalProps {
  isOpen: boolean;
  episodePlan: ForgeEpisodePlan | null;
  shotCards: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
  takesByShotId?: Record<string, ForgeShotTake[]>;
  onClose: () => void;
}

export interface ForgeProductionWorkbenchProps {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  defaultAspectRatio: AspectRatio;
  creatorName: string;
  creatorHandle: string;
  initialShowBible: ShowBible | null;
  capabilities: ForgeCapabilities;
  isCurator: boolean;
  onClose: () => void;
  onShowBibleCompiled?: (updatedBible: ShowBible, uscoVerified: boolean) => void;
}
