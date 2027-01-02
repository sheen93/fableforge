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
  BUILTIN_ODIN_MOTION_RIGS,
  CODE_CANVAS_TEMPLATES,
  NIDAVELLIR_STUDIO_PASSES,
} from '@/lib/forge/nidavellir-contract';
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
  nidavellirPasses: number;
  codeCanvasTemplates: number;
  motionRigs: number;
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
  nidavellirPassTypes: ReadonlyArray<string>;
  codeCanvasTemplateSlugs: ReadonlyArray<string>;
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
      '35mm filmstrip sequencer, 5-mode Sequence Topology Compiler (incl. magi2_omni_edl), 5-Tier Economy Waterfall cost optimizer, $0 Code-Canvas motion plates, Keyframe Vector & RGBA Mask Canvas, webcam/stunt acting drives & motion rigs, 10 extreme action angles, 8 beat-role VFX envelopes, Start+End keyframes, Motion Blueprints, dialect bridge, Take Bin & Modal Nidavellir Studio Passes.',
  },
  {
    slug: 'finish',
    label: 'Finish',
    summary: `Multi-track timeline, Sequence Master Spine single-V1 mode, J/L-cuts, ${FINISHING_LOOK_PRESETS.length} optical LUT grades, Graphic Soundstage (15ms silence drops, 2-frame B&W impact flashes, spot-Foley cues, 3-way audio policy, static dry-brush paper), locked A1 voiceover WAV stems for MuseTalk 1.5 lip-sync, A3 Lyria OST & auto-ducking, OTIO/FCPXML/EDL & Cloud FFmpeg export.`,
  },
  {
    slug: 'publish',
    label: 'Publish',
    summary:
      'Show Bible compiler, Storyboard Pilot publisher, USCO & EU AI Act Art. 50 provenance certificate (documenting Code-Canvas plates, motion vectors, RGBA masks, acting drives, and lip-sync passes).',
  },
];

const PLATFORM_PROTOCOLS: ReadonlyArray<string> = [
  'Zero-Video-Storage external embeds (YouTube, Vimeo, Bunny Stream) + private Cloudflare R2 shot/mask/stem vault',
  'Twin-Rail 5-Tier Economy Waterfall (Tier 0 $0 Code-Canvas plates -> Tier 1 $0 2.5D Depth-Anything-V2-Base parallax -> Tier 2 Vertex Veo 3.1 Lite silent HD $0.03–$0.05/s / 360p scout $0.023/s -> Tier 3 Runware Wholesale Hub multi-shot & >3 @Element cast -> Tier 4 Modal T4/L40S post-passes)',
  'Nidavellir Serverless GPU Studio Passes (T4: MuseTalk 1.5 lip-sync, Real-CUGAN 2D/2.5D 4K, Depth-Anything-V2-Base 2.5D parallax; L40S: Wan 2.2 Animate-2 motion transfer, Wan 2.2 feathered RGBA masked inpaint, SeedVR2 cinema/3D 4K)',
  'Dual-rail BYOK ($0 markup incl. Runware, Vertex Veo, Groq, fal.ai) & Managed Spark Credits atomic hold/settle/release saga with free Groq/OpenRouter text failover',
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
  const nidavellirPassTypes = NIDAVELLIR_STUDIO_PASSES.map((item) => item.passType);
  const codeCanvasTemplateSlugs = CODE_CANVAS_TEMPLATES.map((item) => item.slug);

  const counts: FableForgeCapabilityCounts = {
    armoryStyles: armoryStyleIds.length,
    finishingLuts: finishingLookSlugs.length,
    ttsVoices: voiceNames.length,
    lyriaOstPresets: ostPresetIds.length,
    bifrostEngines: engineSlugs.length,
    motionBlueprints: motionBlueprintSlugs.length,
    nidavellirPasses: nidavellirPassTypes.length,
    codeCanvasTemplates: codeCanvasTemplateSlugs.length,
    motionRigs: BUILTIN_ODIN_MOTION_RIGS.length,
  };

  const summaryLine =
    `FableForge Live Capabilities: ${FORGE_ROOMS.length} Forge Rooms | ` +
    `${counts.armoryStyles} Armory Styles | ` +
    `${counts.finishingLuts} Optical LUT Grades | ` +
    `${counts.ttsVoices} Character TTS Voices | ` +
    `${counts.lyriaOstPresets} Lyria OST Presets | ` +
    `${counts.bifrostEngines} Bifrost Video Engines | ` +
    `${counts.motionBlueprints} Motion Blueprints | ` +
    `${counts.codeCanvasTemplates} $0 Code-Canvas Templates | ` +
    `${counts.nidavellirPasses} Nidavellir Studio Passes | ` +
    `${counts.motionRigs} Built-In Motion Rigs.`;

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
    nidavellirPassTypes,
    codeCanvasTemplateSlugs,
    summaryLine,
  };
}

export function formatCapabilityManifestForPrompt(
  manifest: FableForgeLiveCapabilityManifest
): string {
  const lines = [
    manifest.summaryLine,
    `Rooms: ${manifest.rooms.map((r) => `${r.label} (${r.summary})`).join(' | ')}`,
    `Economy & Rails: 5-Tier Economy Waterfall ($0 Code-Canvas, $0 2.5D parallax, $0.03–$0.05/s Vertex Veo 3.1 Lite silent HD, Runware Wholesale Hub, Modal T4/L40S post-passes) | Free Groq/OpenRouter text failover`,
    `Nidavellir Studio Passes: ${manifest.nidavellirPassTypes.join(', ')}`,
    `Code-Canvas Templates: ${manifest.codeCanvasTemplateSlugs.join(', ')}`,
    `Finishing LUT Slugs: ${manifest.finishingLookSlugs.join(', ')}`,
    `TTS Voices: ${manifest.voiceNames.join(', ')}`,
    `Lyria OST Presets: ${manifest.ostPresetIds.join(', ')}`,
    `Bifrost Video Engines: ${manifest.engineSlugs.join(', ')}`,
    `Motion Blueprints (sample/builtin): ${manifest.motionBlueprintSlugs.slice(0, 24).join(', ')}`,
  ];
  return lines.join('\n');
}
