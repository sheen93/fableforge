'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FocusEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  Aperture,
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  FileImage,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Mic,
  Music2,
  Pencil,
  Plus,
  Save,
  Scissors,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { TierUnlockCard } from '@/components/shared/TierUnlockCard';
import { SafeImage } from '@/components/ui/SafeImage';
import { parseComfyPngFile } from '@/lib/comfy-png-parser';
import {
  ARMORY_STYLE_GROUPS,
  BUILTIN_ARMORY_STYLE_GALLERY,
  type ArmoryStyleGroup,
  type ArmoryStylePreset,
} from '@/lib/forge/armory-style-gallery';
import {
  ODIN_PREBUILT_VOICES,
  ODIN_TTS_SPARK_COST,
  normalizeOdinVoiceName,
} from '@/lib/forge/odin-audio-studio';
import {
  BEAT_ROLE_VFX_ENVELOPES,
  autoSplitCharacterAnatomyTiers,
  type BeatRoleVfxEnvelope,
} from '@/lib/forge/odin-sequence-compiler';
import { WORLD_ASSET_STYLIZE_SPARK_COST } from '@/lib/forge/spark-credit-pricing';
import { dispatchSparkWalletUpdated } from '@/lib/forge/use-spark-wallet';
import { getByokHeaderForProvider } from '@/lib/storage/byok-vault';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import type {
  BeatVfxRoleRule,
  BeatVfxRulesMap,
  CharacterAnatomyTiers,
  CharacterReferenceSheet,
  CharacterVoiceProfile,
  ForgeAssetType,
  ForgeBeatRole,
  ForgeCameraLutRules,
  ForgeReferenceBindingMode,
  ForgeStateVariant,
  ForgeWorldAsset,
  ForgeWorldAssetDraftInput,
  WorldVaultPanelProps,
} from '@/lib/types/phase5-episodic-forge.types';

type FilterTabId = 'all' | ForgeAssetType;

interface FilterTabDef {
  id: FilterTabId;
  label: string;
}

const FILTER_TABS: FilterTabDef[] = [
  { id: 'all', label: 'All Assets' },
  { id: 'character', label: 'Characters' },
  { id: 'location', label: 'Locations & Sets' },
  { id: 'prop', label: 'Props' },
  { id: 'lens_lut', label: 'Virtual Lens & LUTs' },
  { id: 'sound_motif', label: 'Sound Motifs' },
];

const ASSET_TYPE_META: Record<
  ForgeAssetType,
  { label: string; singular: string; badgeClass: string }
> = {
  character: {
    label: 'Characters',
    singular: 'Character',
    badgeClass: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
  },
  location: {
    label: 'Locations & Sets',
    singular: 'Location & Set',
    badgeClass: 'border-[#DCD9D0] bg-[#F1EFEA] text-[#191817]',
  },
  prop: {
    label: 'Props',
    singular: 'Prop',
    badgeClass: 'border-[#DCD9D0] bg-[#F6F4EF] text-[#57534E]',
  },
  lens_lut: {
    label: 'Virtual Lens & LUTs',
    singular: 'Virtual Lens & LUT',
    badgeClass: 'border-[#C84B31]/25 bg-[#F9ECE8] text-[#A63A22]',
  },
  sound_motif: {
    label: 'Sound Motifs',
    singular: 'Sound Motif',
    badgeClass: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
  },
};

interface LensTemplatePreset {
  id: string;
  name: string;
  summary: string;
  role_tag: string;
  visual_prompt: string;
  negative_prompt: string;
  camera_lut_rules: ForgeCameraLutRules;
}

const LENS_LUT_TEMPLATES: LensTemplatePreset[] = [
  {
    id: 'anamorphic-neo-noir',
    name: '35mm Anamorphic Neo-Noir',
    summary: 'Anamorphic 40mm/75mm flares, Kodak 5219 tungsten grain, wet sodium contrast',
    role_tag: 'Master Anamorphic Optics',
    visual_prompt:
      'Anamorphic 40mm/75mm flares, Kodak 5219 tungsten grain, wet sodium contrast, halation around practical streetlamps, sculpted rain reflections',
    negative_prompt:
      'flat digital lighting, sterile HDR, oversaturated neon plastic, fisheye distortion',
    camera_lut_rules: {
      lensStock: '35mm Anamorphic 40mm / 75mm Prime',
      filmGrain: 'Kodak Vision3 500T 5219 tungsten grain',
      lightingPalette: 'Wet sodium amber vs deep charcoal shadow',
      colorLut: 'Neo-Noir Kodak 2383 Print Emulation',
      aspectGuidance: '2.35:1 anamorphic squeeze with subtle horizontal streak flares',
    },
  },
  {
    id: '16mm-archival-doc',
    name: '16mm Archival Documentary Grain',
    summary: '16mm Cooke Panchro, organic gate weave, natural tungsten/daylight',
    role_tag: 'Verite Archival Stock',
    visual_prompt:
      '16mm Cooke Panchro, organic gate weave, natural tungsten/daylight balance, tactile silver halide grain, intimate observational framing',
    negative_prompt:
      'glossy CGI polish, hyper-smooth gimbal look, artificial studio skin',
    camera_lut_rules: {
      lensStock: 'Super 16mm Cooke Speed Panchro',
      filmGrain: 'Organic 16mm silver halide grain & subtle gate weave',
      lightingPalette: 'Natural tungsten interiors & overcast daylight',
      colorLut: 'Archival Ektachrome Reversal Warmth',
      aspectGuidance: '16:9 or 4:3 intimate documentary framing',
    },
  },
  {
    id: '65mm-architectural-naturalist',
    name: 'Architectural 65mm Naturalist',
    summary: 'Clean rectilinear 65mm, crisp gallery dynamic range, zero distortion',
    role_tag: 'Large Format Gallery Plate',
    visual_prompt:
      'Clean rectilinear 65mm, crisp gallery dynamic range, zero distortion, calm north-light architectural precision, warm alabaster highlights',
    negative_prompt:
      'barrel lens distortion, chromatic aberration, crushed muddy blacks, heavy vignette',
    camera_lut_rules: {
      lensStock: '65mm Rectilinear Large Format Prime',
      filmGrain: 'Ultra-fine 65mm daylight negative texture',
      lightingPalette: 'Diffused alabaster daylight & balanced warm shadows',
      colorLut: 'Naturalist Warm Gallery Tone Curve',
      aspectGuidance: '16:9 or 2.35:1 locked horizon architectural symmetry',
    },
  },
  {
    id: '2d-tv-sakuga-cel',
    name: '2D TV Sakuga Cel',
    summary:
      'Pure hand-drawn black ink linework, crisp flat cel-shading, vibrant broadcast palette',
    role_tag: '2D Broadcast Cel Style',
    visual_prompt:
      'Pure hand-drawn black ink linework, crisp flat cel-shading, vibrant broadcast palette, disciplined TV anime model-sheet proportions, clean keyframe contours',
    negative_prompt:
      '3D CGI, photorealistic, heavy film grain, muddy oil texture, blurry linework',
    camera_lut_rules: {
      lensStock: 'Flat 2D Broadcast Animation Plane',
      filmGrain: 'Zero film grain — clean digital broadcast cel',
      lightingPalette: 'High-clarity daylight cel contrast & crisp rim highlights',
      colorLut: 'Broadcast 2D Anime Cel Palette',
      aspectGuidance: '16:9 or 9:16 crisp hand-drawn sakuga staging',
    },
  },
  {
    id: '2-5d-ink-gouache',
    name: '2.5D Painterly Ink & Gouache',
    summary:
      'Expressive sumi ink contour linework layered over warm gouache wash backgrounds, subtle paper tooth',
    role_tag: 'Painterly Ink & Gouache Style',
    visual_prompt:
      'Expressive sumi ink contour linework layered over warm gouache wash backgrounds, subtle paper tooth, hand-brushed tonal edges, multi-plane storybook depth',
    negative_prompt:
      '3D CGI plastic, glossy airbrush, sterile vector gradients, photorealistic skin',
    camera_lut_rules: {
      lensStock: '2.5D Multi-Plane Painted Background Rig',
      filmGrain: 'Fine cold-press watercolor paper tooth (zero video noise)',
      lightingPalette: 'Dramatic painterly key washes & atmospheric depth haze',
      colorLut: 'Editorial Ink & Gouache Color Script',
      aspectGuidance: '16:9 or 2.35:1 storybook cinema framing',
    },
  },
];

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const val = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return val.toString(16);
  });
}

function renderAssetTypeIcon(assetType: ForgeAssetType, className: string) {
  switch (assetType) {
    case 'character':
      return <UserRound className={className} aria-hidden="true" />;
    case 'location':
      return <MapPin className={className} aria-hidden="true" />;
    case 'prop':
      return <Box className={className} aria-hidden="true" />;
    case 'lens_lut':
      return <Aperture className={className} aria-hidden="true" />;
    case 'sound_motif':
      return <Music2 className={className} aria-hidden="true" />;
  }
}

function buildCopyPromptToken(asset: ForgeWorldAsset): string {
  const parts: string[] = [];
  const header = asset.role_tag.trim()
    ? `[${asset.name} · ${asset.role_tag.trim()}]`
    : `[${asset.name}]`;
  parts.push(header);

  if (asset.visual_prompt.trim()) {
    parts.push(asset.visual_prompt.trim());
  }

  if (asset.asset_type === 'lens_lut') {
    const rules = asset.camera_lut_rules;
    const ruleBits = [
      rules.lensStock ? `Lens: ${rules.lensStock}` : '',
      rules.filmGrain ? `Grain: ${rules.filmGrain}` : '',
      rules.lightingPalette ? `Light: ${rules.lightingPalette}` : '',
      rules.colorLut ? `LUT: ${rules.colorLut}` : '',
    ].filter(Boolean);
    if (ruleBits.length > 0) {
      parts.push(ruleBits.join(' | '));
    }
  }

  if (asset.asset_type === 'sound_motif' && asset.voice_profile?.trim()) {
    parts.push(`Sonic Motif: ${asset.voice_profile.trim()}`);
  }

  if (asset.seed_lock?.trim()) {
    parts.push(asset.seed_lock.trim());
  }

  if (asset.model_checkpoint?.trim()) {
    parts.push(`Model: ${asset.model_checkpoint.trim()}`);
  }

  if (asset.lora_hash?.trim()) {
    parts.push(`LoRA: ${asset.lora_hash.trim()}`);
  }

  if (asset.negative_prompt.trim()) {
    parts.push(`--no ${asset.negative_prompt.trim()}`);
  }

  return parts.join(' — ');
}

type CharacterTurnaroundSlot = 'front' | 'three_quarter' | 'expression';

interface TurnaroundSlotMeta {
  slot: CharacterTurnaroundSlot;
  field: 'frontImageUrl' | 'threeQuarterImageUrl' | 'expressionSheetUrl';
  label: string;
  placeholder: string;
  directive: string;
}

const CHARACTER_TURNAROUND_SLOTS: ReadonlyArray<TurnaroundSlotMeta> = [
  {
    slot: 'front',
    field: 'frontImageUrl',
    label: 'Front Portrait',
    placeholder: 'https://... front portrait URL',
    directive:
      'Clean centered front-facing portrait turnaround plate, neutral calm expression, flat even studio lighting, clean warm alabaster backdrop, locked character design.',
  },
  {
    slot: 'three_quarter',
    field: 'threeQuarterImageUrl',
    label: '3/4 Action Profile',
    placeholder: 'https://... 3/4 action profile URL',
    directive:
      'Three-quarter action profile turnaround plate showing clear silhouette, posture, and wardrobe construction details on a clean neutral backdrop, locked character design.',
  },
  {
    slot: 'expression',
    field: 'expressionSheetUrl',
    label: 'Expression Sheet',
    placeholder: 'https://... expression sheet URL',
    directive:
      'Multi-expression character sheet showing neutral, subtle smirk, determined, and surprised faces side by side on a neutral backdrop, consistent linework and hair.',
  },
];

const SAFE_AUDIO_DATA_URL_RE =
  /^data:audio\/(?:wav|x-wav|mpeg|mp3|ogg);base64,[A-Za-z0-9+/=]+$/;
const MAX_AUDIO_DATA_URL_CHARS = 22_000_000;

function isValidHttpsReferenceUrl(raw: string | undefined): boolean {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return false;
  return /^https:\/\//i.test(trimmed) && isSafeExternalHttpUrl(trimmed);
}

function isValidSafeAudioDataUrl(raw: string | undefined): boolean {
  const trimmed = raw?.trim() ?? '';
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_AUDIO_DATA_URL_CHARS &&
    SAFE_AUDIO_DATA_URL_RE.test(trimmed)
  );
}

function countCharacterReferenceAngles(
  sheet: CharacterReferenceSheet | undefined
): number {
  if (!sheet) return 0;
  let count = 0;
  if (isValidHttpsReferenceUrl(sheet.frontImageUrl)) count += 1;
  if (isValidHttpsReferenceUrl(sheet.threeQuarterImageUrl)) count += 1;
  if (isValidHttpsReferenceUrl(sheet.expressionSheetUrl)) count += 1;
  return count;
}

function sanitizeClientErrorCopy(raw: string, fallback: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return fallback;
  const redacted = cleaned.replace(
    /\b[A-Z0-9_]*(?:API_KEY|SERVICE_ROLE_KEY|SECRET_KEY|ACCESS_TOKEN|WEBHOOK_SECRET)\b/g,
    'provider configuration'
  );
  return redacted || fallback;
}

function sanitizeReferenceSheet(
  sheet: CharacterReferenceSheet
): CharacterReferenceSheet {
  const next: CharacterReferenceSheet = {};
  const front = sheet.frontImageUrl?.trim();
  const threeQuarter = sheet.threeQuarterImageUrl?.trim();
  const expression = sheet.expressionSheetUrl?.trim();
  const clip = sheet.referenceClipUrl?.trim();
  const voiceId = sheet.elementVoiceId?.trim();
  if (front) next.frontImageUrl = front;
  if (threeQuarter) next.threeQuarterImageUrl = threeQuarter;
  if (expression) next.expressionSheetUrl = expression;
  if (clip) next.referenceClipUrl = clip;
  if (voiceId) next.elementVoiceId = voiceId;
  return next;
}

function sanitizeCharacterVoiceProfileDraft(
  profile: CharacterVoiceProfile | undefined
): CharacterVoiceProfile {
  if (!profile) return {};
  const next: CharacterVoiceProfile = {};
  const voiceName = profile.voiceName?.trim();
  const customVoiceId = profile.customVoiceId?.trim().slice(0, 120);
  const actingStyleCue = profile.actingStyleCue?.trim().slice(0, 240);
  const sampleAudioUrl = profile.sampleAudioUrl?.trim();
  if (voiceName) next.voiceName = normalizeOdinVoiceName(voiceName);
  if (customVoiceId) next.customVoiceId = customVoiceId;
  if (actingStyleCue) next.actingStyleCue = actingStyleCue;
  if (sampleAudioUrl && isValidHttpsReferenceUrl(sampleAudioUrl)) {
    next.sampleAudioUrl = sampleAudioUrl;
  }
  return next;
}

function hasLockedVoiceProfile(
  profile: CharacterVoiceProfile | undefined
): boolean {
  if (!profile) return false;
  return Boolean(profile.customVoiceId?.trim() || profile.voiceName?.trim());
}

function getLockedVoiceDisplayLabel(
  profile: CharacterVoiceProfile | undefined
): string {
  if (!profile) return '';
  return profile.customVoiceId?.trim() || profile.voiceName?.trim() || '';
}

const MAX_STYLIZE_SOURCE_EDGE_PX = 1536;
const MAX_STYLIZE_SOURCE_BYTES = 15 * 1024 * 1024;
const SAFE_IMAGE_DATA_URL_RE =
  /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

const REFERENCE_BINDING_MODES: ReadonlyArray<{
  value: ForgeReferenceBindingMode;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    value: 'stylized_element_sheet',
    label: 'Stylized 2D @Element Sheet',
    shortLabel: '@Element Sheet',
    hint: 'Binds the redrawn 2D model sheet for clean style-locked character identity.',
  },
  {
    value: 'decoupled_image_tag',
    label: 'Decoupled @Image1 Tag',
    shortLabel: '@Image1 Tag',
    hint: 'Passes the reference image through @Image1 decoupled from @Element locks.',
  },
  {
    value: 'text_only',
    label: 'Text Only',
    shortLabel: 'Text Only',
    hint: 'Skips image references and compiles strictly from framing-scoped anatomy text.',
  },
];

const ARMORY_STYLE_GROUP_OPTIONS: ReadonlyArray<{
  key: ArmoryStyleGroup;
  label: string;
  presets: ReadonlyArray<ArmoryStylePreset>;
}> = ARMORY_STYLE_GROUPS.filter(
  (group): group is { key: ArmoryStyleGroup; label: string } => group.key !== 'all'
).map((group) => ({
  key: group.key,
  label: group.label,
  presets: BUILTIN_ARMORY_STYLE_GALLERY.filter((preset) => preset.group === group.key),
}));

const DEFAULT_STYLIZE_PRESET_ID =
  BUILTIN_ARMORY_STYLE_GALLERY[0]?.id ?? 'style-modern-tv-sakuga';

interface SourcePhotoPayload {
  dataUrl: string;
  width: number;
  height: number;
  mimeType: 'image/webp' | 'image/jpeg';
  name: string;
}

interface SlicedTurnaroundPanel {
  slot: CharacterTurnaroundSlot;
  field: 'frontImageUrl' | 'threeQuarterImageUrl' | 'expressionSheetUrl';
  label: string;
  dataUrl: string;
  mimeType: 'image/webp' | 'image/jpeg';
  ext: 'webp' | 'jpg';
  width: number;
  height: number;
}

function getBindingModeShortLabel(mode: ForgeReferenceBindingMode | undefined): string {
  const matched = REFERENCE_BINDING_MODES.find((entry) => entry.value === mode);
  return matched?.shortLabel ?? '@Element Sheet';
}

function isValidImagePreviewSrc(raw: string | null | undefined): boolean {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return false;
  return isValidHttpsReferenceUrl(trimmed) || SAFE_IMAGE_DATA_URL_RE.test(trimmed);
}

function exportCanvasWebpWithJpegFallback(
  canvas: HTMLCanvasElement,
  quality = 0.88
): { dataUrl: string; mimeType: 'image/webp' | 'image/jpeg'; ext: 'webp' | 'jpg' } {
  const webpDataUrl = canvas.toDataURL('image/webp', quality);
  if (webpDataUrl.startsWith('data:image/webp;base64,')) {
    return { dataUrl: webpDataUrl, mimeType: 'image/webp', ext: 'webp' };
  }
  const jpegDataUrl = canvas.toDataURL('image/jpeg', quality);
  return { dataUrl: jpegDataUrl, mimeType: 'image/jpeg', ext: 'jpg' };
}

function loadImageElement(src: string, useCorsAnonymous: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (useCorsAnonymous) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('Could not decode image data. The file may be corrupted or blocked.'));
    img.src = src;
  });
}

async function downscaleImageFileToDataUrl(file: File): Promise<SourcePhotoPayload> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPEG, or WebP).');
  }
  if (file.size <= 0) {
    throw new Error('The selected image file is empty.');
  }
  if (file.size > MAX_STYLIZE_SOURCE_BYTES) {
    throw new Error('Source photo must be 15 MB or smaller before downscaling.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl, false);
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    if (!natW || !natH || natW <= 0 || natH <= 0) {
      throw new Error('This image appears corrupted or unreadable.');
    }

    const scale = Math.min(1, MAX_STYLIZE_SOURCE_EDGE_PX / Math.max(natW, natH));
    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas context is unavailable for EXIF stripping.');
    }

    // Redrawing onto a fresh canvas strips embedded EXIF/GPS metadata.
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const exported = exportCanvasWebpWithJpegFallback(canvas, 0.88);
    if (!SAFE_IMAGE_DATA_URL_RE.test(exported.dataUrl)) {
      throw new Error('Could not encode the downscaled photo in this browser.');
    }

    return {
      dataUrl: exported.dataUrl,
      width: targetW,
      height: targetH,
      mimeType: exported.mimeType,
      name: file.name || 'pasted-photo',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function sliceTurnaroundSheetIntoPanels(
  sourceUrl: string
): Promise<SlicedTurnaroundPanel[]> {
  const trimmed = sourceUrl.trim();
  if (!trimmed) {
    throw new Error('Generate or enter a 16:9 turnaround sheet URL first.');
  }

  const isDataUrl = trimmed.startsWith('data:image/');
  const img = await loadImageElement(trimmed, !isDataUrl);
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  if (!natW || !natH || natW < 3) {
    throw new Error('Turnaround sheet dimensions are invalid for 3-panel slicing.');
  }

  const baseWidth = Math.floor(natW / 3);
  const slices: ReadonlyArray<{
    slot: CharacterTurnaroundSlot;
    field: 'frontImageUrl' | 'threeQuarterImageUrl' | 'expressionSheetUrl';
    label: string;
    sx: number;
    sw: number;
  }> = [
    {
      slot: 'front',
      field: 'frontImageUrl',
      label: 'Front Full-Body',
      sx: 0,
      sw: baseWidth,
    },
    {
      slot: 'three_quarter',
      field: 'threeQuarterImageUrl',
      label: '3/4 Action Stance',
      sx: baseWidth,
      sw: baseWidth,
    },
    {
      slot: 'expression',
      field: 'expressionSheetUrl',
      label: '3-Expression Strip',
      sx: baseWidth * 2,
      sw: natW - baseWidth * 2,
    },
  ];

  const results: SlicedTurnaroundPanel[] = [];
  try {
    for (const slice of slices) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, slice.sw);
      canvas.height = Math.max(1, natH);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Browser canvas context is unavailable for slicing.');
      }
      ctx.drawImage(
        img,
        slice.sx,
        0,
        slice.sw,
        natH,
        0,
        0,
        canvas.width,
        canvas.height
      );
      const exported = exportCanvasWebpWithJpegFallback(canvas, 0.9);
      results.push({
        slot: slice.slot,
        field: slice.field,
        label: slice.label,
        dataUrl: exported.dataUrl,
        mimeType: exported.mimeType,
        ext: exported.ext,
        width: canvas.width,
        height: canvas.height,
      });
    }
    return results;
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === 'SecurityError' || /tainted|cross-origin/i.test(err.message))
    ) {
      throw new Error(
        'This remote image host blocked cross-origin canvas slicing (CORS). Download the sheet to crop locally, or paste direct HTTPS panel URLs into the 3 slots below.'
      );
    }
    throw err;
  }
}

function sanitizeAnatomyTiersDraft(
  tiers: CharacterAnatomyTiers | undefined
): CharacterAnatomyTiers {
  if (!tiers) return {};
  const next: CharacterAnatomyTiers = {};
  const head = tiers.head?.trim().slice(0, 800);
  const upperTorso = tiers.upperTorso?.trim().slice(0, 1200);
  const fullBody = tiers.fullBody?.trim().slice(0, 1600);
  if (head) next.head = head;
  if (upperTorso) next.upperTorso = upperTorso;
  if (fullBody) next.fullBody = fullBody;
  return next;
}

function countAnatomyTiersFilled(tiers: CharacterAnatomyTiers | undefined): number {
  if (!tiers) return 0;
  let count = 0;
  if (tiers.head?.trim()) count += 1;
  if (tiers.upperTorso?.trim()) count += 1;
  if (tiers.fullBody?.trim()) count += 1;
  return count;
}

function parseTokenListInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,\n]+/)) {
    const clean = part.trim().slice(0, 60);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 16) break;
  }
  return out;
}

function sanitizeBeatVfxRulesDraft(
  rules: BeatVfxRulesMap | undefined
): BeatVfxRulesMap {
  if (!rules) return {};
  const next: BeatVfxRulesMap = {};
  for (const envelope of BEAT_ROLE_VFX_ENVELOPES) {
    const rawRule = rules[envelope.role];
    if (!rawRule) continue;
    const suppressTokens = parseTokenListInput(
      (rawRule.suppressTokens ?? []).join(', ')
    );
    const allowTokens = parseTokenListInput(
      (rawRule.allowTokens ?? []).join(', ')
    );
    const directive = rawRule.directive?.trim().slice(0, 240);
    if (suppressTokens.length === 0 && allowTokens.length === 0 && !directive) {
      continue;
    }
    const cleaned: BeatVfxRoleRule = {};
    if (suppressTokens.length > 0) cleaned.suppressTokens = suppressTokens;
    if (allowTokens.length > 0) cleaned.allowTokens = allowTokens;
    if (directive) cleaned.directive = directive;
    next[envelope.role] = cleaned;
  }
  return next;
}

function countBeatVfxOverrides(rules: BeatVfxRulesMap | undefined): number {
  if (!rules) return 0;
  return Object.keys(sanitizeBeatVfxRulesDraft(rules)).length;
}

function sanitizeElementSheetUrls(urls: string[] | undefined): string[] {
  if (!Array.isArray(urls)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of urls) {
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 8) break;
  }
  return out;
}

function buildBeatVfxSummaryBadge(envelope: BeatRoleVfxEnvelope): {
  label: string;
  className: string;
} {
  if (envelope.suppressPrematureVfx) {
    return {
      label: 'Default: Clamped (zero fire/sparks/aura)',
      className: 'border-[#C84B31]/25 bg-[#F9ECE8] text-[#A63A22]',
    };
  }
  if (envelope.requiresSnapbackLock) {
    return {
      label: 'Default: End-frame snapback lock',
      className: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
    };
  }
  if (envelope.role === 'impact_apex') {
    return {
      label: 'Default: Kinetic flash & shockwave allowed',
      className: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
    };
  }
  return {
    label: 'Default: Standard VFX allowed',
    className: 'border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E]',
  };
}

interface AssetFormState {
  editingId: string | null;
  asset_type: ForgeAssetType;
  name: string;
  role_tag: string;
  visual_prompt: string;
  negative_prompt: string;
  seed_lock: string;
  model_checkpoint: string;
  lora_hash: string;
  voice_profile: string;
  voice_profile_json: CharacterVoiceProfile;
  reference_image_url: string;
  reference_sheet_json: CharacterReferenceSheet;
  raw_source_photo_url: string;
  stylized_turnaround_url: string;
  element_sheet_urls: string[];
  reference_binding_mode: ForgeReferenceBindingMode;
  anatomy_tiers_json: CharacterAnatomyTiers;
  beat_vfx_rules_json: BeatVfxRulesMap;
  state_variants: ForgeStateVariant[];
  camera_lut_rules: ForgeCameraLutRules;
  sort_order: number;
}

function createEmptyAssetForm(
  assetType: ForgeAssetType,
  nextSortOrder: number,
  defaultAspectGuidance: string
): AssetFormState {
  return {
    editingId: null,
    asset_type: assetType,
    name: '',
    role_tag: '',
    visual_prompt: '',
    negative_prompt: '',
    seed_lock: '',
    model_checkpoint: '',
    lora_hash: '',
    voice_profile: '',
    voice_profile_json: {},
    reference_image_url: '',
    reference_sheet_json: {},
    raw_source_photo_url: '',
    stylized_turnaround_url: '',
    element_sheet_urls: [],
    reference_binding_mode: 'stylized_element_sheet',
    anatomy_tiers_json: {},
    beat_vfx_rules_json: {},
    state_variants: [],
    camera_lut_rules:
      assetType === 'lens_lut' ? { aspectGuidance: defaultAspectGuidance } : {},
    sort_order: nextSortOrder,
  };
}

function toAssetFormState(asset: ForgeWorldAsset): AssetFormState {
  const existingSheet = asset.reference_sheet_json ?? {};
  const syncedFront =
    existingSheet.frontImageUrl?.trim() ||
    (asset.asset_type === 'character' &&
    asset.reference_image_url &&
    isValidHttpsReferenceUrl(asset.reference_image_url)
      ? asset.reference_image_url.trim()
      : '');
  return {
    editingId: asset.id,
    asset_type: asset.asset_type,
    name: asset.name,
    role_tag: asset.role_tag,
    visual_prompt: asset.visual_prompt,
    negative_prompt: asset.negative_prompt,
    seed_lock: asset.seed_lock ?? '',
    model_checkpoint: asset.model_checkpoint ?? '',
    lora_hash: asset.lora_hash ?? '',
    voice_profile: asset.voice_profile ?? '',
    voice_profile_json: { ...(asset.voice_profile_json ?? {}) },
    reference_image_url: asset.reference_image_url ?? syncedFront,
    reference_sheet_json: {
      ...existingSheet,
      ...(syncedFront ? { frontImageUrl: syncedFront } : {}),
    },
    raw_source_photo_url: asset.raw_source_photo_url ?? '',
    stylized_turnaround_url: asset.stylized_turnaround_url ?? '',
    element_sheet_urls: [...(asset.element_sheet_urls ?? [])],
    reference_binding_mode: asset.reference_binding_mode ?? 'stylized_element_sheet',
    anatomy_tiers_json: { ...(asset.anatomy_tiers_json ?? {}) },
    beat_vfx_rules_json: { ...(asset.beat_vfx_rules_json ?? {}) },
    state_variants: asset.state_variants.map((variant) => ({ ...variant })),
    camera_lut_rules: { ...asset.camera_lut_rules },
    sort_order: asset.sort_order,
  };
}

export function WorldVaultPanel({
  seriesId,
  seriesTitle,
  defaultAspectRatio,
  worldAssets,
  canUseAdvancedForge,
  canExportBountyKit,
  busyAction,
  onCreateWorldAsset,
  onUpdateWorldAsset,
  onDeleteWorldAsset,
  onExportBountyKit,
}: WorldVaultPanelProps) {
  const [activeTab, setActiveTab] = useState<FilterTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [formState, setFormState] = useState<AssetFormState>(() =>
    createEmptyAssetForm('character', worldAssets.length, `${defaultAspectRatio} master framing`)
  );
  const [selectedExportIds, setSelectedExportIds] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedAssetId, setCopiedAssetId] = useState<string | null>(null);
  const [localBusy, setLocalBusy] = useState<'save' | 'delete' | 'template' | 'png' | null>(null);
  const [showLockedTierPrompt, setShowLockedTierPrompt] = useState(false);
  const [advancedAiOpen, setAdvancedAiOpen] = useState(canUseAdvancedForge);
  const [turnaroundOpen, setTurnaroundOpen] = useState(true);
  const [stylizerOpen, setStylizerOpen] = useState(true);
  const [anatomyOpen, setAnatomyOpen] = useState(true);
  const [lensVfxEditorOpen, setLensVfxEditorOpen] = useState(false);
  const [beatVfxTokenDrafts, setBeatVfxTokenDrafts] = useState<
    Partial<Record<ForgeBeatRole, { suppress?: string; allow?: string }>>
  >({});
  const [expandedLensVfxCardIds, setExpandedLensVfxCardIds] = useState<Record<string, boolean>>(
    {}
  );
  const [sourcePhotoPayload, setSourcePhotoPayload] = useState<SourcePhotoPayload | null>(null);
  const [stylizeStyleSlug, setStylizeStyleSlug] = useState<string>(DEFAULT_STYLIZE_PRESET_ID);
  const [stylizeRoleGearHint, setStylizeRoleGearHint] = useState<string>('');
  const [stylizeBillingMode, setStylizeBillingMode] = useState<'byok' | 'spark_credits'>('byok');
  const [stylizing, setStylizing] = useState(false);
  const [stylizeFeedback, setStylizeFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);
  const [slicingTurnaround, setSlicingTurnaround] = useState(false);
  const [slicedPanels, setSlicedPanels] = useState<SlicedTurnaroundPanel[]>([]);
  const [sliceFeedback, setSliceFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);
  const [voiceLockOpen, setVoiceLockOpen] = useState(false);
  const [auditioningVoice, setAuditioningVoice] = useState(false);
  const [ephemeralAuditionDataUrl, setEphemeralAuditionDataUrl] = useState<string | null>(
    null
  );
  const [voiceFeedback, setVoiceFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);
  const [generatingSlot, setGeneratingSlot] = useState<CharacterTurnaroundSlot | null>(null);
  const [turnaroundFeedback, setTurnaroundFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  const mountedRef = useRef<boolean>(true);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pngInputRef = useRef<HTMLInputElement | null>(null);
  const sourcePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const unlockCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const sortedAssets = useMemo(
    () =>
      [...worldAssets].sort((a, b) =>
        a.sort_order !== b.sort_order
          ? a.sort_order - b.sort_order
          : a.name.localeCompare(b.name)
      ),
    [worldAssets]
  );

  const countsByTab = useMemo(() => {
    const counts: Record<FilterTabId, number> = {
      all: sortedAssets.length,
      character: 0,
      location: 0,
      prop: 0,
      lens_lut: 0,
      sound_motif: 0,
    };
    for (const asset of sortedAssets) {
      counts[asset.asset_type] += 1;
    }
    return counts;
  }, [sortedAssets]);

  const handleFieldFocus = (
    e: FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    e.currentTarget.scrollIntoView({ block: 'center', behavior: 'instant' });
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredAssets = useMemo(() => {
    const byTab =
      activeTab === 'all'
        ? sortedAssets
        : sortedAssets.filter((asset) => asset.asset_type === activeTab);
    if (!normalizedSearch) return byTab;
    return byTab.filter((asset) => {
      const haystack = [
        asset.name,
        asset.role_tag,
        asset.visual_prompt,
        asset.voice_profile,
        asset.model_checkpoint,
        asset.seed_lock,
        asset.lora_hash,
        asset.camera_lut_rules.lensStock,
        asset.camera_lut_rules.colorLut,
        asset.camera_lut_rules.lightingPalette,
        asset.voice_profile_json?.voiceName,
        asset.voice_profile_json?.actingStyleCue,
        ASSET_TYPE_META[asset.asset_type].label,
      ]
        .filter((part): part is string => typeof part === 'string' && part.length > 0)
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedSearch);
    });
  }, [activeTab, normalizedSearch, sortedAssets]);

  const apprenticeCapReached =
    !canUseAdvancedForge && countsByTab.character >= 1;

  const isAnyBusy =
    Boolean(busyAction) ||
    localBusy !== null ||
    generatingSlot !== null ||
    auditioningVoice ||
    stylizing ||
    slicingTurnaround;

  const resetStylizerState = () => {
    setSourcePhotoPayload(null);
    setStylizeRoleGearHint('');
    setStylizeFeedback(null);
    setSliceFeedback(null);
    setSlicedPanels([]);
  };

  const exportableAssets = useMemo(() => {
    if (selectedExportIds.length > 0) {
      const selectedSet = new Set(selectedExportIds);
      const matched = sortedAssets.filter((a) => selectedSet.has(a.id));
      if (matched.length > 0) return matched;
    }

    if (activeTab !== 'all' && filteredAssets.length > 0) {
      return filteredAssets;
    }

    const coreKit = sortedAssets.filter(
      (a) =>
        a.asset_type === 'character' ||
        a.asset_type === 'location' ||
        a.asset_type === 'lens_lut'
    );
    return coreKit.length > 0 ? coreKit : sortedAssets;
  }, [activeTab, filteredAssets, selectedExportIds, sortedAssets]);

  const openCreateEditor = (preferredType?: ForgeAssetType) => {
    setFeedback(null);
    setTurnaroundFeedback(null);
    setVoiceFeedback(null);
    resetStylizerState();
    setConfirmDeleteId(null);

    const requestedType: ForgeAssetType =
      preferredType ?? (activeTab === 'all' ? 'character' : activeTab);

    if (!canUseAdvancedForge && requestedType !== 'character') {
      setEditorOpen(false);
      setShowLockedTierPrompt(true);
      unlockCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    if (!canUseAdvancedForge && apprenticeCapReached) {
      setEditorOpen(false);
      setShowLockedTierPrompt(true);
      setFeedback({
        type: 'error',
        message:
          'Apprentice accounts keep 1 core character card. Earn your Lv. 2 Artisan Maker Badge to unlock unlimited Characters, Locations, Props, Lenses & Sound Motifs.',
      });
      unlockCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    setShowLockedTierPrompt(false);
    setVoiceLockOpen(false);
    setLensVfxEditorOpen(false);
    setBeatVfxTokenDrafts({});
    setEphemeralAuditionDataUrl(null);
    setFormState(
      createEmptyAssetForm(
        requestedType,
        sortedAssets.length,
        `${defaultAspectRatio} master framing`
      )
    );
    setEditorOpen(true);
    editorContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const openEditEditor = (
    asset: ForgeWorldAsset,
    options?: { openLensVfx?: boolean }
  ) => {
    setFeedback(null);
    setTurnaroundFeedback(null);
    setVoiceFeedback(null);
    resetStylizerState();
    setConfirmDeleteId(null);
    setVoiceLockOpen(
      asset.asset_type === 'character' &&
        hasLockedVoiceProfile(asset.voice_profile_json)
    );
    setLensVfxEditorOpen(
      Boolean(options?.openLensVfx) ||
        (asset.asset_type === 'lens_lut' &&
          countBeatVfxOverrides(asset.beat_vfx_rules_json) > 0)
    );
    setBeatVfxTokenDrafts({});
    setEphemeralAuditionDataUrl(null);
    setFormState(toAssetFormState(asset));
    setEditorOpen(true);
    editorContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const applyLensPresetToForm = (preset: LensTemplatePreset) => {
    setFormState((prev) => ({
      ...prev,
      asset_type: 'lens_lut',
      name: prev.editingId && prev.name.trim() ? prev.name : preset.name,
      role_tag: preset.role_tag,
      visual_prompt: preset.visual_prompt,
      negative_prompt: preset.negative_prompt,
      camera_lut_rules: { ...preset.camera_lut_rules },
    }));
    setFeedback({
      type: 'success',
      message: `Applied "${preset.name}" optics & color LUT rules to the editor.`,
    });
  };

  const handleQuickLensTemplate = async (preset: LensTemplatePreset) => {
    setFeedback(null);

    if (!canUseAdvancedForge) {
      setFeedback({
        type: 'error',
        message:
          'Virtual Lens & LUT templates unlock at Lv. 2 Artisan Maker Badge.',
      });
      return;
    }

    if (editorOpen && formState.asset_type === 'lens_lut') {
      applyLensPresetToForm(preset);
      return;
    }

    const existingMatch = sortedAssets.find(
      (a) =>
        a.asset_type === 'lens_lut' &&
        a.name.trim().toLowerCase() === preset.name.toLowerCase()
    );
    if (existingMatch) {
      openEditEditor(existingMatch);
      setFeedback({
        type: 'success',
        message: `"${existingMatch.name}" is already in your World Vault — opened for editing.`,
      });
      return;
    }

    setLocalBusy('template');
    try {
      await onCreateWorldAsset({
        asset_type: 'lens_lut',
        name: preset.name,
        role_tag: preset.role_tag,
        visual_prompt: preset.visual_prompt,
        negative_prompt: preset.negative_prompt,
        seed_lock: null,
        model_checkpoint: null,
        lora_hash: null,
        voice_profile: null,
        reference_image_url: null,
        state_variants: [],
        camera_lut_rules: { ...preset.camera_lut_rules },
        sort_order: sortedAssets.length,
      });
      setFeedback({
        type: 'success',
        message: `Added "${preset.name}" Virtual Lens & LUT preset to World Vault.`,
      });
    } catch (err) {
      console.error('[WorldVaultPanel] Failed to add lens template:', err);
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to save Virtual Lens & LUT template.',
      });
    } finally {
      setLocalBusy(null);
    }
  };

  const handleCopyToken = async (asset: ForgeWorldAsset) => {
    const token = buildCopyPromptToken(asset);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(token);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopiedAssetId(asset.id);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedAssetId((curr) => (curr === asset.id ? null : curr));
      }, 2000);
    } catch (err) {
      console.warn('[WorldVaultPanel] Failed to copy prompt token:', err);
      setFeedback({
        type: 'error',
        message: 'Clipboard access was blocked. Open Edit to copy the prompt fields manually.',
      });
    }
  };

  const handlePngMetadataImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFeedback(null);
    setLocalBusy('png');
    try {
      const parsed = await parseComfyPngFile(file);
      if (!parsed) {
        setFeedback({
          type: 'error',
          message: `No embedded ComfyUI or A1111 prompt metadata found inside "${file.name}".`,
        });
        return;
      }

      const fallbackName = file.name.replace(/\.png$/i, '').slice(0, 48);
      setFormState((prev) => ({
        ...prev,
        name: prev.name.trim() || fallbackName,
        visual_prompt: parsed.positivePrompt || prev.visual_prompt,
        negative_prompt: parsed.negativePrompt || prev.negative_prompt,
        seed_lock: parsed.seed ? String(parsed.seed) : prev.seed_lock,
        model_checkpoint: parsed.model || prev.model_checkpoint,
      }));
      setFeedback({
        type: 'success',
        message: `Extracted client-side metadata from "${file.name}" (${parsed.source}). No image file was uploaded.`,
      });
    } catch (err) {
      console.warn('[WorldVaultPanel] PNG parse failed:', err);
      setFeedback({
        type: 'error',
        message: 'Could not read PNG metadata from that file.',
      });
    } finally {
      setLocalBusy(null);
    }
  };

  const handleAddStateVariant = () => {
    if (!canUseAdvancedForge) {
      setFeedback({
        type: 'error',
        message:
          'Character state & wardrobe variants across episodes unlock at Lv. 2 Artisan Maker Badge.',
      });
      return;
    }

    setFormState((prev) => ({
      ...prev,
      state_variants: [
        ...prev.state_variants,
        {
          id: generateClientUuid(),
          label: '',
          episodeRange: '',
          promptDelta: '',
          referenceImageUrl: '',
        },
      ],
    }));
  };

  const handleUpdateStateVariant = (
    variantId: string,
    field: keyof Omit<ForgeStateVariant, 'id'>,
    value: string
  ) => {
    setFormState((prev) => ({
      ...prev,
      state_variants: prev.state_variants.map((variant) =>
        variant.id === variantId ? { ...variant, [field]: value } : variant
      ),
    }));
  };

  const handleRemoveStateVariant = (variantId: string) => {
    setFormState((prev) => ({
      ...prev,
      state_variants: prev.state_variants.filter((variant) => variant.id !== variantId),
    }));
  };

  const handleTurnaroundUrlChange = (
    meta: TurnaroundSlotMeta,
    nextValue: string
  ) => {
    setTurnaroundFeedback(null);
    setFormState((prev) => ({
      ...prev,
      ...(meta.slot === 'front' ? { reference_image_url: nextValue } : {}),
      reference_sheet_json: {
        ...prev.reference_sheet_json,
        [meta.field]: nextValue,
      },
    }));
  };

  const handleGenerateTurnaroundAngle = async (meta: TurnaroundSlotMeta) => {
    if (generatingSlot) return;
    if (!seriesId) {
      setTurnaroundFeedback({
        type: 'error',
        message: 'Save this series first before generating turnaround angles.',
      });
      return;
    }

    const baseDescription = [
      formState.name.trim(),
      formState.role_tag.trim(),
      formState.visual_prompt.trim(),
    ]
      .filter(Boolean)
      .join('. ');

    if (!baseDescription) {
      setTurnaroundFeedback({
        type: 'error',
        message: 'Enter a character name or visual prompt before generating an angle.',
      });
      return;
    }

    setTurnaroundFeedback(null);
    setGeneratingSlot(meta.slot);

    try {
      const byokHeaders = getByokHeaderForProvider('gemini_veo');
      const hasLocalDeviceKey = Boolean(byokHeaders['x-ff-byok-key']);
      const prompt = `${meta.directive} Subject: ${baseDescription}`;

      // Omit billingMode when no local device key header is attached so the server
      // auto-resolves encrypted cloud BYOK at $0 before falling back to Spark Credits.
      const response = await fetch('/api/forge/keyframe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...byokHeaders,
        },
        body: JSON.stringify({
          seriesId,
          generationMode: 'character_turnaround',
          characterSlot: meta.slot,
          assetId: formState.editingId || undefined,
          prompt,
          ...(hasLocalDeviceKey ? { billingMode: 'byok' as const } : {}),
        }),
      });

      const data = (await response.json().catch((parseErr: unknown) => {
        console.warn(
          '[WorldVaultPanel] Unable to parse turnaround keyframe response JSON:',
          parseErr
        );
        return null;
      })) as {
        ok?: boolean;
        imageUrl?: string;
        error?: string;
      } | null;

      dispatchSparkWalletUpdated();

      if (!mountedRef.current) return;

      if (!response.ok || !data?.ok || !data.imageUrl?.trim()) {
        const fallbackMsg =
          response.status === 402
            ? 'Not enough Spark credits. Add a Gemini key in Bifrost for $0, or top up Spark credits.'
            : `Unable to generate ${meta.label} right now. Please try again.`;
        setTurnaroundFeedback({
          type: 'error',
          message: sanitizeClientErrorCopy(data?.error ?? '', fallbackMsg),
        });
        return;
      }

      const nextUrl = data.imageUrl.trim();
      setFormState((prev) => ({
        ...prev,
        ...(meta.slot === 'front' ? { reference_image_url: nextUrl } : {}),
        reference_sheet_json: {
          ...prev.reference_sheet_json,
          [meta.field]: nextUrl,
        },
      }));
      setTurnaroundFeedback({
        type: 'success',
        message: `Generated ${meta.label}. Save World Asset to lock it into the vault.`,
      });
    } catch (err) {
      console.warn('[WorldVaultPanel] Turnaround angle generation failed:', err);
      if (mountedRef.current) {
        setTurnaroundFeedback({
          type: 'error',
          message:
            err instanceof Error
              ? sanitizeClientErrorCopy(
                  err.message,
                  `Network error while generating ${meta.label}.`
                )
              : `Network error while generating ${meta.label}.`,
        });
      }
    } finally {
      if (mountedRef.current) {
        setGeneratingSlot((curr) => (curr === meta.slot ? null : curr));
      }
    }
  };

  const handleAuditionCharacterVoice = async () => {
    if (auditioningVoice) return;
    if (!seriesId) {
      setVoiceFeedback({
        type: 'error',
        message: 'Save this series first before auditioning a character voice.',
      });
      return;
    }

    const customId = formState.voice_profile_json.customVoiceId?.trim() ?? '';
    const selectedPreset = formState.voice_profile_json.voiceName?.trim() ?? '';
    const normalizedPreset = selectedPreset
      ? normalizeOdinVoiceName(selectedPreset)
      : 'Kore';
    const resolvedVoiceName = customId || normalizedPreset;
    const actingStyleCue =
      formState.voice_profile_json.actingStyleCue?.trim() || undefined;

    setVoiceFeedback(null);
    setAuditioningVoice(true);

    try {
      const byokHeaders = getByokHeaderForProvider('gemini_veo');
      const hasLocalDeviceKey = Boolean(byokHeaders['x-ff-byok-key']);

      // Omit billingMode when no local device key header is attached so the server
      // auto-resolves encrypted cloud BYOK at $0 before falling back to Spark Credits.
      const response = await fetch('/api/forge/audio/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...byokHeaders,
        },
        body: JSON.stringify({
          seriesId,
          ...(formState.editingId ? { characterAssetId: formState.editingId } : {}),
          transcript: 'Line check for the next scene. Voice profile locked.',
          voiceName: resolvedVoiceName,
          ...(actingStyleCue ? { actingStyleCue } : {}),
          ...(hasLocalDeviceKey ? { billingMode: 'byok' as const } : {}),
        }),
      });

      const data = (await response.json().catch((parseErr: unknown) => {
        console.warn(
          '[WorldVaultPanel] Unable to parse voice audition response JSON:',
          parseErr
        );
        return null;
      })) as {
        ok?: boolean;
        audioUrl?: string;
        error?: string;
      } | null;

      dispatchSparkWalletUpdated();

      if (!mountedRef.current) return;

      const nextAudioUrl = data?.audioUrl?.trim() ?? '';
      if (!response.ok || !data?.ok || !nextAudioUrl) {
        const fallbackMsg =
          response.status === 402
            ? `Not enough Spark credits (${ODIN_TTS_SPARK_COST} ⚡). Add a Gemini key in Bifrost for $0, or top up Spark credits.`
            : 'Unable to synthesize voice audition right now. Please try again.';
        setVoiceFeedback({
          type: 'error',
          message: sanitizeClientErrorCopy(data?.error ?? '', fallbackMsg),
        });
        return;
      }

      if (!isValidHttpsReferenceUrl(nextAudioUrl)) {
        if (isValidSafeAudioDataUrl(nextAudioUrl)) {
          setEphemeralAuditionDataUrl(nextAudioUrl);
          setFormState((prev) => ({
            ...prev,
            voice_profile_json: {
              ...prev.voice_profile_json,
              ...(!customId && !prev.voice_profile_json.voiceName?.trim()
                ? { voiceName: normalizedPreset }
                : {}),
            },
          }));
          setVoiceFeedback({
            type: 'success',
            message: `Local preview ready for "${resolvedVoiceName}". Audio persists to cloud storage once Migration 0018 is applied.`,
          });
          return;
        }
        setVoiceFeedback({
          type: 'error',
          message: 'Voice audition returned an invalid audio URL.',
        });
        return;
      }

      setEphemeralAuditionDataUrl(null);
      setFormState((prev) => ({
        ...prev,
        voice_profile_json: {
          ...prev.voice_profile_json,
          ...(!customId && !prev.voice_profile_json.voiceName?.trim()
            ? { voiceName: normalizedPreset }
            : {}),
          sampleAudioUrl: nextAudioUrl,
        },
      }));
      setVoiceFeedback({
        type: 'success',
        message: `Audition ready for "${resolvedVoiceName}". Save World Asset to lock it into the vault.`,
      });
    } catch (err) {
      console.warn('[WorldVaultPanel] Voice audition failed:', err);
      if (mountedRef.current) {
        setVoiceFeedback({
          type: 'error',
          message:
            err instanceof Error
              ? sanitizeClientErrorCopy(
                  err.message,
                  'Network error while auditioning character voice.'
                )
              : 'Network error while auditioning character voice.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setAuditioningVoice(false);
      }
    }
  };

  const ingestSourcePhotoFile = async (file: File) => {
    setStylizeFeedback(null);
    setSliceFeedback(null);
    try {
      const processed = await downscaleImageFileToDataUrl(file);
      if (!mountedRef.current) return;
      setSourcePhotoPayload(processed);
      setStylizeFeedback({
        type: 'success',
        message: `Prepared "${processed.name}" (${processed.width}×${processed.height}, EXIF stripped as ${processed.mimeType === 'image/webp' ? 'WebP' : 'JPEG'}).`,
      });
    } catch (err) {
      console.warn('[WorldVaultPanel] Failed downscaling source photo:', err);
      if (mountedRef.current) {
        setSourcePhotoPayload(null);
        setStylizeFeedback({
          type: 'error',
          message:
            err instanceof Error
              ? sanitizeClientErrorCopy(
                  err.message,
                  'Could not process that image. Please upload a valid PNG, JPEG, or WebP photo.'
                )
              : 'Could not process that image. Please upload a valid PNG, JPEG, or WebP photo.',
        });
      }
    }
  };

  const handleSourcePhotoFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void ingestSourcePhotoFile(file);
  };

  const handleSourcePhotoPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item && item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void ingestSourcePhotoFile(file);
          return;
        }
      }
    }
  };

  const handlePastePhotoFromClipboard = async () => {
    setStylizeFeedback(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.read !== 'function'
    ) {
      setStylizeFeedback({
        type: 'error',
        message:
          'Direct clipboard reading is unavailable in this browser. Click inside the photo area and press Ctrl+V / ⌘V, or use Upload Photo.',
      });
      return;
    }

    try {
      const clipItems = await navigator.clipboard.read();
      for (const clipItem of clipItems) {
        const imageType = clipItem.types.find((type) => type.startsWith('image/'));
        if (imageType) {
          const blob = await clipItem.getType(imageType);
          const ext = imageType.split('/')[1] || 'png';
          const file = new File([blob], `clipboard-photo.${ext}`, { type: imageType });
          await ingestSourcePhotoFile(file);
          return;
        }
      }
      setStylizeFeedback({
        type: 'error',
        message: 'No image found on the clipboard. Copy a photo first, then paste again.',
      });
    } catch (err) {
      console.warn('[WorldVaultPanel] Clipboard image paste failed:', err);
      setStylizeFeedback({
        type: 'error',
        message:
          'Clipboard access was blocked. Press Ctrl+V / ⌘V directly inside the photo box, or use Upload Photo.',
      });
    }
  };

  const handleStylizeCharacterPhoto = async () => {
    if (stylizing) return;
    if (!seriesId) {
      setStylizeFeedback({
        type: 'error',
        message: 'Save this series first before redrawing a character photo.',
      });
      return;
    }

    const remoteRawSource = formState.raw_source_photo_url.trim();
    if (!sourcePhotoPayload && !isValidHttpsReferenceUrl(remoteRawSource)) {
      setStylizeFeedback({
        type: 'error',
        message: 'Upload or paste a reference photo first (or enter a saved HTTPS source URL).',
      });
      return;
    }

    setStylizeFeedback(null);
    setSliceFeedback(null);
    setStylizing(true);

    try {
      const byokHeaders =
        stylizeBillingMode === 'byok' ? getByokHeaderForProvider('gemini_veo') : {};

      const response = await fetch('/api/forge/world-assets/stylize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...byokHeaders,
        },
        body: JSON.stringify({
          seriesId,
          ...(formState.editingId ? { assetId: formState.editingId } : {}),
          ...(sourcePhotoPayload
            ? { sourceImageDataUrl: sourcePhotoPayload.dataUrl }
            : { sourceImageUrl: remoteRawSource }),
          stylePresetSlug: stylizeStyleSlug,
          ...(stylizeRoleGearHint.trim()
            ? { roleGearHint: stylizeRoleGearHint.trim() }
            : {}),
          billingMode: stylizeBillingMode,
        }),
      });

      const data = (await response.json().catch((parseErr: unknown) => {
        console.warn('[WorldVaultPanel] Unable to parse stylize response JSON:', parseErr);
        return null;
      })) as {
        ok?: boolean;
        stylizedTurnaroundUrl?: string;
        stylized_turnaround_url?: string;
        rawSourcePhotoUrl?: string | null;
        raw_source_photo_url?: string | null;
        elementSheetUrls?: string[];
        element_sheet_urls?: string[];
        asset?: ForgeWorldAsset | null;
        persistedToServer?: boolean;
        warning?: string;
        error?: string;
      } | null;

      if (stylizeBillingMode === 'spark_credits' || response.status === 402) {
        dispatchSparkWalletUpdated();
      }

      if (!mountedRef.current) return;

      const turnaroundUrl = (
        data?.stylizedTurnaroundUrl ??
        data?.stylized_turnaround_url ??
        data?.asset?.stylized_turnaround_url ??
        ''
      ).trim();

      if (!response.ok || !data?.ok || !turnaroundUrl) {
        const fallbackMsg =
          response.status === 402
            ? `Not enough Spark credits (${WORLD_ASSET_STYLIZE_SPARK_COST} ⚡). Switch to My Key ($0) with a Gemini key in Bifrost, or top up Spark credits.`
            : response.status === 401
              ? 'Please sign in before redrawing a character photo.'
              : 'Unable to redraw photo in series style right now. Please try again.';
        setStylizeFeedback({
          type: 'error',
          message: sanitizeClientErrorCopy(data?.error ?? '', fallbackMsg),
        });
        return;
      }

      const nextRawSource = (
        data.rawSourcePhotoUrl ??
        data.raw_source_photo_url ??
        data.asset?.raw_source_photo_url ??
        remoteRawSource
      ).trim();

      const nextElementSheets = sanitizeElementSheetUrls(
        data.elementSheetUrls ??
          data.element_sheet_urls ??
          data.asset?.element_sheet_urls ??
          formState.element_sheet_urls
      );

      setSlicedPanels([]);
      setFormState((prev) => ({
        ...prev,
        raw_source_photo_url: nextRawSource,
        stylized_turnaround_url: turnaroundUrl,
        element_sheet_urls: nextElementSheets,
        reference_binding_mode: 'stylized_element_sheet',
        ...(prev.reference_image_url.trim()
          ? {}
          : isValidHttpsReferenceUrl(turnaroundUrl)
            ? { reference_image_url: turnaroundUrl }
            : {}),
      }));

      if (data.asset && formState.editingId && data.asset.id === formState.editingId) {
        try {
          await onUpdateWorldAsset({
            ...data.asset,
            raw_source_photo_url: nextRawSource || null,
            stylized_turnaround_url: turnaroundUrl,
            element_sheet_urls: nextElementSheets,
            reference_binding_mode: 'stylized_element_sheet',
          });
        } catch (syncErr) {
          console.warn(
            '[WorldVaultPanel] Non-fatal grid sync after stylize:',
            syncErr
          );
        }
      }

      if (!mountedRef.current) return;

      const selectedPreset = BUILTIN_ARMORY_STYLE_GALLERY.find(
        (preset) => preset.id === stylizeStyleSlug
      );
      setStylizeFeedback({
        type: 'success',
        message: data.warning?.trim()
          ? `Generated 16:9 turnaround in "${selectedPreset?.name ?? 'Series Style'}". ${data.warning.trim()}`
          : `Generated 16:9 3-panel turnaround in "${selectedPreset?.name ?? 'Series Style'}". Slice into 3 @Element panels or save to lock.`,
      });
    } catch (err) {
      console.warn('[WorldVaultPanel] Character photo stylization failed:', err);
      if (mountedRef.current) {
        setStylizeFeedback({
          type: 'error',
          message:
            err instanceof Error
              ? sanitizeClientErrorCopy(
                  err.message,
                  'Network error while redrawing character photo.'
                )
              : 'Network error while redrawing character photo.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setStylizing(false);
      }
    }
  };

  const handleSliceTurnaroundSheet = async () => {
    if (slicingTurnaround) return;
    const sheetUrl = formState.stylized_turnaround_url.trim();
    if (!sheetUrl) {
      setSliceFeedback({
        type: 'error',
        message: 'Generate or enter a 16:9 turnaround sheet first before slicing.',
      });
      return;
    }

    setSliceFeedback(null);
    setSlicingTurnaround(true);
    try {
      const panels = await sliceTurnaroundSheetIntoPanels(sheetUrl);
      if (!mountedRef.current) return;
      setSlicedPanels(panels);

      if (formState.editingId) {
        const original = sortedAssets.find((asset) => asset.id === formState.editingId);
        const assetName = formState.name.trim() || original?.name || 'Character';
        const cleanedRefSheet = sanitizeReferenceSheet(formState.reference_sheet_json);
        const cleanedVoiceProfile = sanitizeCharacterVoiceProfileDraft(
          formState.voice_profile_json
        );
        const cleanedAnatomyTiers = sanitizeAnatomyTiersDraft(
          formState.anatomy_tiers_json
        );
        const cleanedElementSheets = sanitizeElementSheetUrls(formState.element_sheet_urls);
        const response = await fetch('/api/forge/world-assets', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesId,
            id: formState.editingId,
            asset_type: 'character',
            name: assetName,
            role_tag: formState.role_tag.trim(),
            visual_prompt: formState.visual_prompt.trim(),
            negative_prompt: formState.negative_prompt.trim(),
            seed_lock: formState.seed_lock.trim() || null,
            model_checkpoint: formState.model_checkpoint.trim() || null,
            lora_hash: formState.lora_hash.trim() || null,
            voice_profile: formState.voice_profile.trim() || null,
            voice_profile_json: cleanedVoiceProfile,
            reference_image_url:
              cleanedRefSheet.frontImageUrl ||
              formState.reference_image_url.trim() ||
              null,
            reference_sheet_json: cleanedRefSheet,
            raw_source_photo_url: formState.raw_source_photo_url.trim() || null,
            stylized_turnaround_url: isValidHttpsReferenceUrl(sheetUrl) ? sheetUrl : null,
            element_sheet_urls: cleanedElementSheets,
            reference_binding_mode: 'stylized_element_sheet',
            anatomy_tiers_json: cleanedAnatomyTiers,
            state_variants: formState.state_variants,
            camera_lut_rules: {},
            sort_order: formState.sort_order,
            slicedPanelDataUrls: panels.map((panel) => panel.dataUrl),
          }),
        });

        const data = (await response.json().catch((parseErr: unknown) => {
          console.warn(
            '[WorldVaultPanel] Unable to parse sliced panel upload JSON:',
            parseErr
          );
          return null;
        })) as {
          ok?: boolean;
          uploadedPanelUrls?: string[];
          asset?: ForgeWorldAsset | null;
          error?: string;
        } | null;

        if (!mountedRef.current) return;

        const uploadedUrls = sanitizeElementSheetUrls(data?.uploadedPanelUrls);
        if (response.ok && data?.ok && uploadedUrls.length > 0) {
          const nextElementSheets = sanitizeElementSheetUrls(
            data.asset?.element_sheet_urls ?? [...uploadedUrls, ...cleanedElementSheets]
          );
          const nextRefSheet: CharacterReferenceSheet = {
            ...cleanedRefSheet,
            ...(uploadedUrls[0] ? { frontImageUrl: uploadedUrls[0] } : {}),
            ...(uploadedUrls[1] ? { threeQuarterImageUrl: uploadedUrls[1] } : {}),
            ...(uploadedUrls[2] ? { expressionSheetUrl: uploadedUrls[2] } : {}),
          };

          setFormState((prev) => ({
            ...prev,
            reference_image_url: uploadedUrls[0] ?? prev.reference_image_url,
            reference_sheet_json: nextRefSheet,
            element_sheet_urls: nextElementSheets,
            reference_binding_mode: 'stylized_element_sheet',
          }));

          if (data.asset) {
            try {
              await onUpdateWorldAsset(data.asset);
            } catch (syncErr) {
              console.warn(
                '[WorldVaultPanel] Non-fatal grid sync after slicing panels:',
                syncErr
              );
            }
          }

          if (!mountedRef.current) return;
          setSliceFeedback({
            type: 'success',
            message: `Sliced & uploaded ${uploadedUrls.length} @Element panel${uploadedUrls.length === 1 ? '' : 's'} into cloud storage and locked Front, 3/4 Action, and Expression slots.`,
          });
          return;
        }

        if (!response.ok || data?.ok === false) {
          setSliceFeedback({
            type: 'error',
            message: sanitizeClientErrorCopy(
              data?.error ?? '',
              'Panels were sliced locally for download, but cloud persistence failed. Try saving the card first or paste direct HTTPS URLs below.'
            ),
          });
          return;
        }
      }

      if (!mountedRef.current) return;
      setSliceFeedback({
        type: 'success',
        message: formState.editingId
          ? 'Sliced into 3 @Element panels below. Download each panel or paste HTTPS URLs into the Turnaround slots if storage upload is unavailable.'
          : 'Sliced into 3 @Element panels locally below. Save this character card first, then click Slice again to upload all 3 panels directly into cloud @Element slots.',
      });
    } catch (err) {
      console.warn('[WorldVaultPanel] Failed slicing turnaround sheet:', err);
      if (mountedRef.current) {
        setSliceFeedback({
          type: 'error',
          message:
            err instanceof Error
              ? sanitizeClientErrorCopy(
                  err.message,
                  'Could not slice the turnaround sheet.'
                )
              : 'Could not slice the turnaround sheet.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setSlicingTurnaround(false);
      }
    }
  };

  const handleAutoSplitAnatomyTiers = () => {
    const sourceText = formState.visual_prompt.trim();
    if (!sourceText) {
      setFeedback({
        type: 'error',
        message: 'Enter a Canonical Visual Prompt above before running Auto-Split.',
      });
      return;
    }
    const split = autoSplitCharacterAnatomyTiers(sourceText);
    setFormState((prev) => ({
      ...prev,
      anatomy_tiers_json: {
        head: split.head,
        upperTorso: split.upperTorso,
        fullBody: split.fullBody,
      },
    }));
    setFeedback({
      type: 'success',
      message: 'Auto-split Canonical Visual Prompt into ECU Face, CU Upper Torso, and Wide Full Silhouette tiers.',
    });
  };

  const handleUpdateBeatVfxRule = (
    role: ForgeBeatRole,
    patch: {
      suppressTokensRaw?: string;
      allowTokensRaw?: string;
      directive?: string;
    }
  ) => {
    if (patch.suppressTokensRaw !== undefined || patch.allowTokensRaw !== undefined) {
      setBeatVfxTokenDrafts((prev) => ({
        ...prev,
        [role]: {
          ...prev[role],
          ...(patch.suppressTokensRaw !== undefined
            ? { suppress: patch.suppressTokensRaw }
            : {}),
          ...(patch.allowTokensRaw !== undefined ? { allow: patch.allowTokensRaw } : {}),
        },
      }));
    }
    setFormState((prev) => {
      const existing = prev.beat_vfx_rules_json[role] ?? {};
      const nextRule: BeatVfxRoleRule = {
        ...existing,
        ...(patch.suppressTokensRaw !== undefined
          ? { suppressTokens: parseTokenListInput(patch.suppressTokensRaw) }
          : {}),
        ...(patch.allowTokensRaw !== undefined
          ? { allowTokens: parseTokenListInput(patch.allowTokensRaw) }
          : {}),
        ...(patch.directive !== undefined ? { directive: patch.directive } : {}),
      };
      const nextMap: BeatVfxRulesMap = { ...prev.beat_vfx_rules_json };
      const hasContent =
        (nextRule.suppressTokens?.length ?? 0) > 0 ||
        (nextRule.allowTokens?.length ?? 0) > 0 ||
        Boolean(nextRule.directive?.trim());
      if (hasContent) {
        nextMap[role] = nextRule;
      } else {
        delete nextMap[role];
      }
      return {
        ...prev,
        beat_vfx_rules_json: nextMap,
      };
    });
  };

  const handleResetBeatVfxRole = (role: ForgeBeatRole) => {
    setBeatVfxTokenDrafts((prev) => {
      const next = { ...prev };
      delete next[role];
      return next;
    });
    setFormState((prev) => {
      const nextMap: BeatVfxRulesMap = { ...prev.beat_vfx_rules_json };
      delete nextMap[role];
      return {
        ...prev,
        beat_vfx_rules_json: nextMap,
      };
    });
  };

  const handleSaveAsset = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedName = formState.name.trim();
    if (!trimmedName) {
      setFeedback({
        type: 'error',
        message: 'Please enter a name for this World Vault asset.',
      });
      return;
    }

    const trimmedRefUrl = formState.reference_image_url.trim();
    if (trimmedRefUrl && !isSafeExternalHttpUrl(trimmedRefUrl)) {
      setFeedback({
        type: 'error',
        message: 'Reference image URL must be a valid http:// or https:// URL.',
      });
      return;
    }

    const trimmedRawSourceUrl = formState.raw_source_photo_url.trim();
    if (trimmedRawSourceUrl && !isSafeExternalHttpUrl(trimmedRawSourceUrl)) {
      setFeedback({
        type: 'error',
        message: 'Raw source photo URL must be a valid http:// or https:// URL.',
      });
      return;
    }

    const trimmedStylizedTurnaroundUrl = formState.stylized_turnaround_url.trim();
    if (
      trimmedStylizedTurnaroundUrl &&
      !isSafeExternalHttpUrl(trimmedStylizedTurnaroundUrl)
    ) {
      setFeedback({
        type: 'error',
        message: 'Stylized turnaround URL must be a valid http:// or https:// URL.',
      });
      return;
    }

    const cleanedElementSheetUrls =
      formState.asset_type === 'character'
        ? sanitizeElementSheetUrls(formState.element_sheet_urls)
        : [];
    for (const sheetUrl of cleanedElementSheetUrls) {
      if (!isSafeExternalHttpUrl(sheetUrl)) {
        setFeedback({
          type: 'error',
          message: 'Element sheet panel URLs must start with http:// or https://.',
        });
        return;
      }
    }

    const cleanedReferenceSheet =
      formState.asset_type === 'character'
        ? sanitizeReferenceSheet(formState.reference_sheet_json)
        : {};

    const cleanedVoiceProfile =
      formState.asset_type === 'character'
        ? sanitizeCharacterVoiceProfileDraft(formState.voice_profile_json)
        : {};

    const cleanedAnatomyTiers =
      formState.asset_type === 'character'
        ? sanitizeAnatomyTiersDraft(formState.anatomy_tiers_json)
        : {};

    const cleanedBeatVfxRules =
      formState.asset_type === 'lens_lut'
        ? sanitizeBeatVfxRulesDraft(formState.beat_vfx_rules_json)
        : {};

    if (formState.asset_type === 'character') {
      const sheetChecks: ReadonlyArray<{ label: string; value: string | undefined }> = [
        { label: 'Front Portrait URL', value: cleanedReferenceSheet.frontImageUrl },
        {
          label: '3/4 Action Profile URL',
          value: cleanedReferenceSheet.threeQuarterImageUrl,
        },
        { label: 'Expression Sheet URL', value: cleanedReferenceSheet.expressionSheetUrl },
        {
          label: 'Reference Motion Clip URL',
          value: cleanedReferenceSheet.referenceClipUrl,
        },
      ];
      for (const check of sheetChecks) {
        if (check.value && !isValidHttpsReferenceUrl(check.value)) {
          setFeedback({
            type: 'error',
            message: `${check.label} must be a valid https:// URL.`,
          });
          return;
        }
      }
    }

    const sanitizedVariants: ForgeStateVariant[] = [];
    for (const variant of formState.state_variants) {
      const label = variant.label.trim();
      const episodeRange = variant.episodeRange.trim();
      const promptDelta = variant.promptDelta.trim();
      const variantRef = (variant.referenceImageUrl ?? '').trim();

      if (!label && !episodeRange && !promptDelta && !variantRef) {
        continue;
      }
      if (variantRef && !isSafeExternalHttpUrl(variantRef)) {
        setFeedback({
          type: 'error',
          message: `Variant "${label || 'Untitled'}" reference URL must start with http:// or https://.`,
        });
        return;
      }
      sanitizedVariants.push({
        id: variant.id || generateClientUuid(),
        label: label || 'Season Variant',
        episodeRange: episodeRange || 'Ep 01+',
        promptDelta,
        referenceImageUrl: variantRef || undefined,
      });
    }

    const cleanedCameraRules: ForgeCameraLutRules =
      formState.asset_type === 'lens_lut'
        ? {
            lensStock: formState.camera_lut_rules.lensStock?.trim() || undefined,
            filmGrain: formState.camera_lut_rules.filmGrain?.trim() || undefined,
            lightingPalette:
              formState.camera_lut_rules.lightingPalette?.trim() || undefined,
            colorLut: formState.camera_lut_rules.colorLut?.trim() || undefined,
            aspectGuidance:
              formState.camera_lut_rules.aspectGuidance?.trim() || undefined,
          }
        : {};

    setLocalBusy('save');
    try {
      if (formState.editingId) {
        const original = sortedAssets.find((a) => a.id === formState.editingId);
        if (!original) {
          throw new Error('Selected asset could not be found.');
        }
        const updatedAsset: ForgeWorldAsset = {
          ...original,
          asset_type: formState.asset_type,
          name: trimmedName,
          role_tag: formState.role_tag.trim(),
          visual_prompt: formState.visual_prompt.trim(),
          negative_prompt: formState.negative_prompt.trim(),
          seed_lock: formState.seed_lock.trim() || null,
          model_checkpoint: formState.model_checkpoint.trim() || null,
          lora_hash: formState.lora_hash.trim() || null,
          voice_profile: formState.voice_profile.trim() || null,
          voice_profile_json:
            formState.asset_type === 'character' ? cleanedVoiceProfile : {},
          reference_image_url:
            (formState.asset_type === 'character'
              ? cleanedReferenceSheet.frontImageUrl || trimmedRefUrl
              : trimmedRefUrl) || null,
          reference_sheet_json:
            formState.asset_type === 'character' ? cleanedReferenceSheet : {},
          raw_source_photo_url:
            formState.asset_type === 'character' ? trimmedRawSourceUrl || null : null,
          stylized_turnaround_url:
            formState.asset_type === 'character'
              ? trimmedStylizedTurnaroundUrl || null
              : null,
          element_sheet_urls: cleanedElementSheetUrls,
          reference_binding_mode:
            formState.asset_type === 'character'
              ? formState.reference_binding_mode
              : 'stylized_element_sheet',
          anatomy_tiers_json: cleanedAnatomyTiers,
          beat_vfx_rules_json: cleanedBeatVfxRules,
          state_variants:
            formState.asset_type === 'character' ? sanitizedVariants : [],
          camera_lut_rules: cleanedCameraRules,
          sort_order: formState.sort_order,
        };
        await onUpdateWorldAsset(updatedAsset);
        setFeedback({
          type: 'success',
          message: `Updated "${trimmedName}" in the World Vault.`,
        });
      } else {
        const effectiveType = !canUseAdvancedForge
          ? 'character'
          : formState.asset_type;
        const createInput: ForgeWorldAssetDraftInput = {
          asset_type: effectiveType,
          name: trimmedName,
          role_tag: formState.role_tag.trim(),
          visual_prompt: formState.visual_prompt.trim(),
          negative_prompt: formState.negative_prompt.trim(),
          seed_lock: formState.seed_lock.trim() || null,
          model_checkpoint: formState.model_checkpoint.trim() || null,
          lora_hash: formState.lora_hash.trim() || null,
          voice_profile: formState.voice_profile.trim() || null,
          voice_profile_json:
            effectiveType === 'character' ? cleanedVoiceProfile : {},
          reference_image_url:
            (effectiveType === 'character'
              ? cleanedReferenceSheet.frontImageUrl || trimmedRefUrl
              : trimmedRefUrl) || null,
          reference_sheet_json:
            effectiveType === 'character' ? cleanedReferenceSheet : {},
          raw_source_photo_url:
            effectiveType === 'character' ? trimmedRawSourceUrl || null : null,
          stylized_turnaround_url:
            effectiveType === 'character'
              ? trimmedStylizedTurnaroundUrl || null
              : null,
          element_sheet_urls:
            effectiveType === 'character' ? cleanedElementSheetUrls : [],
          reference_binding_mode:
            effectiveType === 'character'
              ? formState.reference_binding_mode
              : 'stylized_element_sheet',
          anatomy_tiers_json:
            effectiveType === 'character' ? cleanedAnatomyTiers : {},
          beat_vfx_rules_json:
            effectiveType === 'lens_lut' ? cleanedBeatVfxRules : {},
          state_variants:
            effectiveType === 'character' && canUseAdvancedForge
              ? sanitizedVariants
              : [],
          camera_lut_rules: cleanedCameraRules,
          sort_order: formState.sort_order,
        };
        await onCreateWorldAsset(createInput);
        setFeedback({
          type: 'success',
          message: `Added "${trimmedName}" to the World Vault.`,
        });
      }
      setEditorOpen(false);
    } catch (err) {
      console.error('[WorldVaultPanel] Failed to save world asset:', err);
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to save World Vault asset.',
      });
    } finally {
      setLocalBusy(null);
    }
  };

  const handleConfirmDelete = async (assetId: string) => {
    setFeedback(null);
    setLocalBusy('delete');
    try {
      await onDeleteWorldAsset(assetId);
      setConfirmDeleteId(null);
      setSelectedExportIds((prev) => prev.filter((id) => id !== assetId));
      if (formState.editingId === assetId) {
        setEditorOpen(false);
      }
      setFeedback({
        type: 'success',
        message: 'World Vault asset removed.',
      });
    } catch (err) {
      console.error('[WorldVaultPanel] Failed to delete world asset:', err);
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to remove World Vault asset.',
      });
    } finally {
      setLocalBusy(null);
    }
  };

  const handleToggleExportSelection = (assetId: string) => {
    setSelectedExportIds((prev) =>
      prev.includes(assetId)
        ? prev.filter((id) => id !== assetId)
        : [...prev, assetId]
    );
  };

  const handleExportKit = () => {
    setFeedback(null);
    if (exportableAssets.length === 0) {
      setFeedback({
        type: 'error',
        message: 'Add at least one character, location, or lens card before exporting a Canon Kit.',
      });
      return;
    }
    onExportBountyKit(exportableAssets);
    setFeedback({
      type: 'success',
      message: `Exported ${exportableAssets.length} canon asset${exportableAssets.length === 1 ? '' : 's'} from "${seriesTitle}" to the Apprentice Bounty handoff.`,
    });
  };

  const showLensQuickStrip =
    canUseAdvancedForge && (activeTab === 'all' || activeTab === 'lens_lut');

  return (
    <div className="space-y-3 sm:space-y-6">
      {/* Header Toolbar, Quick Search & Filter Tabs */}
      <section
        aria-label="World Vault Header"
        className="rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-2 sm:space-y-4"
      >
        <div className="flex flex-col gap-2 sm:gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-between gap-2 min-w-0 lg:block lg:space-y-1">
            <h2 className="font-serif text-base sm:text-xl font-medium tracking-[-0.015em] text-[#191817] truncate">
              World · World Vault &amp; Character Foundry
            </h2>
            <p className="hidden sm:block text-xs text-[#57534E]">
              Lock character seeds, seasonal wardrobe evolution, set plates, virtual optics LUTs, and sonic motifs across every episode.
            </p>
            <button
              type="button"
              onClick={() => openCreateEditor()}
              disabled={isAnyBusy || (!canUseAdvancedForge && apprenticeCapReached)}
              className="inline-flex sm:hidden min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {!canUseAdvancedForge && apprenticeCapReached ? '1/1 Saved' : 'New Asset'}
              </span>
            </button>
          </div>

          <div className="hidden sm:flex flex-wrap items-center gap-2.5">
            {canExportBountyKit && (
              <button
                type="button"
                onClick={handleExportKit}
                disabled={isAnyBusy || exportableAssets.length === 0}
                className="inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-full border border-[#3B6E5C]/35 bg-[#E6EFEA] px-4 py-2 text-center text-xs font-semibold text-[#3B6E5C] hover:bg-[#3B6E5C]/15 disabled:opacity-50 transition-colors tabular-nums whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Export Canon Kit to Apprentice Bounty ({exportableAssets.length})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openCreateEditor()}
              disabled={isAnyBusy || (!canUseAdvancedForge && apprenticeCapReached)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {!canUseAdvancedForge && apprenticeCapReached
                  ? '1/1 Core Character Saved'
                  : 'New World Asset'}
              </span>
            </button>
          </div>
        </div>

        {/* Full-Width World Asset Quick Search (always above the fold on mobile) */}
        <div className="relative flex items-center min-w-0">
          <Search
            className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#57534E]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={handleFieldFocus}
            aria-label="Search world assets"
            placeholder="Search characters, locations, lenses, voices…"
            className="h-11 min-h-[44px] w-full rounded-full border border-[#DCD9D0] bg-[#FFFFFF] pl-10 pr-11 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear world asset search"
              className="absolute right-0 inline-flex h-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter World Vault assets"
          className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap items-center gap-1.5 sm:gap-2 border-t border-[#ECE9E1] pt-2 sm:pt-3"
        >
          {canExportBountyKit && (
            <button
              type="button"
              onClick={handleExportKit}
              disabled={isAnyBusy || exportableAssets.length === 0}
              className="inline-flex sm:hidden min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#3B6E5C]/35 bg-[#E6EFEA] px-3.5 text-xs font-semibold text-[#3B6E5C] hover:bg-[#3B6E5C]/15 disabled:opacity-50 transition-colors tabular-nums whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Export Kit ({exportableAssets.length})</span>
            </button>
          )}
          {FILTER_TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            const count = countsByTab[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 sm:gap-2 rounded-full border px-3 sm:px-3.5 text-xs font-semibold transition-colors tabular-nums whitespace-nowrap ${
                  isSelected
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                    : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] ${
                    isSelected
                      ? 'bg-[#FAF9F6]/15 text-[#FAF9F6]'
                      : 'bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Calm Lv. 1 Apprentice Preview & Unlock Guide */}
      {!canUseAdvancedForge && (
        <div
          ref={unlockCardRef}
          className={
            showLockedTierPrompt
              ? 'rounded-2xl ring-2 ring-[#C84B31]/30 transition-shadow'
              : ''
          }
        >
          <TierUnlockCard
            requiredLevel={2}
            requiredTitle="Artisan"
            featureName="Locations, Props, Lenses & Variants"
            description="Apprentice accounts can craft and refine 1 core character card. Reach Lv. 2 Artisan to unlock full World Foundry categories and virtual lens/LUT recipes."
            unlockBenefits={[
              'Save reusable location plates',
              'Track episode props & wardrobe variants',
              'Lock virtual lens & LUT color recipes',
            ]}
            primaryHref="/maker?tab=guild"
            secondaryHref="/bounties"
            secondaryLabel="Browse Open-Canon Bounties"
            compact
          />
        </div>
      )}

      {/* 1-Tap Virtual Lens & LUT Quick Templates Strip */}
      {showLensQuickStrip && (
        <section
          aria-label="Virtual Lens and LUT Quick Templates"
          className="rounded-2xl border border-[#E2DFD7] bg-[#F1EFEA] p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Aperture className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              <h3 className="font-serif text-base font-medium text-[#191817]">
                1-Tap Virtual Lens &amp; LUT Quick Templates
              </h3>
            </div>
            <span className="text-[11px] font-medium text-[#57534E]">
              {canUseAdvancedForge
                ? 'Click a stock to add or load its optics & color grade'
                : 'Preview · Unlocks at Lv. 2 Artisan'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {LENS_LUT_TEMPLATES.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => void handleQuickLensTemplate(preset)}
                disabled={isAnyBusy}
                className={`flex min-h-[76px] flex-col justify-between rounded-xl border border-[#E2DFD7] bg-white p-3.5 text-left transition-all ${
                  canUseAdvancedForge
                    ? 'hover:border-[#191817] hover:shadow-[0_4px_14px_rgba(25,24,23,0.06)]'
                    : 'opacity-85'
                }`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-xs font-semibold text-[#191817]">
                    {preset.name}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#191817]">
                    {canUseAdvancedForge ? (
                      <>
                        <Sparkles className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
                        <span>1-Tap</span>
                      </>
                    ) : (
                      <>
                        <Lock className="h-3 w-3 text-[#57534E]" aria-hidden="true" />
                        <span>Lv. 2</span>
                      </>
                    )}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#57534E]">
                  {preset.summary}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-xs ${
            feedback.type === 'error'
              ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
              : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="font-medium leading-relaxed">{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Inline Asset Editor Drawer / Panel */}
      {editorOpen && (
        <div ref={editorContainerRef}>
          <form
            onSubmit={handleSaveAsset}
            className="rounded-2xl border border-[#191817]/25 bg-white p-4 sm:p-6 shadow-[0_8px_30px_rgba(25,24,23,0.08)] space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" aria-hidden="true" />
                  <h3 className="font-serif text-lg font-medium text-[#191817]">
                    {formState.editingId
                      ? `Edit ${ASSET_TYPE_META[formState.asset_type].singular}`
                      : `New ${ASSET_TYPE_META[formState.asset_type].singular}`}
                  </h3>
                </div>
                <p className="text-[11px] text-[#57534E]">
                  Define consistent prompts, seed locks, and visual turnarounds referenced by Arc &amp; Shots.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={pngInputRef}
                  type="file"
                  accept="image/png"
                  onChange={handlePngMetadataImport}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  disabled={isAnyBusy}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#57534E] hover:bg-[#F6F4EF]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAnyBusy}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {localBusy === 'save' ? 'Saving…' : 'Save World Asset'}
                  </span>
                </button>
              </div>
            </div>

            {/* Primary Metadata Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Asset Category
                </span>
                <select
                  value={formState.asset_type}
                  disabled={!canUseAdvancedForge || Boolean(formState.editingId && !canUseAdvancedForge)}
                  onFocus={handleFieldFocus}
                  onChange={(e) => {
                    const nextType = e.target.value as ForgeAssetType;
                    setFormState((prev) => ({
                      ...prev,
                      asset_type: nextType,
                      camera_lut_rules:
                        nextType === 'lens_lut'
                          ? {
                              aspectGuidance: `${defaultAspectRatio} master framing`,
                              ...prev.camera_lut_rules,
                            }
                          : prev.camera_lut_rules,
                    }));
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none disabled:opacity-60"
                >
                  <option value="character">Character</option>
                  {canUseAdvancedForge && (
                    <>
                      <option value="location">Location &amp; Set</option>
                      <option value="prop">Prop / Artifact</option>
                      <option value="lens_lut">Virtual Lens &amp; LUT</option>
                      <option value="sound_motif">Sound Motif</option>
                    </>
                  )}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Asset Name
                </span>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onFocus={handleFieldFocus}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder={
                    formState.asset_type === 'character'
                      ? 'e.g. Kai Tanaka'
                      : formState.asset_type === 'location'
                        ? 'e.g. Neo-Kyoto Archive Pier'
                        : 'e.g. 35mm Anamorphic Neo-Noir'
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-base sm:text-sm font-medium text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Role Tag
                </span>
                <input
                  type="text"
                  value={formState.role_tag}
                  onFocus={handleFieldFocus}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, role_tag: e.target.value }))
                  }
                  placeholder={
                    formState.asset_type === 'character'
                      ? 'e.g. Lead Courier'
                      : formState.asset_type === 'sound_motif'
                        ? 'e.g. Tension Theme'
                        : 'e.g. Hero Set Plate'
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>
            </div>

            {/* Inside-Editor Lens Templates */}
            {formState.asset_type === 'lens_lut' && (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A63A22]">
                    Apply Virtual Lens &amp; LUT Template
                  </span>
                  <span className="text-[11px] text-[#57534E]">
                    Pre-fills optics, grain, lighting, and LUT rules
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {LENS_LUT_TEMPLATES.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyLensPresetToForm(preset)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:border-[#191817]"
                    >
                      <Aperture className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                      <span>{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Prompts */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  {formState.asset_type === 'sound_motif'
                    ? 'Cue & Atmospheric Prompt'
                    : 'Canonical Visual Prompt'}
                </span>
                <textarea
                  rows={3}
                  value={formState.visual_prompt}
                  onFocus={handleFieldFocus}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      visual_prompt: e.target.value,
                    }))
                  }
                  placeholder="Core silhouette, wardrobe materials, facial markers, lighting architecture..."
                  className="w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="space-y-1.5">
                <label className="block space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    Negative Prompt / Guardrails
                  </span>
                  <textarea
                    rows={3}
                    value={formState.negative_prompt}
                    onFocus={handleFieldFocus}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        negative_prompt: e.target.value,
                      }))
                    }
                    placeholder="plastic skin, distorted hands, extra limbs, modern signage..."
                    className="w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>
                {formState.asset_type === 'character' && (
                  <p className="text-[11px] leading-relaxed text-[#57534E]">
                    Keep only universal quality or style guardrails here (e.g. 3D CGI, blurry, extra limbs). Eye of Odin automatically prevents cross-character negative collisions in two-shots.
                  </p>
                )}
              </div>
            </div>

            {/* 3-Tier Framing-Scoped Character Anatomy Editor */}
            {formState.asset_type === 'character' && (() => {
              const filledTiers = countAnatomyTiersFilled(formState.anatomy_tiers_json);
              return (
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={anatomyOpen}
                      onClick={() => setAnatomyOpen((prev) => !prev)}
                      className="flex min-h-[44px] min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                    >
                      <Layers
                        className="h-4 w-4 shrink-0 text-[#C84B31]"
                        aria-hidden="true"
                      />
                      <span className="font-serif text-base font-medium text-[#191817]">
                        3-Tier Framing-Scoped Anatomy
                      </span>
                      {filledTiers > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#3B6E5C]">
                          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{filledTiers}/3 tiers set</span>
                        </span>
                      )}
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#57534E]">
                        {anatomyOpen ? (
                          <ChevronUp className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleAutoSplitAnatomyTiers}
                      disabled={isAnyBusy || !formState.visual_prompt.trim()}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#191817]/20 bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                      <span>Auto-Split</span>
                    </button>
                  </div>

                  {anatomyOpen && (
                    <div className="space-y-3 border-t border-[#E2DFD7] pt-3 min-w-0">
                      <p className="text-[11px] leading-relaxed text-[#57534E]">
                        Prevents full-body wardrobe tokens (boots, trousers) from leaking into tight ECU face shots. Click Auto-Split to slice your Canonical Visual Prompt automatically.
                      </p>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 min-w-0">
                        <label className="block min-w-0 space-y-1.5">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            ECU Face &amp; Head
                          </span>
                          <textarea
                            rows={3}
                            maxLength={800}
                            value={formState.anatomy_tiers_json.head ?? ''}
                            onFocus={handleFieldFocus}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                anatomy_tiers_json: {
                                  ...prev.anatomy_tiers_json,
                                  head: e.target.value,
                                },
                              }))
                            }
                            placeholder="Face shape, eyes, brow, hair, scar, glasses, headgear..."
                            className="w-full min-w-0 resize-y rounded-xl border border-[#DCD9D0] bg-white p-3 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                          />
                        </label>

                        <label className="block min-w-0 space-y-1.5">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            CU Upper Torso &amp; Collar
                          </span>
                          <textarea
                            rows={3}
                            maxLength={1200}
                            value={formState.anatomy_tiers_json.upperTorso ?? ''}
                            onFocus={handleFieldFocus}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                anatomy_tiers_json: {
                                  ...prev.anatomy_tiers_json,
                                  upperTorso: e.target.value,
                                },
                              }))
                            }
                            placeholder="Head details plus shoulders, jacket collar, gloves, chest badge..."
                            className="w-full min-w-0 resize-y rounded-xl border border-[#DCD9D0] bg-white p-3 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                          />
                        </label>

                        <label className="block min-w-0 space-y-1.5">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Wide Full Silhouette &amp; Gear
                          </span>
                          <textarea
                            rows={3}
                            maxLength={1600}
                            value={formState.anatomy_tiers_json.fullBody ?? ''}
                            onFocus={handleFieldFocus}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                anatomy_tiers_json: {
                                  ...prev.anatomy_tiers_json,
                                  fullBody: e.target.value,
                                },
                              }))
                            }
                            placeholder="Full stature, coat hem, trousers, boots, carried weapons or gear..."
                            className="w-full min-w-0 resize-y rounded-xl border border-[#DCD9D0] bg-white p-3 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Voice / Sonic Profile + Collapsible Advanced AI Parameters */}
            <div className="space-y-3">
              <label className="block space-y-1.5 sm:max-w-md">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  {formState.asset_type === 'sound_motif'
                    ? 'Instrumentation / Foley Profile'
                    : 'Voice / Sonic Profile'}
                </span>
                <input
                  type="text"
                  value={formState.voice_profile}
                  onFocus={handleFieldFocus}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      voice_profile: e.target.value,
                    }))
                  }
                  placeholder="e.g. Low cello ostinato · ElevenLabs Baritone"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 p-3 space-y-3">
                <button
                  type="button"
                  aria-expanded={advancedAiOpen}
                  onClick={() => setAdvancedAiOpen((prev) => !prev)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[#191817]"
                >
                  <span>Advanced AI Parameters</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#57534E]">
                    <span>Seed, LoRA, Checkpoint &amp; PNG</span>
                    {advancedAiOpen ? (
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    )}
                  </span>
                </button>

                {advancedAiOpen && (
                  <div className="space-y-3 pt-1 border-t border-[#E2DFD7]">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 min-w-0">
                      <label className="space-y-1.5 min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                          Seed / --sref Lock
                        </span>
                        <input
                          type="text"
                          value={formState.seed_lock}
                          onFocus={handleFieldFocus}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, seed_lock: e.target.value }))
                          }
                          placeholder="e.g. 384920194 · --sref 91204"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] tabular-nums placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <label className="space-y-1.5 min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                          Model Checkpoint
                        </span>
                        <input
                          type="text"
                          value={formState.model_checkpoint}
                          onFocus={handleFieldFocus}
                          onChange={(e) =>
                            setFormState((prev) => ({
                              ...prev,
                              model_checkpoint: e.target.value,
                            }))
                          }
                          placeholder="e.g. Flux.1 Dev / Kling 1.6"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <label className="space-y-1.5 min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                          LoRA / Ref Hash
                        </span>
                        <input
                          type="text"
                          value={formState.lora_hash}
                          onFocus={handleFieldFocus}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, lora_hash: e.target.value }))
                          }
                          placeholder="e.g. kai_v3_0.85"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] tabular-nums placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#DCD9D0] bg-white px-3 py-2.5">
                      <span className="text-[11px] text-[#57534E]">
                        Import embedded prompt, seed &amp; checkpoint from a ComfyUI PNG export.
                      </span>
                      <button
                        type="button"
                        onClick={() => pngInputRef.current?.click()}
                        disabled={isAnyBusy}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                      >
                        <FileImage className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                        <span>
                          {localBusy === 'png' ? 'Reading PNG…' : 'Extract ComfyUI PNG'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* External Reference Still URL + Live Preview */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <label className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Reference Still URL (External Image URL)
                </span>
                <input
                  type="url"
                  value={formState.reference_image_url}
                  onFocus={handleFieldFocus}
                  onChange={(e) => {
                    const nextUrl = e.target.value;
                    setFormState((prev) => ({
                      ...prev,
                      reference_image_url: nextUrl,
                      ...(prev.asset_type === 'character'
                        ? {
                            reference_sheet_json: {
                              ...prev.reference_sheet_json,
                              frontImageUrl: nextUrl,
                            },
                          }
                        : {}),
                    }));
                  }}
                  placeholder="https://images.example.com/turnaround-plate.png"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#ECEAE4] p-1">
                <SafeImage
                  src={formState.reference_image_url}
                  alt={formState.name || 'Reference preview'}
                  className="h-full w-full rounded-lg object-cover"
                  fallback={renderAssetTypeIcon(
                    formState.asset_type,
                    'h-5 w-5 text-[#57534E]'
                  )}
                />
              </div>
            </div>

            {/* Character Redraw Photo in Series Style Studio Widget */}
            {formState.asset_type === 'character' && (() => {
              const selectedPreset =
                BUILTIN_ARMORY_STYLE_GALLERY.find(
                  (preset) => preset.id === stylizeStyleSlug
                ) ?? BUILTIN_ARMORY_STYLE_GALLERY[0];
              const sourcePreviewSrc =
                sourcePhotoPayload?.dataUrl ??
                (isValidHttpsReferenceUrl(formState.raw_source_photo_url)
                  ? formState.raw_source_photo_url.trim()
                  : '');
              const turnaroundPreviewSrc = formState.stylized_turnaround_url.trim();
              const hasTurnaroundPreview = isValidImagePreviewSrc(turnaroundPreviewSrc);
              const activeBindingMeta =
                REFERENCE_BINDING_MODES.find(
                  (mode) => mode.value === formState.reference_binding_mode
                ) ?? REFERENCE_BINDING_MODES[0];

              return (
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-4 min-w-0">
                  <button
                    type="button"
                    aria-expanded={stylizerOpen}
                    onClick={() => setStylizerOpen((prev) => !prev)}
                    className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 text-left"
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <Sparkles
                        className="h-4 w-4 shrink-0 text-[#C84B31]"
                        aria-hidden="true"
                      />
                      <span className="font-serif text-base font-medium text-[#191817]">
                        Redraw Photo in Series Style
                      </span>
                      {hasTurnaroundPreview && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                          <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>16:9 Sheet Ready</span>
                        </span>
                      )}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#57534E]">
                      <span>{stylizerOpen ? 'Hide' : 'Expand'}</span>
                      {stylizerOpen ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                  </button>

                  {stylizerOpen && (
                    <div className="space-y-4 border-t border-[#E2DFD7] pt-3 min-w-0">
                      <p className="text-[11px] leading-relaxed text-[#57534E]">
                        Upload or paste a photo to redraw it client-side (EXIF stripped, max 1536px WebP/JPEG) into a clean 16:9 3-panel series model sheet for @Element locking.
                      </p>

                      {stylizeFeedback && (
                        <div
                          role={stylizeFeedback.type === 'error' ? 'alert' : 'status'}
                          className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                            stylizeFeedback.type === 'error'
                              ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                              : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                          }`}
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            {stylizeFeedback.type === 'error' ? (
                              <AlertCircle
                                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <CheckCircle2
                                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span className="min-w-0 leading-relaxed break-words">
                              {stylizeFeedback.message}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setStylizeFeedback(null)}
                            aria-label="Dismiss stylizer message"
                            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-black/5"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}

                      {/* Source Photo Upload / Paste Zone */}
                      <div
                        tabIndex={0}
                        onPaste={handleSourcePhotoPaste}
                        aria-label="Reference photo upload or paste zone"
                        className="flex flex-col gap-3 rounded-xl border border-dashed border-[#DCD9D0] bg-white p-3.5 outline-none focus:border-[#191817] sm:flex-row sm:items-center min-w-0"
                      >
                        <input
                          ref={sourcePhotoInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleSourcePhotoFileChange}
                          className="hidden"
                        />

                        <div className="relative flex aspect-square h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#2B2927] bg-[#161514]">
                          {sourcePreviewSrc ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={sourcePreviewSrc}
                              alt={sourcePhotoPayload?.name || 'Source reference photo'}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <UserRound
                              className="h-6 w-6 text-[#FAF9F6]/45"
                              aria-hidden="true"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-[#191817]">
                              {sourcePhotoPayload
                                ? `${sourcePhotoPayload.name} (${sourcePhotoPayload.width}×${sourcePhotoPayload.height})`
                                : isValidHttpsReferenceUrl(formState.raw_source_photo_url)
                                  ? 'Saved remote source photo attached'
                                  : 'Drop in a photo (upload or press Ctrl+V / ⌘V)'}
                            </p>
                            <p className="text-[11px] text-[#57534E]">
                              Downscaled on-device to 1536px max edge with EXIF metadata removed before sending.
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={stylizing}
                              onClick={() => sourcePhotoInputRef.current?.click()}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                            >
                              <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Upload Photo</span>
                            </button>

                            <button
                              type="button"
                              disabled={stylizing}
                              onClick={() => void handlePastePhotoFromClipboard()}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                            >
                              <ClipboardPaste
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>Paste Photo</span>
                            </button>

                            {(sourcePhotoPayload || formState.raw_source_photo_url.trim()) && (
                              <button
                                type="button"
                                disabled={stylizing}
                                onClick={() => {
                                  setSourcePhotoPayload(null);
                                  setFormState((prev) => ({
                                    ...prev,
                                    raw_source_photo_url: '',
                                  }));
                                }}
                                className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-semibold text-[#57534E] hover:text-[#191817] disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Clear</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Controls: Style Selector (20 Presets) & Role Gear Hint */}
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 min-w-0">
                        <label className="block min-w-0 space-y-1.5">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Series Visual Style ({BUILTIN_ARMORY_STYLE_GALLERY.length} Presets)
                          </span>
                          <select
                            value={stylizeStyleSlug}
                            onFocus={handleFieldFocus}
                            onChange={(e) => setStylizeStyleSlug(e.target.value)}
                            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
                          >
                            {ARMORY_STYLE_GROUP_OPTIONS.map((group) => (
                              <optgroup key={group.key} label={group.label}>
                                {group.presets.map((preset) => (
                                  <option key={preset.id} value={preset.id}>
                                    {preset.name} ({preset.shortTag})
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                          {selectedPreset && (
                            <span className="block text-[11px] text-[#57534E] leading-snug">
                              {selectedPreset.groupLabel} · {selectedPreset.shortTag}
                            </span>
                          )}
                        </label>

                        <label className="block min-w-0 space-y-1.5">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Role &amp; Signature Gear Hint
                          </span>
                          <input
                            type="text"
                            maxLength={240}
                            value={stylizeRoleGearHint}
                            onFocus={handleFieldFocus}
                            onChange={(e) => setStylizeRoleGearHint(e.target.value)}
                            placeholder="vintage boxing gloves, taped wrists, brass locket"
                            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                          />
                          <span className="block text-[11px] text-[#57534E]">
                            Added to the 3/4 Action panel while scrubbing stray chest logos.
                          </span>
                        </label>
                      </div>

                      {/* Billing Toggle + Primary Redraw CTA */}
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between min-w-0">
                        <div
                          role="group"
                          aria-label="Stylizer billing mode"
                          className="flex flex-wrap items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white p-1"
                        >
                          <button
                            type="button"
                            aria-pressed={stylizeBillingMode === 'byok'}
                            onClick={() => setStylizeBillingMode('byok')}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                              stylizeBillingMode === 'byok'
                                ? 'bg-[#191817] text-[#FAF9F6]'
                                : 'text-[#57534E] hover:text-[#191817]'
                            }`}
                          >
                            <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>My Key ($0)</span>
                          </button>

                          <button
                            type="button"
                            aria-pressed={stylizeBillingMode === 'spark_credits'}
                            onClick={() => setStylizeBillingMode('spark_credits')}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold tabular-nums transition-colors ${
                              stylizeBillingMode === 'spark_credits'
                                ? 'bg-[#191817] text-[#FAF9F6]'
                                : 'text-[#57534E] hover:text-[#191817]'
                            }`}
                          >
                            <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{WORLD_ASSET_STYLIZE_SPARK_COST} Spark</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={
                            stylizing ||
                            (!sourcePhotoPayload &&
                              !isValidHttpsReferenceUrl(formState.raw_source_photo_url))
                          }
                          onClick={() => void handleStylizeCharacterPhoto()}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {stylizing ? (
                            <>
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C84B31]"
                                aria-hidden="true"
                              />
                              <span>Redrawing Sheet…</span>
                            </>
                          ) : (
                            <>
                              <Sparkles
                                className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
                                aria-hidden="true"
                              />
                              <span>Redraw Photo in Series Style</span>
                            </>
                          )}
                        </button>
                      </div>

                      {/* 16:9 3-Panel Turnaround Preview + Slice Action */}
                      <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-white p-3.5 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                              16:9 3-Panel Turnaround Sheet
                            </span>
                            <span className="block text-[11px] text-[#57534E]">
                              Front | 3/4 Action | 3-Expression Strip
                            </span>
                          </div>

                          <button
                            type="button"
                            disabled={slicingTurnaround || !hasTurnaroundPreview}
                            onClick={() => void handleSliceTurnaroundSheet()}
                            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#191817]/25 bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {slicingTurnaround ? (
                              <>
                                <Loader2
                                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                                  aria-hidden="true"
                                />
                                <span>Slicing…</span>
                              </>
                            ) : (
                              <>
                                <Scissors
                                  className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
                                  aria-hidden="true"
                                />
                                <span>Slice into 3 @Element Panels</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-[#2B2927] bg-[#161514]">
                          {SAFE_IMAGE_DATA_URL_RE.test(turnaroundPreviewSrc) ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={turnaroundPreviewSrc}
                              alt={`${formState.name || 'Character'} 16:9 3-panel turnaround sheet`}
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <SafeImage
                              key={turnaroundPreviewSrc || 'empty-stylized-sheet'}
                              src={turnaroundPreviewSrc}
                              alt={`${formState.name || 'Character'} 16:9 3-panel turnaround sheet`}
                              className="h-full w-full object-contain"
                              fallback={
                                <div className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
                                  <Layers
                                    className="h-6 w-6 text-[#FAF9F6]/45"
                                    aria-hidden="true"
                                  />
                                  <span className="text-xs font-medium text-[#FAF9F6]/75">
                                    No 16:9 turnaround sheet yet
                                  </span>
                                  <span className="text-[11px] text-[#FAF9F6]/50">
                                    Front · 3/4 Action · 3-Expression Strip
                                  </span>
                                </div>
                              }
                            />
                          )}
                        </div>

                        <label className="block min-w-0 space-y-1">
                          <span className="sr-only">Stylized turnaround HTTPS URL</span>
                          <input
                            type="url"
                            value={formState.stylized_turnaround_url}
                            onFocus={handleFieldFocus}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                stylized_turnaround_url: e.target.value,
                              }))
                            }
                            placeholder="https://... generated or uploaded 16:9 turnaround sheet URL"
                            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                          />
                        </label>

                        {sliceFeedback && (
                          <div
                            role={sliceFeedback.type === 'error' ? 'alert' : 'status'}
                            className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                              sliceFeedback.type === 'error'
                                ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                                : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            }`}
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              {sliceFeedback.type === 'error' ? (
                                <AlertCircle
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <CheckCircle2
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="min-w-0 leading-relaxed break-words">
                                {sliceFeedback.message}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSliceFeedback(null)}
                              aria-label="Dismiss slice message"
                              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-black/5"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}

                        {slicedPanels.length > 0 && (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1 min-w-0">
                            {slicedPanels.map((panel) => {
                              const safeFileName = `${(formState.name.trim() || 'character')
                                .toLowerCase()
                                .replace(/[^a-z0-9]+/g, '-')
                                .replace(/^-|-$/g, '') || 'character'}-${panel.slot}.${panel.ext}`;
                              return (
                                <div
                                  key={panel.slot}
                                  className="flex min-w-0 flex-col gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5"
                                >
                                  <span className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-[#191817]">
                                    {panel.label}
                                  </span>
                                  <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-[#2B2927] bg-[#161514]">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={panel.dataUrl}
                                      alt={`${formState.name || 'Character'} ${panel.label} slice`}
                                      className="h-full w-full object-contain"
                                    />
                                  </div>
                                  <a
                                    href={panel.dataUrl}
                                    download={safeFileName}
                                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                                  >
                                    <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    <span>Download ({panel.width}×{panel.height})</span>
                                  </a>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* Reference Binding Mode 3-Way Segmented Control */}
                      <div className="space-y-2 min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Reference Binding Mode
                        </span>
                        <div
                          role="radiogroup"
                          aria-label="Character reference binding mode"
                          className="grid grid-cols-1 gap-1.5 rounded-2xl border border-[#DCD9D0] bg-white p-1.5 sm:grid-cols-3 min-w-0"
                        >
                          {REFERENCE_BINDING_MODES.map((mode) => {
                            const selected =
                              formState.reference_binding_mode === mode.value;
                            return (
                              <button
                                key={mode.value}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                onClick={() =>
                                  setFormState((prev) => ({
                                    ...prev,
                                    reference_binding_mode: mode.value,
                                  }))
                                }
                                className={`inline-flex min-h-[44px] min-w-0 items-center justify-center rounded-xl px-3 py-2 text-center text-xs font-semibold leading-tight transition-colors ${
                                  selected
                                    ? 'bg-[#191817] text-[#FAF9F6]'
                                    : 'bg-transparent text-[#57534E] hover:bg-[#F6F4EF] hover:text-[#191817]'
                                }`}
                              >
                                <span className="break-words">{mode.label}</span>
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-[#57534E] leading-relaxed">
                          {activeBindingMeta.hint}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Character Multi-Angle Turnaround & @Element Lock */}
            {formState.asset_type === 'character' && (() => {
              const formAngleCount = countCharacterReferenceAngles(
                formState.reference_sheet_json
              );
              return (
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3 min-w-0">
                  <button
                    type="button"
                    aria-expanded={turnaroundOpen}
                    onClick={() => setTurnaroundOpen((prev) => !prev)}
                    className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 text-left"
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-serif text-base font-medium text-[#191817]">
                        Multi-Angle Turnaround &amp; @Element Lock
                      </span>
                      {formAngleCount >= 1 && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#3B6E5C]">
                          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            {formAngleCount}/3 angles locked
                          </span>
                        </span>
                      )}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#57534E]">
                      <span>{turnaroundOpen ? 'Hide' : 'Expand'}</span>
                      {turnaroundOpen ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                  </button>

                  {turnaroundOpen && (
                    <div className="space-y-3 border-t border-[#E2DFD7] pt-3 min-w-0">
                      <p className="text-[11px] leading-relaxed text-[#57534E]">
                        Lock three consistent character angles for @Element identity across shots. Front Portrait stays synced with Reference Still URL above.
                      </p>

                      {turnaroundFeedback && (
                        <div
                          role={turnaroundFeedback.type === 'error' ? 'alert' : 'status'}
                          className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                            turnaroundFeedback.type === 'error'
                              ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                              : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                          }`}
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            {turnaroundFeedback.type === 'error' ? (
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span className="min-w-0 leading-relaxed break-words">
                              {turnaroundFeedback.message}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setTurnaroundFeedback(null)}
                            aria-label="Dismiss turnaround message"
                            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-black/5"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
                        {CHARACTER_TURNAROUND_SLOTS.map((meta) => {
                          const slotUrl =
                            formState.reference_sheet_json[meta.field] ?? '';
                          const isGeneratingThis = generatingSlot === meta.slot;
                          return (
                            <div
                              key={meta.slot}
                              className="flex min-w-0 flex-col justify-between gap-2.5 rounded-xl border border-[#E2DFD7] bg-white p-3"
                            >
                              <div className="flex min-w-0 items-center justify-between gap-1">
                                <span className="truncate text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                                  {meta.label}
                                </span>
                                {slotUrl.trim().length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleTurnaroundUrlChange(meta, '')}
                                    aria-label={`Clear ${meta.label}`}
                                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]"
                                  >
                                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </div>

                              <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-[#2B2927] bg-[#161514]">
                                <SafeImage
                                  key={slotUrl || `empty-${meta.slot}`}
                                  src={slotUrl}
                                  alt={`${formState.name || 'Character'} ${meta.label}`}
                                  className="h-full w-full object-contain"
                                  fallback={
                                    <div className="flex flex-col items-center justify-center gap-1 px-2 text-center">
                                      <UserRound
                                        className="h-5 w-5 text-[#FAF9F6]/45"
                                        aria-hidden="true"
                                      />
                                      <span className="text-[11px] font-medium text-[#FAF9F6]/70">
                                        {slotUrl.trim()
                                          ? 'Preview unavailable'
                                          : 'No angle yet'}
                                      </span>
                                    </div>
                                  }
                                />
                              </div>

                              <label className="block min-w-0">
                                <span className="sr-only">{meta.label} HTTPS URL</span>
                                <input
                                  type="url"
                                  value={slotUrl}
                                  onFocus={handleFieldFocus}
                                  onChange={(e) =>
                                    handleTurnaroundUrlChange(meta, e.target.value)
                                  }
                                  placeholder={meta.placeholder}
                                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                                />
                              </label>

                              <button
                                type="button"
                                disabled={generatingSlot !== null}
                                onClick={() => void handleGenerateTurnaroundAngle(meta)}
                                className="inline-flex min-h-[44px] w-full flex-wrap items-center justify-center gap-1.5 rounded-full bg-[#191817] px-3 py-2 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                              >
                                {isGeneratingThis ? (
                                  <>
                                    <Loader2
                                      className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C84B31]"
                                      aria-hidden="true"
                                    />
                                    <span>Generating…</span>
                                  </>
                                ) : (
                                  <>
                                    <Sparkles
                                      className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
                                      aria-hidden="true"
                                    />
                                    <span>Generate Angle</span>
                                    <span className="rounded-full bg-[#FAF9F6]/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                                      My Key · $0 / 1 ⚡
                                    </span>
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                        <label className="block min-w-0 space-y-1">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Element Voice ID
                          </span>
                          <input
                            type="text"
                            value={formState.reference_sheet_json.elementVoiceId ?? ''}
                            onFocus={handleFieldFocus}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                reference_sheet_json: {
                                  ...prev.reference_sheet_json,
                                  elementVoiceId: e.target.value,
                                },
                              }))
                            }
                            placeholder="e.g. eleven_kai_baritone_v2"
                            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                          />
                        </label>

                        <label className="block min-w-0 space-y-1">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Reference Motion Clip URL
                          </span>
                          <input
                            type="url"
                            value={formState.reference_sheet_json.referenceClipUrl ?? ''}
                            onFocus={handleFieldFocus}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                reference_sheet_json: {
                                  ...prev.reference_sheet_json,
                                  referenceClipUrl: e.target.value,
                                },
                              }))
                            }
                            placeholder="https://... reference motion clip"
                            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Lens & LUT Specific Fields */}
            {formState.asset_type === 'lens_lut' && (
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3">
                <h4 className="font-serif text-base font-medium text-[#191817]">
                  Camera Optics &amp; LUT Architecture
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Lens Stock
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.lensStock ?? ''}
                      onFocus={handleFieldFocus}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          camera_lut_rules: {
                            ...prev.camera_lut_rules,
                            lensStock: e.target.value,
                          },
                        }))
                      }
                      placeholder="Anamorphic 40mm / 75mm"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Film Grain &amp; Gate
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.filmGrain ?? ''}
                      onFocus={handleFieldFocus}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          camera_lut_rules: {
                            ...prev.camera_lut_rules,
                            filmGrain: e.target.value,
                          },
                        }))
                      }
                      placeholder="Kodak 5219 tungsten grain"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Lighting Palette
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.lightingPalette ?? ''}
                      onFocus={handleFieldFocus}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          camera_lut_rules: {
                            ...prev.camera_lut_rules,
                            lightingPalette: e.target.value,
                          },
                        }))
                      }
                      placeholder="Wet sodium contrast"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Color LUT
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.colorLut ?? ''}
                      onFocus={handleFieldFocus}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          camera_lut_rules: {
                            ...prev.camera_lut_rules,
                            colorLut: e.target.value,
                          },
                        }))
                      }
                      placeholder="Kodak 2383 Print Emulation"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1 sm:col-span-2">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Aspect &amp; Framing Guidance
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.aspectGuidance ?? ''}
                      onFocus={handleFieldFocus}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          camera_lut_rules: {
                            ...prev.camera_lut_rules,
                            aspectGuidance: e.target.value,
                          },
                        }))
                      }
                      placeholder="2.35:1 anamorphic squeeze with horizontal streak flares"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>
                </div>

                {/* Beat-Role Conditional VFX Rules Disclosure */}
                {(() => {
                  const overrideCount = countBeatVfxOverrides(
                    formState.beat_vfx_rules_json
                  );
                  return (
                    <div className="rounded-xl border border-[#E2DFD7] bg-white p-3 space-y-3 min-w-0">
                      <button
                        type="button"
                        aria-expanded={lensVfxEditorOpen}
                        onClick={() => setLensVfxEditorOpen((prev) => !prev)}
                        className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 text-left"
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-2">
                          <SlidersHorizontal
                            className="h-4 w-4 shrink-0 text-[#C84B31]"
                            aria-hidden="true"
                          />
                          <span className="font-serif text-sm font-medium text-[#191817]">
                            Beat-Role Conditional VFX Rules
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                              overrideCount > 0
                                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#57534E]'
                            }`}
                          >
                            {overrideCount > 0
                              ? `${overrideCount} override${overrideCount === 1 ? '' : 's'}`
                              : 'Defaults active'}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#57534E]">
                          <span>{lensVfxEditorOpen ? 'Hide' : 'Configure'}</span>
                          {lensVfxEditorOpen ? (
                            <ChevronUp className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          )}
                        </span>
                      </button>

                      {lensVfxEditorOpen && (
                        <div className="space-y-3 border-t border-[#ECE9E1] pt-3 min-w-0">
                          <p className="text-[11px] leading-relaxed text-[#57534E]">
                            Control which VFX tokens this Virtual Lens &amp; LUT clamps or allows per beat role (e.g. Comic Deadpan Hold clamps fire/sparks by default while Impact Apex allows kinetic flashes).
                          </p>

                          <div className="space-y-3 min-w-0">
                            {BEAT_ROLE_VFX_ENVELOPES.map((envelope) => {
                              const rule = formState.beat_vfx_rules_json[envelope.role];
                              const hasOverride = Boolean(
                                (rule?.suppressTokens?.length ?? 0) > 0 ||
                                  (rule?.allowTokens?.length ?? 0) > 0 ||
                                  rule?.directive?.trim()
                              );
                              const badge = buildBeatVfxSummaryBadge(envelope);
                              return (
                                <div
                                  key={envelope.role}
                                  className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                      <span className="text-xs font-semibold text-[#191817]">
                                        {envelope.label}
                                      </span>
                                      <span
                                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                      >
                                        {badge.label}
                                      </span>
                                      <span className="text-[10px] font-medium text-[#57534E] tabular-nums">
                                        {envelope.defaultDurationSeconds}s default
                                      </span>
                                    </div>

                                    {hasOverride && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleResetBeatVfxRole(envelope.role)
                                        }
                                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-white px-3 text-[11px] font-semibold text-[#57534E] hover:text-[#191817]"
                                      >
                                        <X className="h-3 w-3" aria-hidden="true" />
                                        <span>Reset to Default</span>
                                      </button>
                                    )}
                                  </div>

                                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 min-w-0">
                                    <label className="block min-w-0 space-y-1">
                                      <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                                        Extra Suppress Tokens (comma-separated)
                                      </span>
                                      <input
                                        type="text"
                                        onFocus={handleFieldFocus}
                                        value={
                                          beatVfxTokenDrafts[envelope.role]?.suppress ??
                                          (rule?.suppressTokens ?? []).join(', ')
                                        }
                                        onChange={(e) =>
                                          handleUpdateBeatVfxRule(envelope.role, {
                                            suppressTokensRaw: e.target.value,
                                          })
                                        }
                                        placeholder={
                                          envelope.suppressPrematureVfx
                                            ? 'fire, sparks, aura (already clamped by default)'
                                            : 'e.g. lens flare, embers, smoke'
                                        }
                                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                                      />
                                    </label>

                                    <label className="block min-w-0 space-y-1">
                                      <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                                        Override Allow Tokens (comma-separated)
                                      </span>
                                      <input
                                        type="text"
                                        onFocus={handleFieldFocus}
                                        value={
                                          beatVfxTokenDrafts[envelope.role]?.allow ??
                                          (rule?.allowTokens ?? []).join(', ')
                                        }
                                        onChange={(e) =>
                                          handleUpdateBeatVfxRule(envelope.role, {
                                            allowTokensRaw: e.target.value,
                                          })
                                        }
                                        placeholder={
                                          envelope.suppressPrematureVfx
                                            ? 'e.g. speed lines (un-clamp for this style)'
                                            : 'e.g. impact flash, shockwave'
                                        }
                                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                                      />
                                    </label>
                                  </div>

                                  <label className="block min-w-0 space-y-1">
                                    <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                                      Directive Override (Optional)
                                    </span>
                                    <input
                                      type="text"
                                      maxLength={240}
                                      onFocus={handleFieldFocus}
                                      value={rule?.directive ?? ''}
                                      onChange={(e) =>
                                        handleUpdateBeatVfxRule(envelope.role, {
                                          directive: e.target.value,
                                        })
                                      }
                                      placeholder={
                                        envelope.directive ||
                                        'Optional beat-specific camera/VFX instruction...'
                                      }
                                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                                    />
                                  </label>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Character Voice Lock (Gemini 3.8 TTS) */}
            {formState.asset_type === 'character' && (() => {
              const voiceLocked = hasLockedVoiceProfile(formState.voice_profile_json);
              const voiceLabel = getLockedVoiceDisplayLabel(formState.voice_profile_json);
              const selectedVoicePreset = formState.voice_profile_json.voiceName?.trim() ?? '';
              const matchedVoiceOption = selectedVoicePreset
                ? ODIN_PREBUILT_VOICES.find(
                    (opt) => opt.name.toLowerCase() === selectedVoicePreset.toLowerCase()
                  )
                : undefined;
              const sampleAudioUrl = formState.voice_profile_json.sampleAudioUrl?.trim() ?? '';
              const hasValidSampleAudio = isValidHttpsReferenceUrl(sampleAudioUrl);
              const playableSampleAudioUrl = hasValidSampleAudio
                ? sampleAudioUrl
                : ephemeralAuditionDataUrl;
              const hasAnyVoiceDraft = Boolean(
                voiceLocked ||
                  formState.voice_profile_json.actingStyleCue?.trim() ||
                  sampleAudioUrl ||
                  ephemeralAuditionDataUrl
              );

              return (
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3 min-w-0">
                  <button
                    type="button"
                    aria-expanded={voiceLockOpen}
                    onClick={() => setVoiceLockOpen((prev) => !prev)}
                    className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 text-left"
                  >
                    <span className="flex min-w-0 flex-wrap items-center gap-2">
                      <Mic
                        className="h-4 w-4 shrink-0 text-[#C84B31]"
                        aria-hidden="true"
                      />
                      <span className="font-serif text-base font-medium text-[#191817]">
                        Character Voice Lock (Gemini 3.8 TTS)
                      </span>
                      {voiceLocked && (
                        <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">Voice Locked · {voiceLabel}</span>
                        </span>
                      )}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-[#57534E]">
                      <span>{voiceLockOpen ? 'Hide' : 'Expand'}</span>
                      {voiceLockOpen ? (
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                  </button>

                  {voiceLockOpen && (
                    <div className="space-y-3 border-t border-[#E2DFD7] pt-3 min-w-0">
                      <p className="text-[11px] leading-relaxed text-[#57534E]">
                        Lock a consistent Gemini 3.8 TTS voice and acting cue for telepathy, narration, and ADR stems across every shot.
                      </p>

                      {voiceFeedback && (
                        <div
                          role={voiceFeedback.type === 'error' ? 'alert' : 'status'}
                          className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                            voiceFeedback.type === 'error'
                              ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                              : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                          }`}
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            {voiceFeedback.type === 'error' ? (
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span className="min-w-0 leading-relaxed break-words">
                              {voiceFeedback.message}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setVoiceFeedback(null)}
                            aria-label="Dismiss voice audition message"
                            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-black/5"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
                        <label className="block min-w-0 space-y-1">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Prebuilt Voice
                          </span>
                          <select
                            value={matchedVoiceOption ? matchedVoiceOption.name : ''}
                            onFocus={handleFieldFocus}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                voice_profile_json: {
                                  ...prev.voice_profile_json,
                                  voiceName: e.target.value || undefined,
                                },
                              }))
                            }
                            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
                          >
                            <option value="">Select a Gemini voice…</option>
                            {ODIN_PREBUILT_VOICES.map((voice) => (
                              <option key={voice.name} value={voice.name}>
                                {voice.name} — {voice.archetype}
                              </option>
                            ))}
                          </select>
                          {matchedVoiceOption && (
                            <span className="block text-[11px] text-[#57534E]">
                              {matchedVoiceOption.toneSummary}
                            </span>
                          )}
                        </label>

                        <label className="block min-w-0 space-y-1">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Custom Voice ID (Optional)
                          </span>
                          <input
                            type="text"
                            maxLength={120}
                            onFocus={handleFieldFocus}
                            value={formState.voice_profile_json.customVoiceId ?? ''}
                            onChange={(e) =>
                              setFormState((prev) => ({
                                ...prev,
                                voice_profile_json: {
                                  ...prev.voice_profile_json,
                                  customVoiceId: e.target.value,
                                },
                              }))
                            }
                            placeholder="voice_custom_... (leave blank for prebuilt)"
                            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                          />
                        </label>
                      </div>

                      <label className="block min-w-0 space-y-1">
                        <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Acting Style Cue
                        </span>
                        <input
                          type="text"
                          maxLength={240}
                          onFocus={handleFieldFocus}
                          value={formState.voice_profile_json.actingStyleCue ?? ''}
                          onChange={(e) =>
                            setFormState((prev) => ({
                              ...prev,
                              voice_profile_json: {
                                ...prev.voice_profile_json,
                                actingStyleCue: e.target.value,
                              },
                            }))
                          }
                          placeholder='e.g. "deadpan dry monotone teenager"'
                          className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={auditioningVoice}
                          onClick={() => void handleAuditionCharacterVoice()}
                          className="inline-flex min-h-[44px] flex-wrap items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 py-2 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          {auditioningVoice ? (
                            <>
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C84B31]"
                                aria-hidden="true"
                              />
                              <span>Synthesizing Audition…</span>
                            </>
                          ) : (
                            <>
                              <Volume2
                                className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
                                aria-hidden="true"
                              />
                              <span>
                                Audition Voice ($0 My Key / {ODIN_TTS_SPARK_COST} ⚡)
                              </span>
                            </>
                          )}
                        </button>

                        {hasAnyVoiceDraft && (
                          <button
                            type="button"
                            disabled={auditioningVoice}
                            onClick={() => {
                              setVoiceFeedback(null);
                              setEphemeralAuditionDataUrl(null);
                              setFormState((prev) => ({
                                ...prev,
                                voice_profile_json: {},
                              }));
                            }}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Clear Voice</span>
                          </button>
                        )}
                      </div>

                      {playableSampleAudioUrl && (
                        <div className="space-y-1.5 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/60 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B6E5C]">
                              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                {hasValidSampleAudio
                                  ? 'Voice Audition Sample Ready'
                                  : 'Local Voice Audition Preview'}
                              </span>
                            </span>
                          </div>
                          <audio
                            controls
                            preload="metadata"
                            src={playableSampleAudioUrl}
                            className="w-full"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Character Foundry State / Wardrobe Variants Repeater */}
            {formState.asset_type === 'character' && (
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h4 className="font-serif text-base font-medium text-[#191817]">
                      Character State &amp; Wardrobe Variants
                    </h4>
                    <p className="text-[11px] text-[#57534E]">
                      Track visual evolution across a multi-episode season (injuries, outfits, age progression).
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddStateVariant}
                    disabled={!canUseAdvancedForge || isAnyBusy}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                  >
                    {!canUseAdvancedForge ? (
                      <Lock className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Add State Variant</span>
                  </button>
                </div>

                {!canUseAdvancedForge && (
                  <p className="rounded-xl border border-[#DCD9D0] bg-white px-3 py-2 text-[11px] text-[#57534E]">
                    Multi-episode State &amp; Wardrobe Variants unlock at Lv. 2 Artisan Maker Badge.
                  </p>
                )}

                {formState.state_variants.length === 0 ? (
                  <p className="text-xs text-[#57534E]">
                    No seasonal wardrobe or state variants yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {formState.state_variants.map((variant, idx) => (
                      <div
                        key={variant.id}
                        className="rounded-xl border border-[#E2DFD7] bg-white p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E] tabular-nums">
                            Variant #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveStateVariant(variant.id)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] px-3.5 text-[11px] font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:text-[#A63A22]"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 min-w-0">
                          <input
                            type="text"
                            onFocus={handleFieldFocus}
                            value={variant.label}
                            onChange={(e) =>
                              handleUpdateStateVariant(variant.id, 'label', e.target.value)
                            }
                            placeholder="Variant label (e.g. Rain Trenchcoat)"
                            className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                          />
                          <input
                            type="text"
                            onFocus={handleFieldFocus}
                            value={variant.episodeRange}
                            onChange={(e) =>
                              handleUpdateStateVariant(
                                variant.id,
                                'episodeRange',
                                e.target.value
                              )
                            }
                            placeholder="Episode range (e.g. Ep 01-03)"
                            className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs text-[#191817] tabular-nums placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                          />
                          <input
                            type="url"
                            onFocus={handleFieldFocus}
                            value={variant.referenceImageUrl ?? ''}
                            onChange={(e) =>
                              handleUpdateStateVariant(
                                variant.id,
                                'referenceImageUrl',
                                e.target.value
                              )
                            }
                            placeholder="Optional reference HTTPS URL"
                            className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                          />
                        </div>

                        <input
                          type="text"
                          onFocus={handleFieldFocus}
                          value={variant.promptDelta}
                          onChange={(e) =>
                            handleUpdateStateVariant(
                              variant.id,
                              'promptDelta',
                              e.target.value
                            )
                          }
                          placeholder="Prompt delta (e.g. damp navy trenchcoat, soot smudge on left temple, silver compass clasp)"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </form>
        </div>
      )}

      {/* Asset Cards Grid */}
      {filteredAssets.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#F1EFEA] p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E2DFD7] bg-white text-[#191817]">
            {activeTab === 'all' ? (
              <UserRound className="h-5 w-5" aria-hidden="true" />
            ) : (
              renderAssetTypeIcon(activeTab, 'h-5 w-5')
            )}
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h3 className="font-serif text-lg font-medium text-[#191817]">
              {normalizedSearch
                ? `No World Assets Match “${searchQuery.trim()}”`
                : activeTab === 'all'
                  ? 'Your World Vault Is Ready'
                  : `No ${ASSET_TYPE_META[activeTab].label} Yet`}
            </h3>
            <p className="text-xs leading-relaxed text-[#57534E]">
              {normalizedSearch
                ? 'Try a different character, location, lens, or voice keyword, or clear your search filter.'
                : 'Lock your protagonist seed, signature locations, props, or optical LUTs once so every scene stays visually cohesive.'}
            </p>
          </div>
          {normalizedSearch ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Clear Search</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openCreateEditor(activeTab === 'all' ? 'character' : activeTab)}
              disabled={isAnyBusy || (!canUseAdvancedForge && apprenticeCapReached)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Add {activeTab === 'all' ? 'Character' : ASSET_TYPE_META[activeTab].singular}
              </span>
            </button>
          )}
        </section>
      ) : (
        <section aria-label="World Vault Asset Cards">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 min-w-0">
            {filteredAssets.map((asset) => {
              const typeMeta = ASSET_TYPE_META[asset.asset_type];
              const isEditingThis = editorOpen && formState.editingId === asset.id;
              const isCopied = copiedAssetId === asset.id;
              const isSelectedForExport = selectedExportIds.includes(asset.id);
              const elementAngleCount =
                asset.asset_type === 'character'
                  ? countCharacterReferenceAngles(asset.reference_sheet_json)
                  : 0;
              const characterVoiceLocked =
                asset.asset_type === 'character' &&
                hasLockedVoiceProfile(asset.voice_profile_json);
              const characterVoiceLabel = characterVoiceLocked
                ? getLockedVoiceDisplayLabel(asset.voice_profile_json)
                : '';
              const hasStylizedSheet =
                asset.asset_type === 'character' &&
                isValidHttpsReferenceUrl(asset.stylized_turnaround_url ?? undefined);
              const characterAnatomyCount =
                asset.asset_type === 'character'
                  ? countAnatomyTiersFilled(asset.anatomy_tiers_json)
                  : 0;
              const characterBindingLabel =
                asset.asset_type === 'character'
                  ? getBindingModeShortLabel(asset.reference_binding_mode)
                  : '';
              const lensVfxOverrideCount =
                asset.asset_type === 'lens_lut'
                  ? countBeatVfxOverrides(asset.beat_vfx_rules_json)
                  : 0;
              const isLensVfxExpanded = Boolean(expandedLensVfxCardIds[asset.id]);

              return (
                <article
                  key={asset.id}
                  className={`flex min-w-0 flex-col justify-between rounded-2xl border bg-white p-4 shadow-[0_4px_16px_rgba(25,24,23,0.04)] transition-all ${
                    isEditingThis
                      ? 'border-[#191817] shadow-[0_8px_24px_rgba(25,24,23,0.08)]'
                      : 'border-[#E2DFD7]'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Top Row: Thumbnail + Title + Category */}
                    <div className="flex items-start gap-3">
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#ECEAE4] p-1">
                        <SafeImage
                          src={asset.reference_image_url}
                          alt={asset.name}
                          className="h-full w-full rounded-lg object-cover"
                          fallback={renderAssetTypeIcon(
                            asset.asset_type,
                            'h-5 w-5 text-[#57534E]'
                          )}
                        />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${typeMeta.badgeClass}`}
                          >
                            {renderAssetTypeIcon(asset.asset_type, 'h-3 w-3')}
                            <span>{typeMeta.singular}</span>
                          </span>

                          {canExportBountyKit && (
                            <label className="flex min-h-[44px] min-w-[44px] -my-1.5 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2.5 text-[10px] font-semibold text-[#57534E] hover:bg-[#F6F4EF]">
                              <input
                                type="checkbox"
                                checked={isSelectedForExport}
                                onChange={() => handleToggleExportSelection(asset.id)}
                                className="h-4 w-4 accent-[#3B6E5C]"
                              />
                              <span>Kit</span>
                            </label>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {isEditingThis && (
                            <span
                              className="h-1 w-1 shrink-0 rounded-full bg-[#C84B31]"
                              aria-hidden="true"
                            />
                          )}
                          <h3 className="font-serif text-base font-medium leading-snug text-[#191817] truncate">
                            {asset.name}
                          </h3>
                        </div>

                        {asset.role_tag.trim() && (
                          <p className="text-[11px] font-medium text-[#57534E] truncate">
                            {asset.role_tag}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Seed / Model / LoRA / Phase 23 Badges */}
                    {(elementAngleCount >= 1 ||
                      hasStylizedSheet ||
                      characterAnatomyCount >= 1 ||
                      asset.asset_type === 'character' ||
                      characterVoiceLocked ||
                      asset.seed_lock ||
                      asset.model_checkpoint ||
                      asset.lora_hash ||
                      asset.voice_profile) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {hasStylizedSheet && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                            <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>2D Sheet Locked</span>
                          </span>
                        )}
                        {asset.asset_type === 'character' && characterBindingLabel && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                            <span>{characterBindingLabel}</span>
                          </span>
                        )}
                        {characterAnatomyCount >= 1 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                            <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{characterAnatomyCount}/3 Tiers</span>
                          </span>
                        )}
                        {elementAngleCount >= 1 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>
                              @Element Ready · {elementAngleCount}{' '}
                              {elementAngleCount === 1 ? 'angle' : 'angles'}
                            </span>
                          </span>
                        )}
                        {characterVoiceLocked && (
                          <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                            <Mic className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              Voice Locked · {characterVoiceLabel}
                            </span>
                          </span>
                        )}
                        {asset.seed_lock && (
                          <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
                            {asset.seed_lock}
                          </span>
                        )}
                        {asset.model_checkpoint && (
                          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                            {asset.model_checkpoint}
                          </span>
                        )}
                        {asset.lora_hash && (
                          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E] tabular-nums">
                            LoRA: {asset.lora_hash}
                          </span>
                        )}
                        {asset.voice_profile && (
                          <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#3B6E5C]">
                            {asset.voice_profile}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Stylized 16:9 3-Panel Turnaround Preview on Character Cards */}
                    {hasStylizedSheet && (
                      <div className="space-y-1">
                        <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[#2B2927] bg-[#161514]">
                          <SafeImage
                            src={asset.stylized_turnaround_url}
                            alt={`${asset.name} 16:9 3-panel turnaround sheet`}
                            className="h-full w-full object-contain"
                            fallback={
                              <div className="flex h-full w-full items-center justify-center text-[11px] text-[#FAF9F6]/65">
                                Turnaround sheet preview unavailable
                              </div>
                            }
                          />
                        </div>
                        <span className="block text-[10px] font-medium text-[#57534E]">
                          Front · 3/4 Action · 3-Expression Strip
                        </span>
                      </div>
                    )}

                    {/* Visual Prompt Snippet */}
                    {asset.visual_prompt.trim() && (
                      <p className="rounded-xl border border-[#ECE9E1] bg-[#F6F4EF] p-3 text-xs leading-relaxed text-[#191817] line-clamp-3">
                        {asset.visual_prompt}
                      </p>
                    )}

                    {/* Character State / Wardrobe Variants Summary */}
                    {asset.asset_type === 'character' && asset.state_variants.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#57534E] tabular-nums">
                          {asset.state_variants.length} Season State Variant
                          {asset.state_variants.length === 1 ? '' : 's'}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {asset.state_variants.map((variant) => (
                            <span
                              key={variant.id}
                              className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#191817] tabular-nums"
                            >
                              <span>{variant.label}</span>
                              {variant.episodeRange && (
                                <span className="text-[#57534E]">
                                  · {variant.episodeRange}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Lens & LUT Spec Chips */}
                    {asset.asset_type === 'lens_lut' &&
                      (asset.camera_lut_rules.lensStock ||
                        asset.camera_lut_rules.filmGrain ||
                        asset.camera_lut_rules.colorLut) && (
                        <div className="flex flex-wrap gap-1.5">
                          {asset.camera_lut_rules.lensStock && (
                            <span className="rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                              {asset.camera_lut_rules.lensStock}
                            </span>
                          )}
                          {asset.camera_lut_rules.filmGrain && (
                            <span className="rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                              {asset.camera_lut_rules.filmGrain}
                            </span>
                          )}
                          {asset.camera_lut_rules.colorLut && (
                            <span className="rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                              {asset.camera_lut_rules.colorLut}
                            </span>
                          )}
                        </div>
                      )}

                    {/* Beat-Role Conditional VFX Rules Disclosure on Lens & LUT Cards */}
                    {asset.asset_type === 'lens_lut' && (
                      <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5 space-y-2 min-w-0">
                        <button
                          type="button"
                          aria-expanded={isLensVfxExpanded}
                          onClick={() =>
                            setExpandedLensVfxCardIds((prev) => ({
                              ...prev,
                              [asset.id]: !prev[asset.id],
                            }))
                          }
                          className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-2 px-1 text-left"
                        >
                          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <SlidersHorizontal
                              className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
                              aria-hidden="true"
                            />
                            <span className="text-xs font-semibold text-[#191817]">
                              Beat-Role VFX Rules
                            </span>
                            <span
                              className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                lensVfxOverrideCount > 0
                                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                  : 'border-[#DCD9D0] bg-white text-[#57534E]'
                              }`}
                            >
                              {lensVfxOverrideCount > 0
                                ? `${lensVfxOverrideCount} custom`
                                : 'Defaults'}
                            </span>
                          </span>
                          {isLensVfxExpanded ? (
                            <ChevronUp
                              className="h-4 w-4 shrink-0 text-[#57534E]"
                              aria-hidden="true"
                            />
                          ) : (
                            <ChevronDown
                              className="h-4 w-4 shrink-0 text-[#57534E]"
                              aria-hidden="true"
                            />
                          )}
                        </button>

                        {isLensVfxExpanded && (
                          <div className="space-y-2 border-t border-[#E2DFD7] pt-2 min-w-0">
                            <ul className="space-y-1.5">
                              {BEAT_ROLE_VFX_ENVELOPES.map((envelope) => {
                                const rule = asset.beat_vfx_rules_json?.[envelope.role];
                                const suppressCount = rule?.suppressTokens?.length ?? 0;
                                const allowCount = rule?.allowTokens?.length ?? 0;
                                const hasDirective = Boolean(rule?.directive?.trim());
                                const isCustom =
                                  suppressCount > 0 || allowCount > 0 || hasDirective;
                                return (
                                  <li
                                    key={envelope.role}
                                    className="rounded-lg border border-[#E2DFD7] bg-white px-2.5 py-2 text-[11px] space-y-1"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                      <span className="font-semibold text-[#191817]">
                                        {envelope.label}
                                      </span>
                                      <span
                                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                          envelope.suppressPrematureVfx
                                            ? 'border-[#C84B31]/25 bg-[#F9ECE8] text-[#A63A22]'
                                            : envelope.role === 'impact_apex'
                                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                              : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#57534E]'
                                        }`}
                                      >
                                        {envelope.suppressPrematureVfx
                                          ? 'Clamped'
                                          : envelope.role === 'impact_apex'
                                            ? 'Kinetic OK'
                                            : envelope.requiresSnapbackLock
                                              ? 'Snapback'
                                              : 'Open'}
                                      </span>
                                    </div>
                                    {isCustom ? (
                                      <p className="text-[10px] leading-relaxed text-[#57534E] break-words">
                                        {suppressCount > 0
                                          ? `Suppress: ${rule?.suppressTokens?.join(', ')}`
                                          : ''}
                                        {suppressCount > 0 && allowCount > 0 ? ' · ' : ''}
                                        {allowCount > 0
                                          ? `Allow: ${rule?.allowTokens?.join(', ')}`
                                          : ''}
                                        {(suppressCount > 0 || allowCount > 0) && hasDirective
                                          ? ' · '
                                          : ''}
                                        {hasDirective ? rule?.directive : ''}
                                      </p>
                                    ) : (
                                      <p className="text-[10px] leading-relaxed text-[#57534E]">
                                        {envelope.suppressPrematureVfx
                                          ? 'Default: zero fire, sparks, aura, or explosions.'
                                          : envelope.directive || 'Standard VFX envelope.'}
                                      </p>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>

                            <button
                              type="button"
                              disabled={isAnyBusy}
                              onClick={() => openEditEditor(asset, { openLensVfx: true })}
                              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit VFX Rules</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Footer Actions */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE9E1] pt-3">
                    <button
                      type="button"
                      onClick={() => void handleCopyToken(asset)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        isCopied
                          ? 'border-[#3B6E5C]/35 bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy Prompt Token</span>
                        </>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {confirmDeleteId === asset.id ? (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#C84B31]/30 bg-[#F9ECE8] p-1">
                          <button
                            type="button"
                            onClick={() => void handleConfirmDelete(asset.id)}
                            disabled={isAnyBusy}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#C84B31]/40 bg-[#FBF1EE] px-3.5 text-[11px] font-semibold text-[#A63A22] hover:bg-[#F9ECE8] disabled:opacity-50 whitespace-nowrap"
                          >
                            {localBusy === 'delete' ? '…' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={isAnyBusy}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-white px-3.5 text-[11px] font-semibold text-[#191817] whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditEditor(asset)}
                            disabled={isAnyBusy}
                            aria-label={`Edit ${asset.name}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] disabled:opacity-50 whitespace-nowrap"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(asset.id)}
                            disabled={isAnyBusy}
                            aria-label={`Delete ${asset.name}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#57534E] hover:border-[#C84B31]/40 hover:text-[#A63A22] disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
