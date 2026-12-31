import type {
  OdinKnowledgeRune,
  OdinTakeAutopsyResult,
} from '@/lib/forge/odin-directory-guardrails';
import type { AspectRatio } from '@/lib/types/database.types';
import type { MakerToolkitItem } from '@/lib/types/phase4-bounties-maker.types';
import type {
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeShotTake,
  OdinDialectPacket,
  OdinPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';
import type { OdinCounselFocusTarget } from '@/lib/types/phase21-odin-counsel.types';

export type ForgeTopMode = 'projects' | 'desk' | 'armory' | 'bifrost' | 'spark';

export type ForgeTopBarMode = 'projects' | 'desk' | 'armory' | 'bifrost';

export type ForgeRoomSlug = 'arc' | 'world' | 'shots' | 'finish' | 'publish';

export type ShotInspectorMicroTab = 'prompt_cast' | 'frame_dialect' | 'takes';

export type ToolkitCategoryFilter =
  | 'all'
  | 'video'
  | 'image_lora'
  | 'voice_sfx'
  | 'presets';

export interface ForgeDeskSessionState {
  lastMode: ForgeTopMode;
  lastSeriesId: string | null;
  lastEpisodePlanId: string | null;
  lastRoom: ForgeRoomSlug;
  lastShotId: string | null;
  updatedAt: string;
}

export interface ToolkitStampPayload {
  label: string;
  promptSnippet: string;
  toolSlug?: string;
  category: string;
}

export interface ForgeTopCommandBarProps {
  activeMode: ForgeTopMode;
  onModeChange: (mode: ForgeTopMode) => void;
  sparkOpen?: boolean;
  onToggleSpark?: () => void;
  onOpenOdin: () => void;
  odinContinuityScore?: number | null;
  odinActiveRuneCount?: number;
  toolkitCount?: number;
  armoryCount?: number;
  projectCount?: number;
  bifrostActiveCount?: number;
}

export interface QuickSparkLabProps {
  mode: 'inline' | 'drawer';
  isOpen?: boolean;
  onClose?: () => void;
  isAuthenticated: boolean;
  creatorHandle?: string | null;
  onSavedToToolkit?: (item: MakerToolkitItem) => void;
  onPromoteSparkToSeries?: (draft: {
    title: string;
    aspectRatio: AspectRatio;
    visualPrompt: string;
    targetModel: string;
    seedUsed: string;
    negativePrompt: string;
  }) => Promise<void>;
}

export interface ForgeToolkitRackProps {
  view?: 'armory' | 'bifrost';
  initialItems: MakerToolkitItem[];
  autoDetectedTools: MakerToolkitItem[];
  schema0004Applied: boolean;
  isAuthenticated: boolean;
  makerLevel: number;
  isCurator: boolean;
  creatorHandle?: string | null;
  activeShotLabel?: string | null;
  onStampPreset: (payload: ToolkitStampPayload) => void;
  onItemsChange?: (items: MakerToolkitItem[]) => void;
  onActiveCountChange?: (count: number) => void;
}

export interface ToolkitStampDockProps {
  isOpen: boolean;
  onClose: () => void;
  activeShotLabel: string;
  items: MakerToolkitItem[];
  onStamp: (payload: ToolkitStampPayload) => void;
  onOpenFullToolkit?: () => void;
}

export interface AtelierFilmstripBarProps {
  shots: ForgeShotCard[];
  selectedShotId: string | null;
  takesByShotId?: Record<string, ForgeShotTake[]>;
  maxShots?: number | null;
  onSelectShot: (shotId: string) => void;
  onToggleMatchCut: (shotIndex: number) => void;
  onAddShot: () => void;
}

export interface FocusedShotInspectorProps {
  shot: ForgeShotCard;
  shotIndex: number;
  totalShots: number;
  previousShot: ForgeShotCard | null;
  worldAssets: ForgeWorldAsset[];
  takes: ForgeShotTake[];
  blockingShapesCount: number;
  seriesId?: string;
  seriesSlug?: string;
  creatorHandle?: string;
  episodePlanId?: string | null;
  autoPruneTakes?: boolean;
  onToggleAutoPruneTakes?: (enabled: boolean) => Promise<void> | void;
  onTakeVaultMutated?: (updatedTake: ForgeShotTake, prunedTakeIds?: string[]) => void;
  canUseAdvancedForge: boolean;
  isAtGuidedLimit?: boolean;
  activeMicroTab: ShotInspectorMicroTab;
  onMicroTabChange: (tab: ShotInspectorMicroTab) => void;
  onUpdateShot: (shotId: string, patch: Partial<ForgeShotCard>) => void;
  onMoveShot: (shotIndex: number, direction: -1 | 1) => void;
  onDuplicateShot: (shotId: string) => void;
  onDeleteShot: (shotId: string) => void;
  onToggleMatchCut: (shotIndex: number) => void;
  onOpenToolkitDock: (shotId: string) => void;
  onOpenKeyframeCanvas?: (shotId: string) => void;
  onOpenShotDialect?: (shotId: string, platform?: OdinPlatformSlug) => void;
  onOpenShotTakeBin?: (shotId: string) => void;
  onOpenByokVault?: () => void;
  onQuickLogLaunchpadTake?: (
    shotId: string,
    packet: OdinDialectPacket
  ) => Promise<void>;
  onCrownWinningTake?: (shotId: string, take: ForgeShotTake) => Promise<void>;
  onSplitShot?: (shotId: string) => void;
  onFirstFrameGenerated?: (shotId: string, imageUrl: string) => void;
  activeRunes?: OdinKnowledgeRune[];
  seriesGenres?: ReadonlyArray<string>;
  onRuneLearned?: (autopsy: OdinTakeAutopsyResult) => void;
  onOpenOdinDirectory?: () => void;
  onAskOdin?: (focus: OdinCounselFocusTarget) => void;
}
