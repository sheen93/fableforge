/**
 * Pure, zero-dependency, client+server safe Phase 21 module:
 * Dynamic FableForge Live Capability Manifest for Odin Counsel.
 * Introspects live catalog arrays so Odin's awareness grows automatically
 * whenever new Armory styles, LUT grades, voices, OST presets, engines,
 * or Motion Blueprints are added to the platform.
 * ZERO node:* or server-only imports.
 */
import { BUILTIN_ARMORY_STYLE_GALLERY } from '@/lib/forge/armory-style-gallery';
import { BIFROST_ENGINE_CATALOG } from '@/lib/forge/bifrost-engines';
import { FINISHING_LOOK_PRESETS } from '@/lib/forge/finishing-look-engine';
import {
  ODIN_OST_PRESETS,
  ODIN_PREBUILT_VOICES,
} from '@/lib/forge/odin-audio-studio';
import {
  BUILTIN_ODIN_MOTION_BLUEPRINTS,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';

export interface FableForgeCapabilityCounts {
  armoryStyles: number;
  finishingLuts: number;
  ttsVoices: number;
  lyriaOstPresets: number;
  bifrostEngines: number;
  motionBlueprints: number;
}

export interface FableForgeLiveCapabilityManifest {
  counts: FableForgeCapabilityCounts;
  rooms: ReadonlyArray<{ slug: string; label: string; summary: string }>;
  protocols: ReadonlyArray<string>;
  armoryStyleIds: ReadonlyArray<string>;
  finishingLookSlugs: ReadonlyArray<string>;
  voiceNames: ReadonlyArray<string>;
  ostPresetIds: ReadonlyArray<string>;
  engineSlugs: ReadonlyArray<string>;
  motionBlueprintSlugs: ReadonlyArray<string>;
  summaryLine: string;
}

const FORGE_ROOMS: ReadonlyArray<{
  slug: string;
  label: string;
  summary: string;
}> = [
  {
    slug: 'arc',
    label: 'Arc',
    summary: 'Season Beat Board, episode plans, Kishotenketsu pacing, script breakdown.',
  },
  {
    slug: 'world',
    label: 'World',
    summary:
      'Character sheets, wardrobe state variants, 10 ⚡ 3-panel 2D @Element Stylizer, anatomy tiers, beat-role VFX rules, locations, lens/LUT locks, voice lock.',
  },
  {
    slug: 'shots',
    label: 'Shots',
    summary:
      '35mm filmstrip sequencer, 4-mode Sequence Topology Compiler, 10 extreme action angles, 8 beat-role VFX envelopes, Start+End keyframes, Motion Blueprints, dialect bridge, Take Bin & surgical edits.',
  },
  {
    slug: 'finish',
    label: 'Finish',
    summary: `Multi-track timeline, Sequence Master Spine single-V1 mode, J/L-cuts, ${FINISHING_LOOK_PRESETS.length} optical LUT grades, Graphic Soundstage (15ms silence drops, 2-frame B&W impact flashes, spot-Foley cues, 3-way audio policy, static dry-brush paper), A3 Lyria OST & auto-ducking, OTIO/FCPXML/EDL & Cloud FFmpeg export.`,
  },
  {
    slug: 'publish',
    label: 'Publish',
    summary: 'Show Bible compiler, Storyboard Pilot publisher, USCO & EU AI Act Art. 50 provenance certificate.',
  },
];

const PLATFORM_PROTOCOLS: ReadonlyArray<string> = [
  'Zero-Video-Storage external embeds (YouTube, Vimeo, Bunny Stream)',
  'Dual-rail BYOK ($0 markup) & Managed Spark Credits atomic hold/settle/release saga',
  '5-Gate Odin Rune Guardrails (Gate 1 quarantine, Gate 2 DSL/SSRF, Gate 3 10/10 golden eval, Gate 4 scope lifecycle, Gate 5 SHA-256)',
  'Two-Call Quarantined Tool Execution (web_docs, python_math, multimodal_sight -> zero-tool JSON synthesis)',
  'Explicit Consent Muninn pgvector Memory (ask_every_time default, auto_with_undo, off)',
];

export function buildFableForgeLiveCapabilityManifest(overrides?: {
  extraMotionBlueprints?: ReadonlyArray<OdinMotionBlueprint>;
}): FableForgeLiveCapabilityManifest {
  const mergedBlueprintSlugs = new Set<string>();
  for (const bp of BUILTIN_ODIN_MOTION_BLUEPRINTS) {
    mergedBlueprintSlugs.add(bp.slug);
  }
  for (const bp of overrides?.extraMotionBlueprints ?? []) {
    if (bp.slug?.trim()) {
      mergedBlueprintSlugs.add(bp.slug.trim());
    }
  }

  const armoryStyleIds = BUILTIN_ARMORY_STYLE_GALLERY.map((item) => item.id);
  const finishingLookSlugs = FINISHING_LOOK_PRESETS.map((item) => item.slug);
  const voiceNames = ODIN_PREBUILT_VOICES.map((item) => item.name);
  const ostPresetIds = ODIN_OST_PRESETS.map((item) => item.id);
  const engineSlugs = BIFROST_ENGINE_CATALOG.map((item) => item.platform);
  const motionBlueprintSlugs = Array.from(mergedBlueprintSlugs);

  const counts: FableForgeCapabilityCounts = {
    armoryStyles: armoryStyleIds.length,
    finishingLuts: finishingLookSlugs.length,
    ttsVoices: voiceNames.length,
    lyriaOstPresets: ostPresetIds.length,
    bifrostEngines: engineSlugs.length,
    motionBlueprints: motionBlueprintSlugs.length,
  };

  const summaryLine =
    `FableForge Live Capabilities: ${FORGE_ROOMS.length} Forge Rooms | ` +
    `${counts.armoryStyles} Armory Styles | ` +
    `${counts.finishingLuts} Optical LUT Grades | ` +
    `${counts.ttsVoices} Character TTS Voices | ` +
    `${counts.lyriaOstPresets} Lyria OST Presets | ` +
    `${counts.bifrostEngines} Bifrost Video Engines | ` +
    `${counts.motionBlueprints} Motion Blueprints.`;

  return {
    counts,
    rooms: FORGE_ROOMS,
    protocols: PLATFORM_PROTOCOLS,
    armoryStyleIds,
    finishingLookSlugs,
    voiceNames,
    ostPresetIds,
    engineSlugs,
    motionBlueprintSlugs,
    summaryLine,
  };
}

export function formatCapabilityManifestForPrompt(
  manifest: FableForgeLiveCapabilityManifest
): string {
  const lines = [
    manifest.summaryLine,
    `Rooms: ${manifest.rooms.map((r) => `${r.label} (${r.summary})`).join(' | ')}`,
    `Finishing LUT Slugs: ${manifest.finishingLookSlugs.join(', ')}`,
    `TTS Voices: ${manifest.voiceNames.join(', ')}`,
    `Lyria OST Presets: ${manifest.ostPresetIds.join(', ')}`,
    `Bifrost Video Engines: ${manifest.engineSlugs.join(', ')}`,
    `Motion Blueprints (sample/builtin): ${manifest.motionBlueprintSlugs.slice(0, 24).join(', ')}`,
  ];
  return lines.join('\n');
}
