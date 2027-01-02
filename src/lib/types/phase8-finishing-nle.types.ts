import type {
  OdinKnowledgeRune,
  OdinMediumTag,
} from '@/lib/forge/odin-directory-guardrails';
import type { EmbeddedCraftComparison } from '@/lib/types/database.types';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeShotTake,
  KeyframeMotionVectorV1,
  SequenceTopologyMode,
} from '@/lib/types/phase6-odin-bridge.types';

export type CanvasVectorKind =
  | 'camera_arrow'
  | 'subject_box'
  | 'inpaint_mask'
  | 'eyeline_axis';

export interface CanvasVectorShape {
  id: string;
  kind: CanvasVectorKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  colorHex: '#C84B31' | '#3B6E5C' | '#FAF9F6';
}

export type CanvasFramingGuide =
  | 'thirds'
  | 'anamorphic_safe'
  | 'center_crosshair'
  | 'golden_spiral';

export type FinishingFps = 24 | 25 | 30;

export type LookPresetSlug =
  | 'kodak_2383_print'
  | 'anamorphic_teal_warm'
  | 'archival_16mm_doc'
  | 'bleach_bypass_noir'
  | 'naturalist_65mm'
  | 'anime_cel_broadcast'
  | 'ova_90s_cel'
  | 'shonen_impact_mono'
  | 'shonen_impact_contrast'
  | 'cozy_watercolor_anime'
  | 'woodblock_gouache_25d'
  | 'graphic_novel_chiaroscuro'
  | 'imax_70mm_desert'
  | 'fincher_cold_amber'
  | 'wkw_step_print_neon'
  | 'cyberpunk_rain_halation'
  | 'swiss_commercial_macro'
  | 'lean_muted_adult_cel'
  | 'vintage_rubberhose_ink_comic'
  | 'vintage_arena_color_pop'
  | 'monochrome_manga_impact';

export interface SilenceGateWindow {
  id: string;
  startSec: number;
  endSec: number;
  fadeMs: number;
  label: string;
}

export interface ImpactFlashMarker {
  id: string;
  atSec: number;
  durationFrames: 2 | 3;
  contrastMode: 'bw_high_contrast' | 'inverted_ink';
  label: string;
}

export type SpotFoleyPresetSlug =
  | 'blink_pop'
  | 'dry_cough'
  | 'boxing_bell'
  | 'sub_punch_crack'
  | 'custom_url';

export interface SpotFoleyCue {
  id: string;
  preset: SpotFoleyPresetSlug;
  atSec: number;
  gainDb: number;
  customUrl?: string | null;
  label: string;
}

export type FinishingAudioPolicy =
  | 'preserve_native'
  | 'foley_score_only'
  | 'mute_bed_under_gates';

export interface LutGradeParameters {
  contrast: number;
  warmth: number;
  saturation: number;
  halation: number;
  grain: number;
}

export type RoomTonePresetSlug =
  | 'none'
  | 'cinema_room_air'
  | 'rain_on_glass'
  | 'orbital_hull_hum'
  | 'analog_projector_16mm'
  | 'custom_url';

export type ShotTransitionKind =
  | 'hard_cut'
  | 'match_cut'
  | 'cross_dissolve'
  | 'dip_to_espresso';

export interface ShotEditDecision {
  shotCardId: string;
  trimInSeconds: number;
  trimOutSeconds: number;
  jlAudioOffsetSeconds: number;
  transition: ShotTransitionKind;
  canvasAnnotations: CanvasVectorShape[];
}

export interface ForgeFinishingProfile {
  id: string;
  series_id: string;
  episode_plan_id: string;
  fps: FinishingFps;
  look_preset_slug: LookPresetSlug;
  lut_parameters: LutGradeParameters;
  room_tone_preset: RoomTonePresetSlug;
  room_tone_url: string | null;
  leitmotif_notes: string;
  music_track_url?: string | null;
  music_title?: string | null;
  music_volume_db?: number;
  music_auto_duck?: boolean;
  music_interaction_id?: string | null;
  sequence_topology_mode?: SequenceTopologyMode;
  silence_windows_json?: SilenceGateWindow[];
  impact_flash_markers_json?: ImpactFlashMarker[];
  spot_foley_cues_json?: SpotFoleyCue[];
  audio_policy?: FinishingAudioPolicy;
  static_paper_texture_enabled?: boolean;
  shot_edit_decisions: Record<string, ShotEditDecision>;
  created_at: string;
  updated_at: string;
}

export const CRAFT_MODIFICATION_CATEGORIES = [
  'Inpainting & Cleanup',
  'Relighting & Color Grade',
  'Compositing & VFX',
  'Manual Overpaint',
  'Typography & Set Extension',
] as const;

export type CraftModificationCategory =
  (typeof CRAFT_MODIFICATION_CATEGORIES)[number];

export interface SeriesCraftComparison extends EmbeddedCraftComparison {
  series_id: string;
  sort_order: number;
  created_at: string;
}

export interface CraftComparisonCreatePayload {
  seriesId: string;
  episodeNumber: number;
  shotNumber: number | null;
  title: string;
  rawGenImageUrl: string;
  craftedFinalImageUrl: string;
  craftCategories: CraftModificationCategory[];
  humanDeltaNote: string;
  manualMinutesLogged: number;
  modelUsed: string;
}

export type NleExportFormat = 'otio' | 'fcpxml_xmeml' | 'cmx3600_edl';

export interface NleExportArtifact {
  filename: string;
  mimeType: string;
  content: string;
  clipCount: number;
  totalDurationSeconds: number;
  totalFrames: number;
}

export interface KeyframeCanvasModalProps {
  isOpen: boolean;
  onClose: () => void;
  shot: ForgeShotCard | null;
  initialShapes: CanvasVectorShape[];
  onApplyBlockingToShot: (params: {
    shotId: string;
    shapes: CanvasVectorShape[];
    spatialDirective: string;
    appendToPrompt: boolean;
  }) => void;
  seriesId?: string;
  characters?: ForgeWorldAsset[];
  initialMotionVectors?: KeyframeMotionVectorV1[];
  initialCanvasLayerMode?: 'blocking' | 'motion_vectors' | 'repair_mask';
  maskTargetTake?: ForgeShotTake | null;
  onApplyMotionVectors?: (params: {
    shotId: string;
    vectors: KeyframeMotionVectorV1[];
    trajectoryDirective: string;
  }) => void;
  onMaskInpaintCreated?: (params: {
    shotId: string;
    maskR2Key: string;
    newTake?: ForgeShotTake | null;
    notice?: string;
  }) => void;
}

export interface FinishingTimelineRoomProps {
  seriesId: string;
  seriesTitle: string;
  seriesSlug: string;
  episodePlan: ForgeEpisodePlan | null;
  shots: ForgeShotCard[];
  takesByShotId: Record<string, ForgeShotTake[]>;
  finishingProfile: ForgeFinishingProfile;
  canExportNle: boolean;
  isCurator?: boolean;
  isSavingProfile?: boolean;
  onUpdateProfile: (nextProfile: ForgeFinishingProfile) => void;
  onPersistProfile: (nextProfile: ForgeFinishingProfile) => Promise<void>;
  onOpenShotKeyframeCanvas?: (shotId: string) => void;
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
  mediumTag?: OdinMediumTag;
}

export interface CraftComparisonSliderProps {
  comparison: SeriesCraftComparison | EmbeddedCraftComparison;
  initialPosition?: number;
  compact?: boolean;
}

export interface CraftProofManagerProps {
  seriesId: string;
  episodesCount: number;
  activeEpisodeNumber: number;
  shots: ForgeShotCard[];
  comparisons: SeriesCraftComparison[];
  canManageCraftProof: boolean;
  isCurator?: boolean;
  currentXp?: number;
  onComparisonsChange: (next: SeriesCraftComparison[]) => void;
}

export interface ShotSequencerRoomPhase8Extension {
  editDecisionsByShotId?: Record<string, ShotEditDecision>;
  onOpenKeyframeCanvas?: (shotId: string) => void;
}
