import type { AspectRatio } from '@/lib/types/database.types';
import type { ForgeShotCard, ForgeWorldAsset } from '@/lib/types/phase5-episodic-forge.types';
import type { ShotTakeBinDrawerProps } from '@/lib/types/phase6-odin-bridge.types';

export interface ComfyEndpointValidationResult {
  valid: boolean;
  httpBaseUrl: string;
  wsBaseUrl: string;
  isLoopback: boolean;
  requiresCorsFlag: boolean;
  error?: string;
}

export interface ComfyGpuDeviceStat {
  name: string;
  type: string;
  index: number;
  vramTotalBytes: number;
  vramFreeBytes: number;
}

export interface ComfySystemStats {
  comfyVersion: string | null;
  devices: ComfyGpuDeviceStat[];
  primaryGpuName: string;
  vramFreeGb: number;
  vramTotalGb: number;
}

export interface ComfyNodeBindings {
  positiveNodeId: string | null;
  negativeNodeId: string | null;
  samplerNodeId: string | null;
  latentNodeId: string | null;
  checkpointNodeId: string | null;
  saveNodeId: string | null;
  isUiOnlyGraph: boolean;
  error?: string;
}

export type ComfyWorkflowKind =
  | 'txt2img_keyframe'
  | 'img2vid_motion'
  | 'custom_api_graph';

export interface ComfyWorkflowTemplate {
  id: string;
  name: string;
  workflow_kind: ComfyWorkflowKind;
  description: string;
  api_graph_json: Record<string, unknown>;
  node_bindings: ComfyNodeBindings;
  preferred_checkpoint: string | null;
  gpu_label: string | null;
  created_at: string;
  updated_at: string;
  isStarter?: boolean;
}

export type ComfyExecutionPhase =
  | 'idle'
  | 'connecting'
  | 'queued'
  | 'executing'
  | 'completed'
  | 'error'
  | 'interrupted';

export interface ComfyOutputArtifact {
  filename: string;
  subfolder: string;
  type: string;
  viewUrl: string;
  mediaKind: 'image' | 'video';
}

export interface ComfyLiveProgressState {
  phase: ComfyExecutionPhase;
  promptId: string | null;
  currentNodeId: string | null;
  currentNodeLabel: string | null;
  stepValue: number;
  stepMax: number;
  progressPct: number;
  message: string;
  outputs: ComfyOutputArtifact[];
  error: string | null;
}

export interface ComfyBridgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  seriesId?: string;
  seriesTitle?: string;
  activeShot?: ForgeShotCard | null;
  characters?: ForgeWorldAsset[];
  location?: ForgeWorldAsset | null;
  lensLut?: ForgeWorldAsset | null;
  defaultAspectRatio?: AspectRatio;
  canDispatchLocalGpu: boolean;
  onLogComfyTakeToShot?: (payload: {
    shotCardId: string;
    episodePlanId: string;
    compiledPrompt: string;
    workflowSha256: string;
    gpuName: string;
    seed: string;
    checkpointName: string | null;
    artifactSummary: string;
    previewMediaUrl?: string | null;
  }) => Promise<void>;
}

export interface ShotTakeBinDrawerExtendedProps extends ShotTakeBinDrawerProps {
  canDispatchLocalComfy?: boolean;
  onOpenComfyBridge?: () => void;
}

export interface EpisodeXRayCue {
  id: string;
  series_id: string;
  episode_id: string | null;
  episode_number: number;
  shot_number: number;
  start_seconds: number;
  end_seconds: number;
  scene_slugline: string;
  shot_type: string;
  camera_motion: string;
  tool_slug: string;
  model_label: string;
  prompt_summary: string;
  negative_prompt: string;
  seed_lock: string | null;
  character_names: string[];
  human_craft_note: string;
  provenance_hash: string | null;
}

export type XRayCueSource =
  | 'database_0007'
  | 'prompt_ledger_timed'
  | 'prompt_ledger_sliced';

export interface XRayEpisodeTimeline {
  episodeId: string | null;
  episodeNumber: number;
  cues: EpisodeXRayCue[];
  source: XRayCueSource;
  totalDurationSeconds: number;
}

export interface PlayerSeekCommand {
  seconds: number;
  nonce: number;
}

export interface XRayStageOverlayBarProps {
  seriesId: string;
  seriesSlug: string;
  creatorHandle: string;
  episodeTitle: string;
  episodeNumber: number;
  timeline: XRayEpisodeTimeline;
  playbackSeconds: number;
  isPlaying: boolean;
  activeCue: EpisodeXRayCue | null;
  onSeekToSeconds: (seconds: number) => void;
  onInspectShotInBible: (cue: EpisodeXRayCue) => void;
}
