'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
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
  Copy,
  FileImage,
  Lock,
  MapPin,
  Music2,
  Pencil,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { TierUnlockCard } from '@/components/shared/TierUnlockCard';
import { SafeImage } from '@/components/ui/SafeImage';
import { parseComfyPngFile } from '@/lib/comfy-png-parser';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import type {
  ForgeAssetType,
  ForgeCameraLutRules,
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
    badgeClass: 'border-[#DCD9D0] bg-[#F6F4EF] text-[#6E6A63]',
  },
  lens_lut: {
    label: 'Virtual Lens & LUTs',
    singular: 'Virtual Lens & LUT',
    badgeClass: 'border-[#C84B31]/25 bg-[#F9ECE8] text-[#C84B31]',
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
  reference_image_url: string;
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
    reference_image_url: '',
    state_variants: [],
    camera_lut_rules:
      assetType === 'lens_lut' ? { aspectGuidance: defaultAspectGuidance } : {},
    sort_order: nextSortOrder,
  };
}

function toAssetFormState(asset: ForgeWorldAsset): AssetFormState {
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
    reference_image_url: asset.reference_image_url ?? '',
    state_variants: asset.state_variants.map((variant) => ({ ...variant })),
    camera_lut_rules: { ...asset.camera_lut_rules },
    sort_order: asset.sort_order,
  };
}

export function WorldVaultPanel({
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
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pngInputRef = useRef<HTMLInputElement | null>(null);
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const unlockCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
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

  const filteredAssets = useMemo(() => {
    if (activeTab === 'all') return sortedAssets;
    return sortedAssets.filter((asset) => asset.asset_type === activeTab);
  }, [activeTab, sortedAssets]);

  const apprenticeCapReached =
    !canUseAdvancedForge && countsByTab.character >= 1;

  const isAnyBusy = Boolean(busyAction) || localBusy !== null;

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

  const openEditEditor = (asset: ForgeWorldAsset) => {
    setFeedback(null);
    setConfirmDeleteId(null);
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
          reference_image_url: trimmedRefUrl || null,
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
        const createInput: ForgeWorldAssetDraftInput = {
          asset_type: !canUseAdvancedForge ? 'character' : formState.asset_type,
          name: trimmedName,
          role_tag: formState.role_tag.trim(),
          visual_prompt: formState.visual_prompt.trim(),
          negative_prompt: formState.negative_prompt.trim(),
          seed_lock: formState.seed_lock.trim() || null,
          model_checkpoint: formState.model_checkpoint.trim() || null,
          lora_hash: formState.lora_hash.trim() || null,
          voice_profile: formState.voice_profile.trim() || null,
          reference_image_url: trimmedRefUrl || null,
          state_variants:
            formState.asset_type === 'character' && canUseAdvancedForge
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
    <div className="space-y-6">
      {/* Header Toolbar & Filter Tabs */}
      <section
        aria-label="World Vault Header"
        className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-4"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <h2 className="font-serif text-lg sm:text-xl font-medium tracking-[-0.015em] text-[#191817]">
              World · World Vault &amp; Character Foundry
            </h2>
            <p className="text-xs text-[#6E6A63]">
              Lock character seeds, seasonal wardrobe evolution, set plates, virtual optics LUTs, and sonic motifs across every episode.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canExportBountyKit && (
              <button
                type="button"
                onClick={handleExportKit}
                disabled={isAnyBusy || exportableAssets.length === 0}
                className="inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-full border border-[#3B6E5C]/35 bg-[#E6EFEA] px-4 py-2 text-center text-xs font-semibold text-[#3B6E5C] hover:bg-[#3B6E5C]/15 disabled:opacity-50 transition-colors tabular-nums"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Export Canon Kit to Apprentice Bounty ({exportableAssets.length})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openCreateEditor()}
              disabled={isAnyBusy || (!canUseAdvancedForge && apprenticeCapReached)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {!canUseAdvancedForge && apprenticeCapReached
                  ? '1/1 Core Character Saved'
                  : 'New World Asset'}
              </span>
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter World Vault assets"
          className="flex flex-wrap items-center gap-2 border-t border-[#ECE9E1] pt-3"
        >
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
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors tabular-nums ${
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
                      : 'bg-[#ECE9E1] text-[#6E6A63]'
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
            <span className="text-[11px] font-medium text-[#6E6A63]">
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
                        <Lock className="h-3 w-3 text-[#6E6A63]" aria-hidden="true" />
                        <span>Lv. 2</span>
                      </>
                    )}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#6E6A63]">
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
              ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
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
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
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
                <p className="text-[11px] text-[#6E6A63]">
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
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#6E6A63] hover:bg-[#F6F4EF]"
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
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  Asset Category
                </span>
                <select
                  value={formState.asset_type}
                  disabled={!canUseAdvancedForge || Boolean(formState.editingId && !canUseAdvancedForge)}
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
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none disabled:opacity-60"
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
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  Asset Name
                </span>
                <input
                  type="text"
                  required
                  value={formState.name}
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
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-sm font-medium text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  Role Tag
                </span>
                <input
                  type="text"
                  value={formState.role_tag}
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
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>
            </div>

            {/* Inside-Editor Lens Templates */}
            {formState.asset_type === 'lens_lut' && (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#C84B31]">
                    Apply Virtual Lens &amp; LUT Template
                  </span>
                  <span className="text-[11px] text-[#6E6A63]">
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
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  {formState.asset_type === 'sound_motif'
                    ? 'Cue & Atmospheric Prompt'
                    : 'Canonical Visual Prompt'}
                </span>
                <textarea
                  rows={3}
                  value={formState.visual_prompt}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      visual_prompt: e.target.value,
                    }))
                  }
                  placeholder="Core silhouette, wardrobe materials, facial markers, lighting architecture..."
                  className="w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-xs leading-relaxed text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="space-y-1.5">
                <label className="block space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                    Negative Prompt / Guardrails
                  </span>
                  <textarea
                    rows={3}
                    value={formState.negative_prompt}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        negative_prompt: e.target.value,
                      }))
                    }
                    placeholder="plastic skin, distorted hands, extra limbs, modern signage..."
                    className="w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-xs leading-relaxed text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>
                {formState.asset_type === 'character' && (
                  <p className="text-[11px] leading-relaxed text-[#6E6A63]">
                    Keep only universal quality or style guardrails here (e.g. 3D CGI, blurry, extra limbs). Eye of Odin automatically prevents cross-character negative collisions in two-shots.
                  </p>
                )}
              </div>
            </div>

            {/* Voice / Sonic Profile + Collapsible Advanced AI Parameters */}
            <div className="space-y-3">
              <label className="block space-y-1.5 sm:max-w-md">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  {formState.asset_type === 'sound_motif'
                    ? 'Instrumentation / Foley Profile'
                    : 'Voice / Sonic Profile'}
                </span>
                <input
                  type="text"
                  value={formState.voice_profile}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      voice_profile: e.target.value,
                    }))
                  }
                  placeholder="e.g. Low cello ostinato · ElevenLabs Baritone"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6A63]">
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
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                          Seed / --sref Lock
                        </span>
                        <input
                          type="text"
                          value={formState.seed_lock}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, seed_lock: e.target.value }))
                          }
                          placeholder="e.g. 384920194 · --sref 91204"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] tabular-nums placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <label className="space-y-1.5 min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                          Model Checkpoint
                        </span>
                        <input
                          type="text"
                          value={formState.model_checkpoint}
                          onChange={(e) =>
                            setFormState((prev) => ({
                              ...prev,
                              model_checkpoint: e.target.value,
                            }))
                          }
                          placeholder="e.g. Flux.1 Dev / Kling 1.6"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <label className="space-y-1.5 min-w-0">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                          LoRA / Ref Hash
                        </span>
                        <input
                          type="text"
                          value={formState.lora_hash}
                          onChange={(e) =>
                            setFormState((prev) => ({ ...prev, lora_hash: e.target.value }))
                          }
                          placeholder="e.g. kai_v3_0.85"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] tabular-nums placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[#DCD9D0] bg-white px-3 py-2.5">
                      <span className="text-[11px] text-[#6E6A63]">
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
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  Reference Still URL (External Image URL)
                </span>
                <input
                  type="url"
                  value={formState.reference_image_url}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      reference_image_url: e.target.value,
                    }))
                  }
                  placeholder="https://images.example.com/turnaround-plate.png"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#ECEAE4] p-1">
                <SafeImage
                  src={formState.reference_image_url}
                  alt={formState.name || 'Reference preview'}
                  className="h-full w-full rounded-lg object-cover"
                  fallback={renderAssetTypeIcon(
                    formState.asset_type,
                    'h-5 w-5 text-[#6E6A63]'
                  )}
                />
              </div>
            </div>

            {/* Lens & LUT Specific Fields */}
            {formState.asset_type === 'lens_lut' && (
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3">
                <h4 className="font-serif text-base font-medium text-[#191817]">
                  Camera Optics &amp; LUT Architecture
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Lens Stock
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.lensStock ?? ''}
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
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Film Grain &amp; Gate
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.filmGrain ?? ''}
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
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Lighting Palette
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.lightingPalette ?? ''}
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
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Color LUT
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.colorLut ?? ''}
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
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1 sm:col-span-2">
                    <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Aspect &amp; Framing Guidance
                    </span>
                    <input
                      type="text"
                      value={formState.camera_lut_rules.aspectGuidance ?? ''}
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
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* Character Foundry State / Wardrobe Variants Repeater */}
            {formState.asset_type === 'character' && (
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h4 className="font-serif text-base font-medium text-[#191817]">
                      Character State &amp; Wardrobe Variants
                    </h4>
                    <p className="text-[11px] text-[#6E6A63]">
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
                      <Lock className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Add State Variant</span>
                  </button>
                </div>

                {!canUseAdvancedForge && (
                  <p className="rounded-xl border border-[#DCD9D0] bg-white px-3 py-2 text-[11px] text-[#6E6A63]">
                    Multi-episode State &amp; Wardrobe Variants unlock at Lv. 2 Artisan Maker Badge.
                  </p>
                )}

                {formState.state_variants.length === 0 ? (
                  <p className="text-xs text-[#6E6A63]">
                    No seasonal wardrobe or state variants yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {formState.state_variants.map((variant, idx) => (
                      <div
                        key={variant.id}
                        className="rounded-xl border border-[#E2DFD7] bg-white p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] tabular-nums">
                            Variant #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveStateVariant(variant.id)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#E2DFD7] px-3 text-[11px] font-semibold text-[#6E6A63] hover:border-[#C84B31]/40 hover:text-[#C84B31]"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          <input
                            type="text"
                            value={variant.label}
                            onChange={(e) =>
                              handleUpdateStateVariant(variant.id, 'label', e.target.value)
                            }
                            placeholder="Variant label (e.g. Rain Trenchcoat)"
                            className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                          />
                          <input
                            type="text"
                            value={variant.episodeRange}
                            onChange={(e) =>
                              handleUpdateStateVariant(
                                variant.id,
                                'episodeRange',
                                e.target.value
                              )
                            }
                            placeholder="Episode range (e.g. Ep 01-03)"
                            className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                          />
                          <input
                            type="url"
                            value={variant.referenceImageUrl ?? ''}
                            onChange={(e) =>
                              handleUpdateStateVariant(
                                variant.id,
                                'referenceImageUrl',
                                e.target.value
                              )
                            }
                            placeholder="Optional reference HTTPS URL"
                            className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                          />
                        </div>

                        <input
                          type="text"
                          value={variant.promptDelta}
                          onChange={(e) =>
                            handleUpdateStateVariant(
                              variant.id,
                              'promptDelta',
                              e.target.value
                            )
                          }
                          placeholder="Prompt delta (e.g. damp navy trenchcoat, soot smudge on left temple, silver compass clasp)"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
              {activeTab === 'all'
                ? 'Your World Vault Is Ready'
                : `No ${ASSET_TYPE_META[activeTab].label} Yet`}
            </h3>
            <p className="text-xs leading-relaxed text-[#6E6A63]">
              Lock your protagonist seed, signature locations, props, or optical LUTs once so every scene stays visually cohesive.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openCreateEditor(activeTab === 'all' ? 'character' : activeTab)}
            disabled={isAnyBusy || (!canUseAdvancedForge && apprenticeCapReached)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Add {activeTab === 'all' ? 'Character' : ASSET_TYPE_META[activeTab].singular}
            </span>
          </button>
        </section>
      ) : (
        <section aria-label="World Vault Asset Cards">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredAssets.map((asset) => {
              const typeMeta = ASSET_TYPE_META[asset.asset_type];
              const isEditingThis = editorOpen && formState.editingId === asset.id;
              const isCopied = copiedAssetId === asset.id;
              const isSelectedForExport = selectedExportIds.includes(asset.id);

              return (
                <article
                  key={asset.id}
                  className={`flex flex-col justify-between rounded-2xl border bg-white p-4 shadow-[0_4px_16px_rgba(25,24,23,0.04)] transition-all ${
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
                            'h-5 w-5 text-[#6E6A63]'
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
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] font-semibold text-[#6E6A63]">
                              <input
                                type="checkbox"
                                checked={isSelectedForExport}
                                onChange={() => handleToggleExportSelection(asset.id)}
                                className="h-3.5 w-3.5 accent-[#3B6E5C]"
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
                          <p className="text-[11px] font-medium text-[#6E6A63] truncate">
                            {asset.role_tag}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Seed / Model / LoRA Badges */}
                    {(asset.seed_lock ||
                      asset.model_checkpoint ||
                      asset.lora_hash ||
                      asset.voice_profile) && (
                      <div className="flex flex-wrap items-center gap-1.5">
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
                          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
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

                    {/* Visual Prompt Snippet */}
                    {asset.visual_prompt.trim() && (
                      <p className="rounded-xl border border-[#ECE9E1] bg-[#F6F4EF] p-3 text-xs leading-relaxed text-[#191817] line-clamp-3">
                        {asset.visual_prompt}
                      </p>
                    )}

                    {/* Character State / Wardrobe Variants Summary */}
                    {asset.asset_type === 'character' && asset.state_variants.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E6A63] tabular-nums">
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
                                <span className="text-[#6E6A63]">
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
                            <span className="rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                              {asset.camera_lut_rules.filmGrain}
                            </span>
                          )}
                          {asset.camera_lut_rules.colorLut && (
                            <span className="rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#C84B31]">
                              {asset.camera_lut_rules.colorLut}
                            </span>
                          )}
                        </div>
                      )}
                  </div>

                  {/* Card Footer Actions */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE9E1] pt-3">
                    <button
                      type="button"
                      onClick={() => void handleCopyToken(asset)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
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

                    <div className="flex items-center gap-1.5">
                      {confirmDeleteId === asset.id ? (
                        <div className="flex items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] p-1">
                          <button
                            type="button"
                            onClick={() => void handleConfirmDelete(asset.id)}
                            disabled={isAnyBusy}
                            className="inline-flex min-h-[36px] items-center rounded-full border border-[#C84B31]/40 bg-[#FBF1EE] px-3 text-[11px] font-semibold text-[#C84B31] hover:bg-[#F9ECE8] disabled:opacity-50"
                          >
                            {localBusy === 'delete' ? '…' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={isAnyBusy}
                            className="inline-flex min-h-[36px] items-center rounded-full bg-white px-2.5 text-[11px] font-semibold text-[#191817]"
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
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] disabled:opacity-50"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(asset.id)}
                            disabled={isAnyBusy}
                            aria-label={`Delete ${asset.name}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#6E6A63] hover:border-[#C84B31]/40 hover:text-[#C84B31] disabled:opacity-50"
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
