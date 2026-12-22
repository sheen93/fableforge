import { parseComfyPngFile } from '@/lib/comfy-png-parser';
import {
  compileForgeWorkspaceToShowBible,
  normalizeCraftComparisonRow,
  normalizeFinishingProfileRow,
} from '@/lib/forge/bible-compiler';
import {
  detectComfyApiNodeBindings,
  injectShotIntoComfyApiGraph,
  STARTER_COMFY_WORKFLOWS,
  validateComfyEndpointUrl,
} from '@/lib/forge/comfy-bridge-protocol';
import {
  buildFinishingLookSummaryText,
  clampLutParameters,
  computeEffectiveShotDuration,
  computeLookCssFilter,
  createDefaultFinishingProfile,
  summarizeCanvasVectorsToPromptDirective,
} from '@/lib/forge/finishing-look-engine';
import {
  exportEpisodeToCmx3600Edl,
  exportEpisodeToOpenTimelineIO,
  exportEpisodeToPremiereResolveXml,
  formatSmpteTimecode,
} from '@/lib/forge/nle-exporter';
import { auditWorkspaceContinuity } from '@/lib/forge/odin-continuity-auditor';
import {
  compilePlatformDialectPacket,
  ODIN_PLATFORM_LIST,
} from '@/lib/forge/odin-platform-registry';
import {
  assembleMasterShotPrompt,
  estimateScriptRuntimeSeconds,
  parseScriptToShotDrafts,
} from '@/lib/forge/script-breakdown';
import {
  buildHeadlessProvenanceSnippets,
  canonicalizeForHash,
  computeShowBibleProvenance,
  sha256Hex,
} from '@/lib/provenance/fingerprint';
import type { AspectRatio, Episode } from '@/lib/types/database.types';
import type {
  ForgeAssetType,
  ForgeCameraMotion,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeShotType,
  ForgeStateVariant,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeShotTake,
  OdinPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';
import {
  CRAFT_MODIFICATION_CATEGORIES,
  type CanvasVectorKind,
  type CanvasVectorShape,
  type FinishingFps,
  type ForgeFinishingProfile,
  type SeriesCraftComparison,
  type ShotEditDecision,
  type ShotTransitionKind,
} from '@/lib/types/phase8-finishing-nle.types';
import {
  compileForgeShotsToXRayCues,
  findActiveXRayCueAtTime,
} from '@/lib/xray/timeline-cue-engine';

export interface StressSuiteResult {
  suite: string;
  passed: number;
  failed: number;
  metrics: Record<string, string | number>;
  bugsFound: string[];
}

interface SyntheticSeasonFixture {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  creatorId: string;
  creatorName: string;
  creatorHandle: string;
  worldAssets: ForgeWorldAsset[];
  episodePlans: ForgeEpisodePlan[];
  episodes: Episode[];
  shotCards: ForgeShotCard[];
  shotTakes: ForgeShotTake[];
  finishingProfiles: ForgeFinishingProfile[];
  craftComparisons: SeriesCraftComparison[];
  expectedCraftMinutes: number;
}

const ASPECT_RATIOS: ReadonlyArray<AspectRatio> = [
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
];
const SHOT_TYPES: ReadonlyArray<ForgeShotType> = [
  'establishing',
  'wide',
  'medium',
  'close_up',
  'extreme_close_up',
  'insert',
  'over_shoulder',
  'pov',
];
const CAMERA_MOTIONS: ReadonlyArray<ForgeCameraMotion> = [
  'static',
  'slow_push_in',
  'pull_back',
  'pan_left',
  'pan_right',
  'tracking_dolly',
  'handheld',
  'crane_up',
  'whip_pan',
];
const TAKE_PLATFORMS: ReadonlyArray<OdinPlatformSlug> = [
  'kling',
  'higgsfield',
  'veo',
  'runway',
  'luma',
  'comfyui',
];
const TARGET_MODEL_LABELS: ReadonlyArray<string> = [
  'Kling',
  'Higgsfield',
  'Veo',
  'Runway',
  'Luma',
  'ComfyUI / Flux',
  'ElevenLabs',
];
const VECTOR_KINDS: ReadonlyArray<CanvasVectorKind> = [
  'camera_arrow',
  'subject_box',
  'inpaint_mask',
  'eyeline_axis',
];
const VECTOR_COLORS: ReadonlyArray<CanvasVectorShape['colorHex']> = [
  '#C84B31',
  '#3B6E5C',
  '#FAF9F6',
];
const TRANSITIONS: ReadonlyArray<ShotTransitionKind> = [
  'hard_cut',
  'match_cut',
  'cross_dissolve',
  'dip_to_espresso',
];

const CRC32_TABLE = buildCrc32Table();

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function concatBytes(parts: ReadonlyArray<Uint8Array>): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function buildPngChunk(typeAscii: string, data: Uint8Array): Uint8Array {
  const encoder = new TextEncoder();
  const typeBytes = encoder.encode(typeAscii.slice(0, 4));
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  chunk.set(typeBytes, 4);
  chunk.set(data, 8);
  const crcInput = new Uint8Array(4 + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, 4);
  view.setUint32(8 + data.length, crc32(crcInput), false);
  return chunk;
}

function buildSyntheticPng(
  chunks: ReadonlyArray<{ type: 'tEXt' | 'iTXt'; keyword: string; text: string }>
): Uint8Array {
  const encoder = new TextEncoder();
  const pngMagic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array(13);
  const ihdrView = new DataView(ihdrData.buffer);
  ihdrView.setUint32(0, 1, false);
  ihdrView.setUint32(4, 1, false);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // RGBA
  const ihdr = buildPngChunk('IHDR', ihdrData);

  const builtChunks: Uint8Array[] = [pngMagic, ihdr];
  for (const spec of chunks) {
    const keywordBytes = encoder.encode(spec.keyword);
    const textBytes = encoder.encode(spec.text);
    if (spec.type === 'tEXt') {
      const payload = concatBytes([keywordBytes, new Uint8Array([0]), textBytes]);
      builtChunks.push(buildPngChunk('tEXt', payload));
    } else {
      // Uncompressed iTXt: keyword \0 compressionFlag(0) compressionMethod(0) lang \0 trans \0 text
      const payload = concatBytes([
        keywordBytes,
        new Uint8Array([0, 0, 0, 0, 0]),
        textBytes,
      ]);
      builtChunks.push(buildPngChunk('iTXt', payload));
    }
  }

  builtChunks.push(buildPngChunk('IEND', new Uint8Array(0)));
  return concatBytes(builtChunks);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function makeFileFromBytes(bytes: Uint8Array, name: string): File {
  return new File([toArrayBuffer(bytes)], name, { type: 'image/png' });
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function synthesizeSeasonFixture(): SyntheticSeasonFixture {
  const seriesId = 'series-glass-meridian-s1';
  const seriesSlug = 'glass-meridian';
  const seriesTitle = 'Glass Meridian';
  const creatorId = 'creator-aria-kline';
  const creatorName = 'Aria Kline';
  const creatorHandle = 'ariakline';
  const now = '2026-12-18T12:00:00.000Z';

  const characterNames = [
    'Elena Vance',
    'Marcus Thorne',
    'Sora Takahashi',
    'Devon Calder',
    'Nadia Okafor',
    'Julian Mercer',
    'Priya Raman',
    'Tomasz Kowalski',
    'Camille Laurent',
    'Hector Morales',
    'Ingrid Solberg',
    'Kofi Mensah',
  ];
  const locationNames = [
    'Orbital Observatory',
    'Sodium Rain Alley',
    'Archive Vault Four',
    'Glass Bridge Atrium',
    'Sublevel Transit Dock',
    'Rooftop Relay Spire',
  ];
  const propNames = [
    'Brass Astrolabe',
    'Encrypted Amber Reel',
    'Shattered Chronometer',
  ];
  const lensNames = [
    'Cooke Anamorphic 40mm 2383',
    'Panavision Ultra Vista 65mm',
  ];
  const soundNames = [
    'Hull Resonance Motif',
    'Velvet Tape Rain Motif',
  ];

  const worldAssets: ForgeWorldAsset[] = [];
  const pushAsset = (
    assetType: ForgeAssetType,
    name: string,
    index: number
  ): void => {
    const id = `asset-${assetType}-${String(index + 1).padStart(2, '0')}`;
    const stateVariants: ForgeStateVariant[] = [
      {
        id: `${id}-v1`,
        label: 'Pilot Pristine',
        episodeRange: 'E01-E03',
        promptDelta: 'clean pressed silhouette, dry fabric, balanced key light',
      },
      {
        id: `${id}-v2`,
        label: 'Rain Soaked',
        episodeRange: 'E04-E06',
        promptDelta: 'damp collar, sodium-vapor rim reflection, dark wet sheen',
      },
      {
        id: `${id}-v3`,
        label: 'Weathered Transit',
        episodeRange: 'E07-E09',
        promptDelta: 'dusted hem, muted tungsten wear, travel satchel strap',
      },
      {
        id: `${id}-v4`,
        label: 'Finale Damaged',
        episodeRange: 'E10-E12',
        promptDelta: 'scorched cuff, subtle ash trace, high-contrast shadow edge',
      },
    ];

    worldAssets.push({
      id,
      series_id: seriesId,
      creator_id: creatorId,
      asset_type: assetType,
      name,
      role_tag: assetType === 'character' ? `Lead #${index + 1}` : assetType,
      visual_prompt: `Archival 35mm reference plate for ${name} --sref 90${index + 10}2`,
      negative_prompt: 'plastic skin, watermark, frame border, extra fingers',
      seed_lock: `seed-${40000 + index * 137}`,
      model_checkpoint:
        index % 3 === 0
          ? 'flux1-dev-fp8.safetensors'
          : index % 3 === 1
            ? 'Veo 3.1'
            : 'Kling 2.1',
      lora_hash: assetType === 'character' && index % 2 === 0 ? `lora_${index + 1}_v2` : null,
      voice_profile:
        assetType === 'character' || assetType === 'sound_motif'
          ? 'Measured alto cadence, dry studio close-mic'
          : null,
      reference_image_url: `https://example.com/plates/${id}.png`,
      state_variants: stateVariants,
      camera_lut_rules:
        assetType === 'lens_lut'
          ? {
              lensStock: name,
              filmGrain: 'Fine Kodak 35mm halide grain',
              lightingPalette: 'Sodium-vapor amber vs slate shadow',
              colorLut: 'Kodak 2383 D60 Print',
              aspectGuidance: '2.35:1 anamorphic frame',
            }
          : {},
      sort_order: worldAssets.length,
      created_at: now,
      updated_at: now,
    });
  };

  characterNames.forEach((name, idx) => pushAsset('character', name, idx));
  locationNames.forEach((name, idx) => pushAsset('location', name, idx));
  propNames.forEach((name, idx) => pushAsset('prop', name, idx));
  lensNames.forEach((name, idx) => pushAsset('lens_lut', name, idx));
  soundNames.forEach((name, idx) => pushAsset('sound_motif', name, idx));

  const characterAssets = worldAssets.filter((a) => a.asset_type === 'character');
  const locationAssets = worldAssets.filter((a) => a.asset_type === 'location');
  const lensAssets = worldAssets.filter((a) => a.asset_type === 'lens_lut');

  const episodePlans: ForgeEpisodePlan[] = [];
  const episodes: Episode[] = [];
  const shotCards: ForgeShotCard[] = [];
  const shotTakes: ForgeShotTake[] = [];
  const finishingProfiles: ForgeFinishingProfile[] = [];

  for (let ep = 1; ep <= 12; ep += 1) {
    const planId = `ep-plan-${String(ep).padStart(2, '0')}`;
    const episodeId = `episode-${String(ep).padStart(2, '0')}`;
    const epAspect: AspectRatio = '16:9';

    episodePlans.push({
      id: planId,
      series_id: seriesId,
      linked_episode_id: episodeId,
      season_number: 1,
      episode_number: ep,
      title: `Chapter ${String(ep).padStart(2, '0')} Meridian Signal`,
      status: ep <= 6 ? 'published' : 'boarding',
      logline_beat: `Episode ${ep} escalates the relay mystery across the station.`,
      a_plot_beat: `${characterNames[(ep - 1) % characterNames.length]} traces an encrypted broadcast.`,
      b_plot_beat: `${characterNames[ep % characterNames.length]} uncovers archival tampering.`,
      cliffhanger_hook: `Beacon ${ep} fires ahead of schedule.`,
      continuity_notes: `Maintain wardrobe progression for episode ${ep}.`,
      script_markdown: `INT. ${locationNames[(ep - 1) % locationNames.length].toUpperCase()} - NIGHT\nElena examines the astrolabe.\nMARCUS: We have thirty seconds before the horizon closes.`,
      target_duration_seconds: 150,
      target_aspect_ratio: epAspect,
      created_at: now,
      updated_at: now,
    });

    const epDecisions: Record<string, ShotEditDecision> = {};
    let epDurationSum = 0;

    for (let s = 1; s <= 30; s += 1) {
      const globalIdx = (ep - 1) * 30 + (s - 1);
      const shotId = `shot-e${String(ep).padStart(2, '0')}-s${String(s).padStart(2, '0')}`;
      const duration = Number((3.5 + ((globalIdx * 7) % 13) * 0.5).toFixed(1));
      epDurationSum += duration;

      const primaryChar = characterAssets[globalIdx % characterAssets.length];
      const secondaryChar = characterAssets[(globalIdx + 3) % characterAssets.length];
      const loc = locationAssets[globalIdx % locationAssets.length];
      const lens = lensAssets[globalIdx % lensAssets.length];
      const variantIdx = Math.min(3, Math.floor((ep - 1) / 3));
      const hasDialogue = s % 3 === 0;
      const modelLabel = TARGET_MODEL_LABELS[globalIdx % TARGET_MODEL_LABELS.length];

      const shot: ForgeShotCard = {
        id: shotId,
        episode_plan_id: planId,
        series_id: seriesId,
        shot_number: s,
        scene_slugline: `INT. ${loc.name.toUpperCase()} - NIGHT`,
        shot_type: SHOT_TYPES[globalIdx % SHOT_TYPES.length],
        camera_motion: CAMERA_MOTIONS[globalIdx % CAMERA_MOTIONS.length],
        aspect_ratio: epAspect,
        duration_seconds: duration,
        target_model: modelLabel,
        visual_prompt: `${primaryChar.name} crosses ${loc.name} beside ${secondaryChar.name} studying the Brass Astrolabe as rain streaks across curved glass.`,
        negative_prompt: 'blurry, low contrast, text overlay, jitter',
        seed_used: String(100000 + globalIdx * 97),
        sampler_cfg: globalIdx % 2 === 0 ? 'Euler / CFG 3.5' : 'dpmpp_2m / CFG 6.5',
        dialogue_line: hasDialogue
          ? `Signal lock confirmed on sector ${ep}, take ${s}.`
          : '',
        speaker_name: hasDialogue ? primaryChar.name : '',
        sfx_ambient_note: hasDialogue
          ? 'Rain on glass, low bulkhead hum, ElevenLabs ADR backup ready'
          : 'Subtle footsteps and distant relay chime',
        first_frame_url: `https://example.com/frames/${shotId}-start.png`,
        last_frame_url: `https://example.com/frames/${shotId}-end.png`,
        links_from_prev_end_frame: s > 1 && s % 4 === 0,
        character_asset_ids: [primaryChar.id, secondaryChar.id],
        wardrobe_variant_label: primaryChar.state_variants[variantIdx].label,
        location_asset_id: loc.id,
        lens_asset_id: lens.id,
        human_craft_note: `Hand-tuned pacing and eye-line bridge for E${ep}S${s}.`,
        render_status: s % 5 === 0 ? 'locked' : 'rendered',
        created_at: now,
        updated_at: now,
      };
      shotCards.push(shot);

      for (let t = 1; t <= 2; t += 1) {
        const takeIdx = globalIdx * 2 + (t - 1);
        const platformSlug = TAKE_PLATFORMS[takeIdx % TAKE_PLATFORMS.length];
        const isWinner = t === 1;
        const dialectPayload: Record<string, string> =
          platformSlug === 'comfyui'
            ? {
                workflowSha256: sha256Hex(`comfy-workflow-ep-${ep}-shot-${s}`),
                gpuName: 'RTX 4090 24GB',
              }
            : { mode: 'launchpad' };

        shotTakes.push({
          id: `take-${shotId}-t${t}`,
          shot_card_id: shotId,
          series_id: seriesId,
          episode_plan_id: planId,
          take_number: t,
          platform_slug: platformSlug,
          execution_mode: platformSlug === 'comfyui' ? 'byok_api' : 'launchpad',
          compiled_prompt: `Take ${t} prompt for ${shotId} on ${platformSlug}`,
          dialect_payload: dialectPayload,
          provider_job_id: `job-${takeIdx}`,
          provider_status_url: null,
          status: 'succeeded',
          preview_video_url: isWinner ? `https://example.com/takes/${shotId}-t${t}.mp4` : null,
          preview_expires_at: null,
          embed_provider: isWinner ? 'youtube' : null,
          embed_external_id: isWinner ? `Vid${String(globalIdx).padStart(7, '0')}` : null,
          duration_seconds: duration,
          estimated_cost_usd: platformSlug === 'comfyui' ? 0 : 0.35,
          is_winning_take: isWinner,
          selection_rationale: isWinner ? `Cleaner eye-line match on ${platformSlug}` : 'Backup take',
          error_message: null,
          created_at: now,
          updated_at: now,
        });
      }

      const canvasAnnotations: CanvasVectorShape[] = [];
      for (let v = 0; v < 32; v += 1) {
        const x1 = Number((((v * 17 + s) % 85) / 100).toFixed(4));
        const y1 = Number((((v * 23 + ep) % 85) / 100).toFixed(4));
        canvasAnnotations.push({
          id: `vec-${shotId}-${v + 1}`,
          kind: VECTOR_KINDS[v % VECTOR_KINDS.length],
          x1,
          y1,
          x2: Number(Math.min(1, x1 + 0.14).toFixed(4)),
          y2: Number(Math.min(1, y1 + 0.11).toFixed(4)),
          label: `Vec ${v + 1}`,
          colorHex: VECTOR_COLORS[v % VECTOR_COLORS.length],
        });
      }

      const jlCycle = s % 5 === 0 ? -2.5 : s % 5 === 2 ? 2.25 : s === 1 ? -1.5 : 0;
      epDecisions[shotId] = {
        shotCardId: shotId,
        trimInSeconds: Number(((s % 4) * 0.25).toFixed(2)),
        trimOutSeconds: Number(((s % 3) * 0.2).toFixed(2)),
        jlAudioOffsetSeconds: jlCycle,
        transition: TRANSITIONS[s % TRANSITIONS.length],
        canvasAnnotations,
      };
    }

    episodes.push({
      id: episodeId,
      series_id: seriesId,
      episode_number: ep,
      season_number: 1,
      title: `Episode ${ep}`,
      summary: `Season 1 Episode ${ep} summary`,
      video_provider: 'youtube',
      video_external_id: `EpVid${String(ep).padStart(6, '0')}`,
      aspect_ratio: epAspect,
      duration_seconds: Math.round(epDurationSum),
      thumbnail_url: `https://example.com/thumbs/ep-${ep}.jpg`,
      ai_disclosure_label: true,
      views_count: 1000 * ep,
      created_at: now,
    });

    const profile = createDefaultFinishingProfile(seriesId, planId);
    profile.fps = ([24, 25, 30] as ReadonlyArray<FinishingFps>)[(ep - 1) % 3];
    profile.shot_edit_decisions = epDecisions;
    profile.leitmotif_notes = `Episode ${ep} recurring harmonic anchor`;
    finishingProfiles.push(profile);
  }

  const craftComparisons: SeriesCraftComparison[] = [];
  let expectedCraftMinutes = 0;
  for (let i = 0; i < 24; i += 1) {
    const minutes = 18 + (i % 6) * 7;
    expectedCraftMinutes += minutes;
    craftComparisons.push({
      id: `craft-comp-${String(i + 1).padStart(2, '0')}`,
      series_id: seriesId,
      episode_number: (i % 12) + 1,
      shot_number: (i % 30) + 1,
      title: `Craft Proof ${i + 1}`,
      raw_gen_image_url: `https://example.com/craft/${i + 1}-raw.png`,
      crafted_final_image_url: `https://example.com/craft/${i + 1}-final.png`,
      craft_categories: [
        CRAFT_MODIFICATION_CATEGORIES[i % CRAFT_MODIFICATION_CATEGORIES.length],
      ],
      human_delta_note: `Manual paint-out and color grade harmonization #${i + 1}`,
      manual_minutes_logged: minutes,
      model_used: TARGET_MODEL_LABELS[i % TARGET_MODEL_LABELS.length],
      sort_order: i,
      created_at: now,
    });
  }

  return {
    seriesId,
    seriesSlug,
    seriesTitle,
    creatorId,
    creatorName,
    creatorHandle,
    worldAssets,
    episodePlans,
    episodes,
    shotCards,
    shotTakes,
    finishingProfiles,
    craftComparisons,
    expectedCraftMinutes,
  };
}

function build120LineScreenplay(): string {
  const lines: string[] = [];
  for (let i = 0; i < 30; i += 1) {
    lines.push(`INT. ORBITAL OBSERVATORY - NIGHT ${i + 1}`);
    lines.push(
      `[SHOT] Slow push-in tracking dolly toward Elena Vance holding the Brass Astrolabe.`
    );
    lines.push(
      `MARCUS: Check sector ${i + 1}, the signal drifts three milliseconds right.`
    );
    lines.push(`SFX: Distant hull resonance and steady sodium-vapor rain.`);
  }
  return lines.join('\n');
}

function buildRealisticSingleLine20Kb(): string {
  const unit = 'Elena Vance runs along the rain-slick orbital corridor carrying the astrolabe. ';
  return unit.repeat(Math.ceil(20480 / unit.length)).slice(0, 20480);
}

export async function runEngineFuzzSuite(): Promise<StressSuiteResult> {
  let passed = 0;
  let failed = 0;
  const metrics: Record<string, string | number> = {};
  const bugsFound: string[] = [];
  const recordedBugSet = new Set<string>();

  const recordBug = (bug: string): void => {
    if (!recordedBugSet.has(bug)) {
      recordedBugSet.add(bug);
      bugsFound.push(bug);
    }
  };

  const check = (
    condition: boolean,
    label: string,
    bugDetail?: string
  ): void => {
    if (condition) {
      passed += 1;
    } else {
      failed += 1;
      recordBug(bugDetail ?? `ASSERTION FAILED: ${label}`);
    }
  };

  const fixture = synthesizeSeasonFixture();
  const assetById = new Map<string, ForgeWorldAsset>(
    fixture.worldAssets.map((a) => [a.id, a])
  );
  metrics.seasonEpisodes = fixture.episodePlans.length;
  metrics.seasonShots = fixture.shotCards.length;
  metrics.worldAssets = fixture.worldAssets.length;
  metrics.wardrobeVariantsTotal = fixture.worldAssets.reduce(
    (sum, asset) => sum + asset.state_variants.length,
    0
  );
  metrics.takeBinRows = fixture.shotTakes.length;
  metrics.blockingVectorsTotal = fixture.finishingProfiles.reduce(
    (sum, profile) =>
      sum +
      Object.values(profile.shot_edit_decisions).reduce(
        (inner, dec) => inner + dec.canvasAnnotations.length,
        0
      ),
    0
  );
  metrics.craftComparisons = fixture.craftComparisons.length;

  // =========================================================================
  // 1. script-breakdown.ts (120-line screenplay + adversarial edge inputs)
  // =========================================================================
  const screenplay120 = build120LineScreenplay();
  const tScriptStart = performance.now();
  const drafts120 = parseScriptToShotDrafts({
    scriptMarkdown: screenplay120,
    defaultAspectRatio: '16:9',
    worldAssets: fixture.worldAssets,
  });
  const runtime120 = estimateScriptRuntimeSeconds(screenplay120, fixture.shotCards);
  const tScriptEnd = performance.now();
  metrics.scriptParse120Ms = Number((tScriptEnd - tScriptStart).toFixed(2));
  metrics.scriptDraftsCount = drafts120.length;

  check(
    screenplay120.split('\n').length === 120 &&
      drafts120.length >= 60 &&
      runtime120.scriptEstimatedSeconds > 0,
    '120-line screenplay parses into shots with positive runtime estimate'
  );

  const edgeScripts: ReadonlyArray<{ label: string; text: string; expectEmpty: boolean }> = [
    { label: 'empty', text: '', expectEmpty: true },
    { label: 'whitespace', text: '   \n\t\r\n   ', expectEmpty: true },
    {
      label: 'emoji',
      text: '🎬🔥 INT. CAFÉ 🌃\nELENA 🚀: We leave now! 💫\nSFX: 🌧️ Thunder',
      expectEmpty: false,
    },
    {
      label: 'malicious_html',
      text: 'INT. LAB <script>alert(1)</script> & ]]>\nELENA: <img src=x onerror=alert(2)> "quote" \'single\'',
      expectEmpty: false,
    },
    {
      label: 'huge_20kb_single_line',
      text: buildRealisticSingleLine20Kb(),
      expectEmpty: false,
    },
  ];

  let hugeLinePromptLen = 0;
  for (const edge of edgeScripts) {
    try {
      const start = performance.now();
      const parsed = parseScriptToShotDrafts({
        scriptMarkdown: edge.text,
        defaultAspectRatio: '16:9',
        worldAssets: fixture.worldAssets,
      });
      const elapsed = performance.now() - start;
      if (edge.label === 'huge_20kb_single_line') {
        metrics.scriptParse20KbMs = Number(elapsed.toFixed(2));
        hugeLinePromptLen = parsed[0]?.visual_prompt.length ?? 0;
        metrics.script20KbVisualPromptChars = hugeLinePromptLen;
      }
      if (edge.expectEmpty) {
        check(
          parsed.length === 0,
          `parseScriptToShotDrafts(${edge.label}) returns empty array`
        );
      } else {
        check(
          parsed.length >= 1,
          `parseScriptToShotDrafts(${edge.label}) returns >= 1 draft`
        );
      }
    } catch (err) {
      failed += 1;
      recordBug(
        `src/lib/forge/script-breakdown.ts: parseScriptToShotDrafts threw on ${edge.label}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // Flag unbounded 20KB visual_prompt passthrough (only fallback branch line 330 truncates to 400 chars)
  check(
    hugeLinePromptLen <= 4000,
    '20KB single-line script caps visual_prompt length',
    `src/lib/forge/script-breakdown.ts:234-248,321-363 — huge single-line input (20480 chars) is pushed verbatim into visual_prompt (${hugeLinePromptLen} chars) because line 330's .slice(0, 400) only runs when blocks.length === 0.`
  );

  // =========================================================================
  // 2. assembleMasterShotPrompt + compilePlatformDialectPacket (360 × 7 = 2,520)
  // =========================================================================
  let assembledCount = 0;
  let dialectCount = 0;
  let dialectNonEmpty = true;
  const tDialectStart = performance.now();

  for (const shot of fixture.shotCards) {
    const chars = shot.character_asset_ids
      .map((id) => assetById.get(id))
      .filter((x): x is ForgeWorldAsset => Boolean(x));
    const loc = shot.location_asset_id ? assetById.get(shot.location_asset_id) ?? null : null;
    const lens = shot.lens_asset_id ? assetById.get(shot.lens_asset_id) ?? null : null;

    const assembled = assembleMasterShotPrompt({
      shot,
      characters: chars,
      location: loc,
      lensLut: lens,
    });
    if (!assembled.positivePrompt.trim()) {
      dialectNonEmpty = false;
    }
    assembledCount += 1;

    for (const spec of ODIN_PLATFORM_LIST) {
      const packet = compilePlatformDialectPacket({
        platform: spec.slug,
        shot,
        seriesSlug: fixture.seriesSlug,
        creatorHandle: fixture.creatorHandle,
        characters: chars,
        location: loc,
        lensLut: lens,
      });
      if (!packet.formattedPrompt.trim() || !packet.launchpadOutUrl.startsWith('/api/out?')) {
        dialectNonEmpty = false;
      }
      dialectCount += 1;
    }
  }
  const tDialectEnd = performance.now();
  const dialectMs = Number((tDialectEnd - tDialectStart).toFixed(2));
  metrics.assembledPromptsCount = assembledCount;
  metrics.dialectCompilationsCount = dialectCount;
  metrics.dialectCompile360x7Ms = dialectMs;

  const expectedDialectCount = fixture.shotCards.length * ODIN_PLATFORM_LIST.length;
  check(
    dialectCount === expectedDialectCount && dialectNonEmpty,
    `All ${fixture.shotCards.length}x${ODIN_PLATFORM_LIST.length}=${expectedDialectCount} dialect compilations succeed with non-empty prompt and launchpad URL`
  );
  check(
    dialectMs < 650,
    `${fixture.shotCards.length}x${ODIN_PLATFORM_LIST.length} dialect compilation completes in < 650ms`,
    `src/lib/forge/odin-platform-registry.ts & script-breakdown.ts — ${expectedDialectCount} dialect compilations took ${dialectMs}ms (threshold < 650ms).`
  );

  // NaN duration probe on compilePlatformDialectPacket
  const nanDurationShot: ForgeShotCard = {
    ...fixture.shotCards[0],
    duration_seconds: Number.NaN,
  };
  const nanKlingPacket = compilePlatformDialectPacket({
    platform: 'kling',
    shot: nanDurationShot,
    characters: [],
  });
  check(
    !nanKlingPacket.formattedPrompt.includes('NaN') &&
      !String(nanKlingPacket.structuredParameters.Duration ?? '').includes('NaN'),
    'compilePlatformDialectPacket guards against NaN duration_seconds',
    'src/lib/forge/odin-platform-registry.ts:574,580,641,665,732 — duration_seconds=NaN leaks "NaNs" into formattedPrompt ("0s–NaNs") and structuredParameters.Duration ("NaNs").'
  );

  // =========================================================================
  // 3. auditWorkspaceContinuity (360 shots + immutability + substring check)
  // =========================================================================
  const tAuditStart = performance.now();
  const auditActiveEp = auditWorkspaceContinuity({
    episodePlans: fixture.episodePlans,
    activeEpisodePlan: fixture.episodePlans[0],
    shotCards: fixture.shotCards,
    worldAssets: fixture.worldAssets,
  });
  const tAuditEpEnd = performance.now();

  // Test order mutation when activeEpisodePlan is null/omitted
  const shuffledShots = [...fixture.shotCards].reverse();
  const firstIdBeforeAudit = shuffledShots[0].id;
  const auditFullSeason = auditWorkspaceContinuity({
    episodePlans: fixture.episodePlans,
    activeEpisodePlan: null,
    shotCards: shuffledShots,
    worldAssets: fixture.worldAssets,
  });
  const tAuditFullEnd = performance.now();
  const firstIdAfterAudit = shuffledShots[0].id;

  metrics.auditActiveEpMs = Number((tAuditEpEnd - tAuditStart).toFixed(2));
  metrics.auditFullSeason360Ms = Number((tAuditFullEnd - tAuditEpEnd).toFixed(2));
  metrics.auditFullScore = auditFullSeason.score;
  metrics.auditFullCostUsd = auditFullSeason.totalEstimatedCostUsd;
  metrics.auditActiveEpScore = auditActiveEp.score;

  check(
    auditFullSeason.score >= 0 && auditFullSeason.score <= 100,
    'auditWorkspaceContinuity score within 0..100'
  );
  check(
    Number.isFinite(auditFullSeason.totalEstimatedCostUsd) &&
      auditFullSeason.totalEstimatedCostUsd >= 0,
    'auditWorkspaceContinuity totalEstimatedCostUsd is finite and non-negative'
  );
  check(
    tAuditFullEnd - tAuditEpEnd < 200,
    'auditWorkspaceContinuity 360 shots completes in < 200ms',
    `src/lib/forge/odin-continuity-auditor.ts:24-202 — 360-shot audit took ${(tAuditFullEnd - tAuditEpEnd).toFixed(2)}ms (threshold < 200ms).`
  );
  check(
    firstIdBeforeAudit === firstIdAfterAudit,
    'auditWorkspaceContinuity does not mutate caller shotCards array',
    'src/lib/forge/odin-continuity-auditor.ts:31-35 — when activeEpisodePlan is null/omitted, `shotCards.sort(...)` mutates the caller array in place (and interleaves multiple episodes by shot_number without grouping by episode_plan_id).'
  );

  // Substring false positive probe (character "Eva" vs "evacuate")
  const evaChar: ForgeWorldAsset = {
    ...fixture.worldAssets[0],
    id: 'char-eva',
    name: 'Eva',
  };
  const evaTestShot: ForgeShotCard = {
    ...fixture.shotCards[0],
    id: 'shot-eva-fp',
    speaker_name: '',
    visual_prompt: 'Crew members evacuate the lower transit deck quickly.',
    character_asset_ids: [],
    dialogue_line: '',
  };
  const evaAudit = auditWorkspaceContinuity({
    episodePlans: [fixture.episodePlans[0]],
    activeEpisodePlan: fixture.episodePlans[0],
    shotCards: [evaTestShot],
    worldAssets: [evaChar],
  });
  const hasSubstringFalsePositive = evaAudit.issues.some(
    (issue) => issue.id === 'untagged-char-shot-eva-fp-char-eva'
  );
  check(
    !hasSubstringFalsePositive,
    'auditWorkspaceContinuity uses word boundaries for character name matching',
    'src/lib/forge/odin-continuity-auditor.ts:86-90 — uses `textBlob.includes(firstWord)` instead of word-boundary matching, causing short names like "Eva" to falsely flag words like "evacuate".'
  );

  // =========================================================================
  // 4. bible-compiler.ts + timeline-cue-engine.ts + fingerprint.ts
  // =========================================================================
  const tCompileStart = performance.now();
  const compiledBible = compileForgeWorkspaceToShowBible({
    seriesTitle: fixture.seriesTitle,
    creatorName: fixture.creatorName,
    worldAssets: fixture.worldAssets,
    episodePlans: fixture.episodePlans,
    shotCards: fixture.shotCards,
    episodes: fixture.episodes,
    shotTakes: fixture.shotTakes,
    craftComparisons: fixture.craftComparisons,
    finishingProfiles: fixture.finishingProfiles,
  });
  const tBibleEnd = performance.now();

  const xrayCues = compileForgeShotsToXRayCues({
    seriesId: fixture.seriesId,
    episodes: fixture.episodes,
    episodePlans: fixture.episodePlans,
    shotCards: fixture.shotCards,
    worldAssets: fixture.worldAssets,
  });
  const tXrayEnd = performance.now();

  metrics.bibleCompile360Ms = Number((tBibleEnd - tCompileStart).toFixed(2));
  metrics.xrayCompile360Ms = Number((tXrayEnd - tBibleEnd).toFixed(2));
  metrics.compiledPromptLedgerCount = compiledBible.prompt_ledger.length;
  metrics.compiledXrayCuesCount = xrayCues.length;

  check(
    compiledBible.prompt_ledger.length === 360 && xrayCues.length === 360,
    'Compiled Show Bible prompt_ledger and X-Ray cues both contain all 360 shots'
  );

  // Verify monotonic [start_seconds, end_seconds) per episode in both outputs
  let ledgerMonotonic = true;
  const lastEndByEpLedger = new Map<number, number>();
  for (const item of compiledBible.prompt_ledger) {
    const epNum = item.episode_number ?? 0;
    const start = item.start_seconds ?? -1;
    const end = item.end_seconds ?? -1;
    const prevEnd = lastEndByEpLedger.get(epNum) ?? 0;
    if (start < 0 || end <= start || start < prevEnd) {
      ledgerMonotonic = false;
      break;
    }
    lastEndByEpLedger.set(epNum, end);
  }
  check(
    ledgerMonotonic,
    'Show Bible prompt_ledger [start_seconds, end_seconds) monotonic per episode',
    'src/lib/forge/bible-compiler.ts:621-636 — non-monotonic [start_seconds, end_seconds) interval detected in prompt_ledger.'
  );

  let xrayMonotonic = true;
  const lastEndByEpXray = new Map<number, number>();
  for (const cue of xrayCues) {
    const prevEnd = lastEndByEpXray.get(cue.episode_number) ?? 0;
    if (cue.start_seconds < 0 || cue.end_seconds <= cue.start_seconds || cue.start_seconds < prevEnd) {
      xrayMonotonic = false;
      break;
    }
    lastEndByEpXray.set(cue.episode_number, cue.end_seconds);
  }
  check(
    xrayMonotonic,
    'X-Ray cues [start_seconds, end_seconds) monotonic per episode',
    'src/lib/xray/timeline-cue-engine.ts:115-164 — non-monotonic [start_seconds, end_seconds) interval detected in X-Ray cues.'
  );

  // Verify accurate summed manual_inpainting_hours including manual_minutes_logged
  const expectedBaseHours =
    fixture.episodePlans.length * 0.75 +
    fixture.worldAssets.length * 0.4 +
    fixture.shotCards.length * 0.15 +
    fixture.shotTakes.length * 0.1 +
    360 * 0.05; // 360 winning takes
  const expectedTotalHours = Number(
    (expectedBaseHours + fixture.expectedCraftMinutes / 60).toFixed(2)
  );
  const actualLoggedHours = compiledBible.human_authorship_log.manual_inpainting_hours ?? 0;
  metrics.expectedManualHours = expectedTotalHours;
  metrics.actualManualHours = actualLoggedHours;
  metrics.expectedCraftMinutes = fixture.expectedCraftMinutes;

  check(
    Math.abs(actualLoggedHours - expectedTotalHours) < 0.01,
    'manual_inpainting_hours accurately sums workspace base hours + craft comparison minutes',
    `src/lib/forge/bible-compiler.ts:929-942 — expected manual_inpainting_hours=${expectedTotalHours}, got ${actualLoggedHours}.`
  );

  // Verify SHA-256 provenance fingerprint via computeShowBibleProvenance
  const nowIso = '2026-12-18T12:00:00.000Z';
  const showBibleForHash = {
    id: 'bible-1',
    series_id: fixture.seriesId,
    episode_id: null,
    generation_stack: compiledBible.generation_stack,
    character_sheets: compiledBible.character_sheets,
    prompt_ledger: compiledBible.prompt_ledger,
    world_lore_markdown: compiledBible.world_lore_markdown,
    timeline_rules_markdown: compiledBible.timeline_rules_markdown,
    human_authorship_log: compiledBible.human_authorship_log,
    updated_at: nowIso,
  };
  const tProvStart = performance.now();
  const fp1 = computeShowBibleProvenance({
    series: {
      slug: fixture.seriesSlug,
      title: fixture.seriesTitle,
      format_type: 'serialized',
      primary_aspect_ratio: '16:9',
      usco_human_authorship_verified: true,
    },
    creatorHandle: fixture.creatorHandle,
    episodes: fixture.episodes,
    showBible: showBibleForHash,
  });
  const fp2 = computeShowBibleProvenance({
    series: {
      slug: fixture.seriesSlug,
      title: fixture.seriesTitle,
      format_type: 'serialized',
      primary_aspect_ratio: '16:9',
      usco_human_authorship_verified: true,
    },
    creatorHandle: fixture.creatorHandle,
    episodes: [...fixture.episodes].reverse(),
    showBible: showBibleForHash,
  });
  const tProvEnd = performance.now();
  metrics.provenanceHashMs = Number(((tProvEnd - tProvStart) / 2).toFixed(2));
  metrics.provenanceCanonicalBytes = fp1.canonicalByteLength;
  metrics.provenanceShortHash = fp1.shortHash;

  check(
    /^[0-9a-f]{64}$/.test(fp1.sha256) && fp1.sha256 === fp2.sha256,
    'computeShowBibleProvenance returns deterministic 64-char lowercase SHA-256 hex invariant to episode order'
  );
  check(
    sha256Hex('abc') ===
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    'sha256Hex matches FIPS 180-4 NIST test vector for "abc"'
  );
  const snippets = buildHeadlessProvenanceSnippets({
    siteOrigin: 'https://fableforge.tv/',
    seriesSlug: fixture.seriesSlug,
    seriesTitle: 'Glass <Meridian> & "Proof"',
    creatorDisplayName: fixture.creatorName,
    creatorHandle: fixture.creatorHandle,
    toolNames: ['Kling AI', 'Veo 3.1'],
    fingerprint: fp1,
  });
  check(
    snippets.htmlBadge.includes('&lt;Meridian&gt;') && !snippets.htmlBadge.includes('<Meridian>'),
    'buildHeadlessProvenanceSnippets escapes HTML attributes'
  );
  check(
    canonicalizeForHash({ b: 1, a: 2 }) === canonicalizeForHash({ a: 2, b: 1 }),
    'canonicalizeForHash sorts keys deterministically'
  );

  // Finishing engine sanity checks across 32 blocking vectors
  const firstVectors =
    fixture.finishingProfiles[0].shot_edit_decisions[fixture.shotCards[0].id]
      .canvasAnnotations;
  const vectorSummary = summarizeCanvasVectorsToPromptDirective(firstVectors);
  const clampedLut = clampLutParameters({
    contrast: Number.NaN,
    warmth: 999,
    saturation: -5,
    halation: 20,
    grain: 200,
  });
  const cssFilter = computeLookCssFilter(clampedLut);
  const lookSummary = buildFinishingLookSummaryText(fixture.finishingProfiles[0]);
  const normalizedCraftInvalid = normalizeCraftComparisonRow({
    raw_gen_image_url: 'javascript:alert(1)',
    crafted_final_image_url: 'https://example.com/ok.png',
  });
  const normalizedFinishingNan = normalizeFinishingProfileRow(
    { fps: 120, room_tone_url: 'javascript:alert(1)', lut_parameters: { contrast: 'NaN' } },
    fixture.seriesId,
    fixture.episodePlans[0].id
  );
  check(
    vectorSummary.startsWith('[Blocking:') &&
      clampedLut.contrast === 104 &&
      clampedLut.warmth === 130 &&
      clampedLut.saturation === 40 &&
      clampedLut.grain === 60 &&
      cssFilter.filterCss.includes('contrast(104%)') &&
      lookSummary.includes('24fps') &&
      lookSummary.includes('30 frame-blocked shots') &&
      normalizedCraftInvalid === null &&
      normalizedFinishingNan !== null &&
      normalizedFinishingNan.fps === 24 &&
      normalizedFinishingNan.room_tone_url === null,
    'finishing-look-engine & bible-compiler sanitizers clamp LUTs, vectors, URLs, and FPS'
  );

  // Notice: summarizeCanvasVectorsToPromptDirective caps at 12 of 32 shapes silently
  metrics.vectorDirectiveTruncatedCount = firstVectors.length - 12;

  // =========================================================================
  // 5. findActiveXRayCueAtTime binary search (10,000 timestamps, < 50ms)
  // =========================================================================
  const ep1Cues = xrayCues.filter((c) => c.episode_number === 1);
  const timestamps: number[] = [
    -10,
    0,
    0.001,
    99999,
    Number.NaN,
    Number.NEGATIVE_INFINITY,
  ];
  for (const cue of ep1Cues) {
    timestamps.push(cue.start_seconds);
    timestamps.push((cue.start_seconds + cue.end_seconds) / 2);
    timestamps.push(Math.max(0, cue.end_seconds - 0.001));
    timestamps.push(cue.end_seconds);
  }
  const rng = mulberry32(20261218);
  const ep1Total = ep1Cues[ep1Cues.length - 1]?.end_seconds ?? 150;
  while (timestamps.length < 10000) {
    const r = rng();
    if (r < 0.02) timestamps.push(-10 * r);
    else if (r < 0.04) timestamps.push(Number.NaN);
    else if (r < 0.06) timestamps.push(99999);
    else timestamps.push(r * ep1Total);
  }

  let searchCrashFree = true;
  let searchAllNonNull = true;
  const tSearchStart = performance.now();
  try {
    for (let i = 0; i < timestamps.length; i += 1) {
      const hit = findActiveXRayCueAtTime(ep1Cues, timestamps[i]);
      if (hit === null) {
        searchAllNonNull = false;
      }
    }
  } catch (err) {
    searchCrashFree = false;
    recordBug(
      `src/lib/xray/timeline-cue-engine.ts:356-387 — findActiveXRayCueAtTime threw: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  const tSearchEnd = performance.now();
  const searchMs = Number((tSearchEnd - tSearchStart).toFixed(2));
  metrics.xrayBinarySearch10kMs = searchMs;

  check(
    searchCrashFree && searchAllNonNull && findActiveXRayCueAtTime([], 5) === null,
    'findActiveXRayCueAtTime executes 10,000 queries with zero crashes and handles empty array'
  );
  check(
    searchMs < 50,
    'findActiveXRayCueAtTime 10,000 queries completes in < 50ms',
    `src/lib/xray/timeline-cue-engine.ts:356-387 — 10,000 binary search queries took ${searchMs}ms (threshold < 50ms).`
  );
  const infCue = findActiveXRayCueAtTime(ep1Cues, Number.POSITIVE_INFINITY);
  check(
    infCue?.id === ep1Cues[ep1Cues.length - 1]?.id,
    'findActiveXRayCueAtTime(+Infinity) clamps to last cue',
    'src/lib/xray/timeline-cue-engine.ts:361 — `Number.isFinite(Infinity)` is false, so +Infinity falls back to 0 and returns the FIRST cue instead of the last cue.'
  );
  // Boundary accuracy checks
  const midCue = ep1Cues[10];
  check(
    findActiveXRayCueAtTime(ep1Cues, -10)?.id === ep1Cues[0].id &&
      findActiveXRayCueAtTime(ep1Cues, 0)?.id === ep1Cues[0].id &&
      findActiveXRayCueAtTime(ep1Cues, 0.001)?.id === ep1Cues[0].id &&
      findActiveXRayCueAtTime(ep1Cues, midCue.start_seconds)?.id === midCue.id &&
      findActiveXRayCueAtTime(ep1Cues, midCue.end_seconds)?.id === ep1Cues[11].id &&
      findActiveXRayCueAtTime(ep1Cues, 99999)?.id === ep1Cues[ep1Cues.length - 1].id &&
      findActiveXRayCueAtTime(ep1Cues, Number.NaN)?.id === ep1Cues[0].id,
    'findActiveXRayCueAtTime returns exact cues on boundary/extreme timestamps'
  );

  // =========================================================================
  // 6. NLE Exporters fuzz across 24, 25, 30 fps
  // =========================================================================
  const xssPayload = 'Shot <1> & "Quote" \'Single\' ]]><script>alert(1)</script>';
  const fuzzShots: ForgeShotCard[] = [
    {
      ...fixture.shotCards[0],
      id: 'fuzz-shot-1',
      shot_number: 1,
      duration_seconds: 4.0,
      scene_slugline: xssPayload,
      speaker_name: xssPayload,
      dialogue_line: xssPayload,
      human_craft_note: xssPayload,
      target_model: xssPayload,
    },
    {
      ...fixture.shotCards[1],
      id: 'fuzz-shot-2',
      shot_number: 2,
      duration_seconds: 3.0,
      scene_slugline: 'INT. TEST & <ROOM> ]]>',
      human_craft_note: 'Line1\n002  AX V C 00:00:00:00 00:00:01:00 01:00:00:00 01:00:01:00',
    },
    {
      ...fixture.shotCards[2],
      id: 'fuzz-shot-3',
      shot_number: 3,
      duration_seconds: 5.0,
      scene_slugline: 'EXT. MIDSHOT ]]></comments><script>alert(2)</script>',
      human_craft_note: 'Neutral offset shot verifying L-cut drift',
    },
    {
      ...fixture.shotCards[3],
      id: 'fuzz-shot-4',
      shot_number: 4,
      duration_seconds: 4.0,
      scene_slugline: 'EXT. FINALE',
      human_craft_note: 'Final shot extreme +3.0s L-cut',
    },
  ];
  const fuzzDecisions: Record<string, ShotEditDecision> = {
    'fuzz-shot-1': {
      shotCardId: 'fuzz-shot-1',
      trimInSeconds: 10.0, // exceeds 4.0s duration_seconds!
      trimOutSeconds: 8.0, // trimIn + trimOut = 18.0s > 4.0s
      jlAudioOffsetSeconds: -3.0, // extreme J-cut at t=0
      transition: 'hard_cut',
      canvasAnnotations: [],
    },
    'fuzz-shot-2': {
      shotCardId: 'fuzz-shot-2',
      trimInSeconds: 0,
      trimOutSeconds: 0,
      jlAudioOffsetSeconds: 3.0, // extreme L-cut in middle to trigger cumulative drift
      transition: 'cross_dissolve',
      canvasAnnotations: [],
    },
    'fuzz-shot-3': {
      shotCardId: 'fuzz-shot-3',
      trimInSeconds: 0,
      trimOutSeconds: 0,
      jlAudioOffsetSeconds: 0, // expected at vStart of Shot 3, shifted by Shot 2's +3s L-cut!
      transition: 'match_cut',
      canvasAnnotations: [],
    },
    'fuzz-shot-4': {
      shotCardId: 'fuzz-shot-4',
      trimInSeconds: 1.0,
      trimOutSeconds: 1.0,
      jlAudioOffsetSeconds: 3.0, // extreme L-cut on final shot
      transition: 'dip_to_espresso',
      canvasAnnotations: [],
    },
  };

  let xmlHasNoXss = true;
  let xmlHasDoctype = true;
  let otioJsonValid = true;
  let noNegOrInvertedFrames = true;
  let trimInWithinRealSource = true;
  let otioA1SyncedToV1 = true;

  const tNleStart = performance.now();
  for (const fps of [24, 25, 30] as ReadonlyArray<FinishingFps>) {
    const fuzzProfile: ForgeFinishingProfile = {
      ...fixture.finishingProfiles[0],
      fps,
      shot_edit_decisions: fuzzDecisions,
      leitmotif_notes: xssPayload,
    };
    const fuzzPlan: ForgeEpisodePlan = {
      ...fixture.episodePlans[0],
      id: 'ep-fuzz-1',
      title: xssPayload,
    };
    const input = {
      seriesTitle: xssPayload,
      seriesSlug: 'glass-meridian',
      episodePlan: fuzzPlan,
      shots: fuzzShots,
      takes: [],
      finishing: fuzzProfile,
    };

    const effectiveDur1 = computeEffectiveShotDuration(fuzzShots[0], fuzzDecisions['fuzz-shot-1']);
    if (effectiveDur1 < 0.5) {
      noNegOrInvertedFrames = false;
    }

    const otio = exportEpisodeToOpenTimelineIO(input);
    const xml = exportEpisodeToPremiereResolveXml(input);
    const edl = exportEpisodeToCmx3600Edl(input);

    // 1. Validate OTIO JSON + RationalTime non-negative + trimIn vs source bounds + A1 drift
    try {
      const parsedOtio = JSON.parse(otio.content) as {
        tracks: {
          children: Array<{
            name: string;
            children: Array<{
              OTIO_SCHEMA: string;
              source_range?: {
                start_time: { value: number; rate: number };
                duration: { value: number; rate: number };
              };
            }>;
          }>;
        };
      };
      const v1 = parsedOtio.tracks.children.find((t) => t.name === 'V1_Picture');
      const a1 = parsedOtio.tracks.children.find((t) => t.name === 'A1_Dialogue_JL');
      if (!v1 || !a1) {
        otioJsonValid = false;
      } else {
        for (const clip of v1.children) {
          const st = clip.source_range?.start_time.value ?? -1;
          const dur = clip.source_range?.duration.value ?? -1;
          if (st < 0 || dur <= 0 || !Number.isFinite(st) || !Number.isFinite(dur)) {
            noNegOrInvertedFrames = false;
          }
        }
        // Check Shot 1: trimInFrames (10*fps) exceeds real source clip duration (4*fps)!
        const shot1Start = v1.children[0]?.source_range?.start_time.value ?? 0;
        if (shot1Start >= fuzzShots[0].duration_seconds * fps) {
          trimInWithinRealSource = false;
        }
        // Check A1 cumulative drift across A1_Dialogue_JL and A1_Dialogue_Overlap tracks
        const dialogueTracks = parsedOtio.tracks.children.filter(
          (t) => t.name === 'A1_Dialogue_JL' || t.name === 'A1_Dialogue_Overlap'
        );
        const clipStartByShotNumber = new Map<number, number>();
        for (const track of dialogueTracks) {
          let cursor = 0;
          for (const item of track.children) {
            const dur = item.source_range?.duration.value ?? 0;
            if (item.OTIO_SCHEMA === 'Clip.2') {
              const meta = (
                item as { metadata?: { fableforge?: { shot_number?: number } } }
              ).metadata?.fableforge;
              if (typeof meta?.shot_number === 'number') {
                clipStartByShotNumber.set(meta.shot_number, cursor);
              }
            }
            cursor += dur;
          }
        }
        const shot3ExpectedV1Start =
          (v1.children[0]?.source_range?.duration.value ?? 0) +
          (v1.children[1]?.source_range?.duration.value ?? 0);
        if (clipStartByShotNumber.get(3) !== shot3ExpectedV1Start) {
          otioA1SyncedToV1 = false;
        }
      }
    } catch (err) {
      otioJsonValid = false;
      recordBug(
        `src/lib/forge/nle-exporter.ts:188-396 — exportEpisodeToOpenTimelineIO emitted invalid JSON at ${fps}fps: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    // 2. Validate XML DOCTYPE, escaping (<script>, raw & , raw ]]>), and <in>/<out> frames
    if (!xml.content.includes('<!DOCTYPE xmeml>')) {
      xmlHasDoctype = false;
    }
    const rawAmpMatches = xml.content.match(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g);
    if (
      xml.content.includes('<script>') ||
      xml.content.includes(']]>') ||
      (rawAmpMatches !== null && rawAmpMatches.length > 0)
    ) {
      xmlHasNoXss = false;
    }

    const inOutRegex = /<in>(-?\d+|NaN)<\/in>\s*<out>(-?\d+|NaN)<\/out>/g;
    let inOutMatch: RegExpExecArray | null = inOutRegex.exec(xml.content);
    let inOutSeen = 0;
    while (inOutMatch !== null) {
      const inVal = Number(inOutMatch[1]);
      const outVal = Number(inOutMatch[2]);
      // Skip marker point entries (<in>0</in><out>-1</out>)
      if (!(inVal === 0 && outVal === -1)) {
        inOutSeen += 1;
        if (!Number.isFinite(inVal) || !Number.isFinite(outVal) || inVal < 0 || outVal <= inVal) {
          noNegOrInvertedFrames = false;
        }
      }
      inOutMatch = inOutRegex.exec(xml.content);
    }
    if (inOutSeen === 0) {
      noNegOrInvertedFrames = false;
    }

    // Validate EDL basic integrity
    if (!edl.content.includes('FCM: NON-DROP FRAME') || edl.clipCount !== 4) {
      noNegOrInvertedFrames = false;
    }
  }
  const tNleEnd = performance.now();
  metrics.nleFuzz3FpsMs = Number((tNleEnd - tNleStart).toFixed(2));

  // EDL newline injection probe
  const edlInjected = exportEpisodeToCmx3600Edl({
    seriesTitle: 'Test\n002  AX V C 00:00:00:00 00:00:01:00 01:00:00:00 01:00:01:00',
    seriesSlug: 'glass-meridian',
    episodePlan: fixture.episodePlans[0],
    shots: [fuzzShots[1]],
    takes: [],
    finishing: fixture.finishingProfiles[0],
  });
  const edlLines = edlInjected.content.split('\n');
  const injectedEdlEventLines = edlLines.filter((line) => /^\d{3}\s+AX\s+V/.test(line)).length;
  check(
    injectedEdlEventLines === 1,
    'CMX3600 EDL sanitizes newlines in seriesTitle and human_craft_note',
    `src/lib/forge/nle-exporter.ts:545-569 — embedded newlines in seriesTitle/human_craft_note emit ${injectedEdlEventLines} EDL event lines instead of 1 (CMX 3600 event-list injection).`
  );

  // NaN trim/duration probe on NLE exporters
  const nanNleInput = {
    seriesTitle: 'Non-Finite Probe',
    seriesSlug: 'non-finite-probe',
    episodePlan: fixture.episodePlans[0],
    shots: [{ ...fixture.shotCards[0], id: 'nan-shot', duration_seconds: Number.NaN }],
    takes: [],
    finishing: {
      ...fixture.finishingProfiles[0],
      fps: 24 as FinishingFps,
      shot_edit_decisions: {
        'nan-shot': {
          shotCardId: 'nan-shot',
          trimInSeconds: Number.NaN,
          trimOutSeconds: 0,
          jlAudioOffsetSeconds: Number.NaN,
          transition: 'hard_cut' as ShotTransitionKind,
          canvasAnnotations: [],
        },
      },
    },
  };
  const nanXml = exportEpisodeToPremiereResolveXml(nanNleInput);
  const nanSmpte = formatSmpteTimecode(Number.NaN, 24);
  check(
    !nanXml.content.includes('NaN') && !nanSmpte.includes('NaN'),
    'NLE XML exporter and formatSmpteTimecode guard against NaN inputs',
    'src/lib/forge/nle-exporter.ts:42,149-153,225,427 — NaN in shot.duration_seconds, decision.trimInSeconds, decision.jlAudioOffsetSeconds, or formatSmpteTimecode leaks literal "NaN" into XML/EDL (and null into OTIO JSON).'
  );

  // XML 1.0 illegal control char probe (NUL / BEL)
  const ctrlXml = exportEpisodeToPremiereResolveXml({
    seriesTitle: 'Ctrl\u0000\u0007Probe',
    seriesSlug: 'ctrl-probe',
    episodePlan: fixture.episodePlans[0],
    shots: [{ ...fixture.shotCards[0], id: 'ctrl-shot', scene_slugline: 'INT. \u0000BELL\u0007' }],
    takes: [],
    finishing: { ...fixture.finishingProfiles[0], fps: 24 as FinishingFps, shot_edit_decisions: {} },
  });
  check(
    !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(ctrlXml.content),
    'Premiere/Resolve XML strips illegal XML 1.0 control characters',
    'src/lib/forge/nle-exporter.ts:29-36 — escapeXml does not strip XML 1.0 illegal control characters (\\x00-\\x08, \\x0B, \\x0C, \\x0E-\\x1F), which cause strict XML parsers to reject the exported .xml file.'
  );

  // XML single-track overlap probe for J-cut (-3s on Shot 2)
  const overlapXml = exportEpisodeToPremiereResolveXml({
    seriesTitle: 'Overlap Probe',
    seriesSlug: 'overlap-probe',
    episodePlan: fixture.episodePlans[0],
    shots: [
      { ...fixture.shotCards[0], id: 'ov-1', shot_number: 1, duration_seconds: 4.0 },
      { ...fixture.shotCards[1], id: 'ov-2', shot_number: 2, duration_seconds: 4.0 },
    ],
    takes: [],
    finishing: {
      ...fixture.finishingProfiles[0],
      fps: 24 as FinishingFps,
      shot_edit_decisions: {
        'ov-1': {
          shotCardId: 'ov-1',
          trimInSeconds: 0,
          trimOutSeconds: 0,
          jlAudioOffsetSeconds: 0,
          transition: 'hard_cut',
          canvasAnnotations: [],
        },
        'ov-2': {
          shotCardId: 'ov-2',
          trimInSeconds: 0,
          trimOutSeconds: 0,
          jlAudioOffsetSeconds: -3.0,
          transition: 'hard_cut',
          canvasAnnotations: [],
        },
      },
    },
  });
  const a1TrackMatch = /<audio>\s*<track>([\s\S]*?)<\/track>/.exec(overlapXml.content);
  const a1Ranges: Array<{ start: number; end: number }> = [];
  if (a1TrackMatch) {
    const clipRangeRe = /<start>(\d+)<\/start>\s*<end>(\d+)<\/end>/g;
    let m: RegExpExecArray | null = clipRangeRe.exec(a1TrackMatch[1]);
    while (m !== null) {
      a1Ranges.push({ start: Number(m[1]), end: Number(m[2]) });
      m = clipRangeRe.exec(a1TrackMatch[1]);
    }
  }
  const hasA1Overlap =
    a1Ranges.length >= 2 && a1Ranges[1].start < a1Ranges[0].end;
  check(
    !hasA1Overlap,
    'Premiere/Resolve XML prevents overlapping J-cut clips on the same A1 audio track',
    'src/lib/forge/nle-exporter.ts:454-473 — J-cut offsets (e.g. -3.0s on Shot 2) place overlapping <clipitem> intervals onto the same A1 <track> (a2 start=24 < a1 end=96) instead of checkerboarding across A1/A2 tracks.'
  );

  check(
    xmlHasDoctype && xmlHasNoXss,
    'Premiere/Resolve XML has <!DOCTYPE xmeml> and escapes XSS/XML payloads (<script>, &, ]]>)'
  );
  check(otioJsonValid, 'OpenTimelineIO export parses cleanly as valid JSON across 24/25/30fps');
  check(
    noNegOrInvertedFrames,
    'NLE exports clamp effective duration >= 0.5s with zero negative RationalTime or inverted <in>/<out>'
  );
  check(
    trimInWithinRealSource,
    'NLE trimInFrames clamped within original shot duration_seconds',
    'src/lib/forge/nle-exporter.ts:149,155,225,425-436 — when trimIn+trimOut > duration_seconds, effective duration clamps to 0.5s, but trimInFrames is NOT clamped to duration_seconds - 0.5s, causing <in>/<out> and inflated <duration>/available_range to exceed the real source clip length.'
  );
  check(
    otioA1SyncedToV1,
    'OTIO A1 dialogue lane maintains sync without cumulative drift on L-cuts',
    'src/lib/forge/nle-exporter.ts:258-310 — single-lane A1 audio cursor pushes all subsequent clips later when an earlier clip has a positive L-cut offset (+3s), silently dropping J-cuts that land before audioCursor.'
  );

  // =========================================================================
  // 7. comfy-bridge-protocol.ts (immutability, UI-only graph, determinism, $ tokens)
  // =========================================================================
  const starterTemplate = STARTER_COMFY_WORKFLOWS[0].api_graph_json;
  const beforeTemplateSnapshot = JSON.stringify(starterTemplate);
  const inj1 = injectShotIntoComfyApiGraph({
    apiGraph: starterTemplate,
    positivePrompt: 'Moody 35mm neon harbor',
    negativePrompt: 'blurry, watermark',
    seed: 123456,
    steps: 28,
    cfg: 5.5,
    aspectRatio: '2.35:1',
  });
  const inj2 = injectShotIntoComfyApiGraph({
    apiGraph: starterTemplate,
    positivePrompt: 'Moody 35mm neon harbor',
    negativePrompt: 'blurry, watermark',
    seed: 123456,
    steps: 28,
    cfg: 5.5,
    aspectRatio: '2.35:1',
  });
  const afterTemplateSnapshot = JSON.stringify(starterTemplate);

  check(
    beforeTemplateSnapshot === afterTemplateSnapshot,
    'injectShotIntoComfyApiGraph preserves input template JSON immutability'
  );
  check(
    /^[0-9a-f]{64}$/.test(inj1.workflowSha256) && inj1.workflowSha256 === inj2.workflowSha256,
    'injectShotIntoComfyApiGraph produces identical 64-char workflowSha256 across repeated calls'
  );

  const uiOnlyFull = detectComfyApiNodeBindings({ nodes: [], links: [] });
  const uiOnlyNoLinks = detectComfyApiNodeBindings({ nodes: [] });
  const uiOnlyInject = injectShotIntoComfyApiGraph({
    apiGraph: { nodes: [], links: [] },
    positivePrompt: 'test',
    negativePrompt: 'neg',
    seed: 42,
    aspectRatio: '16:9',
  });
  check(
    uiOnlyFull.isUiOnlyGraph === true &&
      typeof uiOnlyFull.error === 'string' &&
      uiOnlyInject.appliedBindings.isUiOnlyGraph === true,
    'UI-only { nodes: [], links: [] } graph detected with isUiOnlyGraph === true'
  );
  check(
    uiOnlyNoLinks.isUiOnlyGraph === true,
    'UI-only { nodes: [] } graph (missing links array) detected with isUiOnlyGraph === true',
    'src/lib/forge/comfy-bridge-protocol.ts:165 — requires BOTH Array.isArray(apiGraph.nodes) && Array.isArray(apiGraph.links); `{ nodes: [] }` alone returns isUiOnlyGraph: false.'
  );

  // Replacement `$` token injection & double substitution probe
  const dollarGraph: Record<string, unknown> = {
    '10': {
      class_type: 'CustomTemplateNode',
      inputs: {
        prompt_tpl: 'PREFIX {{FF_POSITIVE}} | NEG={{FF_NEGATIVE}}',
      },
    },
  };
  const dollarInjected = injectShotIntoComfyApiGraph({
    apiGraph: dollarGraph,
    positivePrompt: 'He holds a $100 bill ($&) {{FF_NEGATIVE}}',
    negativePrompt: 'INJECTED_NEG',
    seed: 7,
    aspectRatio: '16:9',
  });
  const patchedTpl = String(
    ((dollarInjected.patchedGraph['10'] as { inputs: { prompt_tpl: string } }).inputs
      .prompt_tpl)
  );
  check(
    patchedTpl === 'PREFIX He holds a $100 bill ($&) {{FF_NEGATIVE}} | NEG=INJECTED_NEG',
    'replaceTemplateString avoids $-pattern corruption and {{FF_NEGATIVE}} double substitution',
    `src/lib/forge/comfy-bridge-protocol.ts:277-283 — String.replace(re, str) expands "$&" and double-substitutes "{{FF_NEGATIVE}}" inside positivePrompt -> got "${patchedTpl}".`
  );

  // Endpoint validator SSRF / IPv6 loopback check
  const ssrfBlocked =
    !validateComfyEndpointUrl('http://169.254.169.254/latest/meta-data').valid &&
    !validateComfyEndpointUrl('https://10.0.0.5:8188').valid &&
    !validateComfyEndpointUrl('http://user:pass@127.0.0.1:8188').valid &&
    !validateComfyEndpointUrl('javascript:alert(1)').valid;
  const ipv6LoopbackBlocked = !validateComfyEndpointUrl('http://[::1]:8188').valid;
  check(ssrfBlocked, 'validateComfyEndpointUrl blocks SSRF metadata, private IPs, creds, and javascript:');
  check(
    ipv6LoopbackBlocked,
    'validateComfyEndpointUrl strictly restricts cleartext HTTP loopback to 127.0.0.1/localhost (blocks http://[::1]:8188)',
    'src/lib/forge/comfy-bridge-protocol.ts — expected strict 127.0.0.1/localhost loopback allowlist rejecting http://[::1]:8188.'
  );

  // =========================================================================
  // 8. comfy-png-parser.ts fuzz (empty, random, truncated, valid tEXt/iTXt/A1111)
  // =========================================================================
  const originalWarn = console.warn;
  console.warn = () => {
    // Silence expected parser warnings during corrupt-buffer fuzzing.
  };

  let pngCorruptZeroThrows = true;
  let pngCorruptAllNull = true;
  try {
    const randomBytes = new Uint8Array(256);
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(rng() * 256);
    }
    const truncatedMagic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const truncatedChunk = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0xff, 0xff, 0xff, 0xff, // length = 0xFFFFFFFF
      0x74, 0x45, 0x58, 0x74, // 'tEXt'
    ]);
    const malformedJsonPng = buildSyntheticPng([
      { type: 'tEXt', keyword: 'prompt', text: '{broken json' },
      { type: 'tEXt', keyword: 'workflow', text: '[not an object' },
    ]);
    const cyclicPromptPng = buildSyntheticPng([
      {
        type: 'tEXt',
        keyword: 'prompt',
        text: JSON.stringify({
          '1': {
            class_type: 'KSampler',
            inputs: { seed: 77, steps: 20, cfg: 7, sampler_name: 'euler', positive: ['2', 0] },
          },
          '2': { class_type: 'CLIPTextEncode', inputs: { conditioning: ['3', 0] } },
          '3': { class_type: 'CLIPTextEncode', inputs: { conditioning: ['2', 0] } },
        }),
      },
    ]);
    const protoPng = buildSyntheticPng([
      { type: 'tEXt', keyword: '__proto__', text: '{"polluted":true}' },
      { type: 'tEXt', keyword: 'toString', text: 'override' },
    ]);
    const invalidUtf8Payload = concatBytes([
      new TextEncoder().encode('Description'),
      new Uint8Array([0, 0xff, 0xfe, 0x41, 0x42]),
    ]);
    const invalidUtf8Png = concatBytes([
      truncatedMagic,
      buildPngChunk('tEXt', invalidUtf8Payload),
      buildPngChunk('IEND', new Uint8Array(0)),
    ]);

    const corruptCases: ReadonlyArray<{ label: string; bytes: Uint8Array; expectNull: boolean }> = [
      { label: 'empty', bytes: new Uint8Array(0), expectNull: true },
      { label: 'random_non_png', bytes: randomBytes, expectNull: true },
      { label: 'truncated_magic_only', bytes: truncatedMagic, expectNull: true },
      { label: 'truncated_huge_chunk_len', bytes: truncatedChunk, expectNull: true },
      { label: 'malformed_json_chunks', bytes: malformedJsonPng, expectNull: true },
      { label: 'proto_keywords', bytes: protoPng, expectNull: true },
      { label: 'cyclic_prompt_graph', bytes: cyclicPromptPng, expectNull: false },
      { label: 'invalid_utf8_description', bytes: invalidUtf8Png, expectNull: false },
    ];

    for (const testCase of corruptCases) {
      const parsed = await parseComfyPngFile(
        makeFileFromBytes(testCase.bytes, `${testCase.label}.png`)
      );
      if (testCase.expectNull && parsed !== null) {
        pngCorruptAllNull = false;
      }
      if (!testCase.expectNull && parsed === null) {
        pngCorruptAllNull = false;
      }
    }
  } catch (err) {
    pngCorruptZeroThrows = false;
    recordBug(
      `src/lib/comfy-png-parser.ts: parseComfyPngFile threw on corrupt PNG input: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    console.warn = originalWarn;
  }

  check(
    pngCorruptZeroThrows && pngCorruptAllNull,
    'comfy-png-parser handles empty/random/truncated/malformed/cyclic/UTF-8 PNG buffers without crashing'
  );

  // Valid ComfyUI tEXt prompt chunk
  const validComfyPromptJson = JSON.stringify({
    '1': {
      class_type: 'CheckpointLoaderSimple',
      inputs: { ckpt_name: 'flux1-dev-fp8.safetensors' },
    },
    '2': {
      class_type: 'CLIPTextEncode',
      inputs: { text: 'Anamorphic glass bridge at dusk, 35mm grain' },
    },
    '3': {
      class_type: 'CLIPTextEncode',
      inputs: { text: 'blurry, lowres, watermark' },
    },
    '4': {
      class_type: 'KSampler',
      inputs: {
        seed: 987654321,
        steps: 28,
        cfg: 4.5,
        sampler_name: 'euler',
        positive: ['2', 0],
        negative: ['3', 0],
      },
    },
  });
  const validComfyPng = buildSyntheticPng([
    { type: 'tEXt', keyword: 'prompt', text: validComfyPromptJson },
  ]);
  const parsedComfy = await parseComfyPngFile(
    makeFileFromBytes(validComfyPng, 'valid-comfy.png')
  );
  check(
    parsedComfy !== null &&
      parsedComfy.source === 'comfyui' &&
      parsedComfy.positivePrompt === 'Anamorphic glass bridge at dusk, 35mm grain' &&
      parsedComfy.negativePrompt === 'blurry, lowres, watermark' &&
      parsedComfy.seed === '987654321' &&
      parsedComfy.steps === 28 &&
      parsedComfy.cfg === 4.5 &&
      parsedComfy.sampler === 'euler' &&
      parsedComfy.model === 'flux1-dev-fp8.safetensors',
    'comfy-png-parser extracts full ComfyUI tEXt prompt metadata accurately'
  );

  // Valid ComfyUI iTXt chunk (UTF-8)
  const validItxtPng = buildSyntheticPng([
    { type: 'iTXt', keyword: 'prompt', text: validComfyPromptJson },
  ]);
  const parsedItxt = await parseComfyPngFile(
    makeFileFromBytes(validItxtPng, 'valid-comfy-itxt.png')
  );
  check(
    parsedItxt !== null && parsedItxt.source === 'comfyui' && parsedItxt.seed === '987654321',
    'comfy-png-parser extracts uncompressed ComfyUI iTXt prompt metadata accurately'
  );

  // Valid A1111 tEXt parameters chunk
  const validA1111Params = [
    'Cinematic portrait in warm sodium vapor rain, 35mm Kodak 2383',
    'Negative prompt: cartoon, plastic skin, watermark',
    'Steps: 30, Sampler: DPM++ 2M Karras, CFG scale: 6.5, Seed: 424242, Size: 1280x720, Model: juggernautXL_v9',
  ].join('\n');
  const validA1111Png = buildSyntheticPng([
    { type: 'tEXt', keyword: 'parameters', text: validA1111Params },
  ]);
  const parsedA1111 = await parseComfyPngFile(
    makeFileFromBytes(validA1111Png, 'valid-a1111.png')
  );
  check(
    parsedA1111 !== null &&
      parsedA1111.source === 'automatic1111' &&
      parsedA1111.positivePrompt === 'Cinematic portrait in warm sodium vapor rain, 35mm Kodak 2383' &&
      parsedA1111.negativePrompt === 'cartoon, plastic skin, watermark' &&
      parsedA1111.steps === 30 &&
      parsedA1111.sampler === 'DPM++ 2M Karras' &&
      parsedA1111.cfg === 6.5 &&
      parsedA1111.seed === '424242' &&
      parsedA1111.model === 'juggernautXL_v9',
    'comfy-png-parser extracts A1111 parameters tEXt metadata accurately'
  );

  // Small seed probe in UI workflow JSON (val > 1000 gap)
  const smallSeedWorkflowPng = buildSyntheticPng([
    {
      type: 'tEXt',
      keyword: 'workflow',
      text: JSON.stringify({
        nodes: [
          {
            id: 1,
            type: 'KSampler',
            widgets_values: [42, 'fixed', 20, 7.0, 'euler', 'normal', 1],
          },
          { id: 2, type: 'CLIPTextEncode', title: 'Positive', widgets_values: ['Starlight hall'] },
        ],
      }),
    },
  ]);
  const parsedSmallSeed = await parseComfyPngFile(
    makeFileFromBytes(smallSeedWorkflowPng, 'small-seed-workflow.png')
  );
  check(
    parsedSmallSeed?.seed === '42',
    'comfy-png-parser extracts small seeds (<= 1000) from UI workflow KSampler widgets_values',
    'src/lib/comfy-png-parser.ts:325 — `val > 1000` filter drops valid small seeds 0..1000 (e.g. seed 42) when falling back to ComfyUI UI workflow JSON.'
  );

  // Also sanity check AspectRatio constant usage to keep fixture realistic
  metrics.aspectRatiosCovered = ASPECT_RATIOS.length;

  return {
    suite: 'engine-fuzz-360-shot',
    passed,
    failed,
    metrics,
    bugsFound,
  };
}
