/**
 * Pure isomorphic Bifrost 2.0 engine & provider registry.
 * ZERO server imports — safe to import from both 'use client' components and API routes.
 */
import {
  GEMINI_COST_PER_SECOND,
  isValidGeminiApiKeyFormat,
} from '@/lib/forge/gemini-omni-protocol';
import type {
  BifrostEngineCardDescriptor,
  BifrostHealthStatus,
  BifrostNormalizedError,
  ByokConnectionRecord,
  ByokProviderConfig,
  ByokProviderSlug,
  DeviceByokEntry,
  GeminiVideoResolution,
  ResolvedEngineConnectionState,
  SeedanceRegion,
  SeedanceResolution,
  SeedanceVariant,
  VideoPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';

export const BIFROST_BYOK_PROVIDERS: ReadonlyArray<ByokProviderSlug> = [
  'runware',
  'vertex_veo',
  'groq',
  'gemini_veo',
  'fal_ai',
  'seedance',
  'kling',
  'luma',
  'higgsfield',
  'runway',
  'hailuo',
  'replicate',
  'openrouter',
  'openai',
  'comfyui',
];

const BYOK_PROVIDER_SET = new Set<ByokProviderSlug>(BIFROST_BYOK_PROVIDERS);

export function isValidByokProviderSlug(raw: string): raw is ByokProviderSlug {
  return BYOK_PROVIDER_SET.has(raw as ByokProviderSlug);
}

export const RUNWARE_HUB_UNLOCKED_ENGINES: ReadonlyArray<VideoPlatformSlug> = [
  'seedance',
  'kling',
  'luma',
  'hailuo',
];

export const FAL_HUB_UNLOCKED_ENGINES: ReadonlyArray<VideoPlatformSlug> = [
  'seedance',
  'kling',
  'luma',
  'hailuo',
];

export const SEEDANCE_ENDPOINT_ID_RE = /^[A-Za-z0-9._-]{3,96}$/;

export function isValidSeedanceEndpointId(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('%')) {
    return false;
  }
  return SEEDANCE_ENDPOINT_ID_RE.test(trimmed);
}

export const BIFROST_PROVIDER_LABELS: Record<ByokProviderSlug, string> = {
  runware: 'Runware Wholesale Hub',
  vertex_veo: 'Vertex Veo 3.1 Lite',
  groq: 'Groq Free Brain',
  gemini_veo: 'Gemini Omni / Veo',
  fal_ai: 'fal.ai Hub',
  seedance: 'Seedance Direct',
  kling: 'Kling Direct',
  luma: 'Luma Direct',
  higgsfield: 'Higgsfield',
  runway: 'Runway',
  hailuo: 'Hailuo Direct',
  replicate: 'Replicate',
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
  comfyui: 'ComfyUI / Modal',
};

export interface BifrostProviderCatalogEntry {
  provider: ByokProviderSlug;
  displayName: string;
  roleSummary: string;
  keyPortalUrl: string;
  keyPlaceholder: string;
  unlocksEngines: VideoPlatformSlug[];
  isHub?: boolean;
  isLlmOnly?: boolean;
}

export const BIFROST_PROVIDER_CATALOG: ReadonlyArray<BifrostProviderCatalogEntry> = [
  {
    provider: 'runware',
    displayName: 'Runware 1-Key Wholesale Hub',
    roleSummary:
      '$0/mo non-expiring credits unlocking Seedance 2.6 Flash, Kling Audio-OFF, PixVerse V7 & lipsync fallback (~$0.035–$0.10/s).',
    keyPortalUrl: 'https://my.runware.ai/keys',
    keyPlaceholder: 'Runware API key',
    unlocksEngines: ['seedance', 'kling', 'luma', 'hailuo'],
    isHub: true,
  },
  {
    provider: 'vertex_veo',
    displayName: 'Google Vertex AI Veo 3.1 Lite (Silent HD)',
    roleSummary:
      'Service Account JSON powering $0.03–$0.05/s silent 720p/1080p takes directly against your GCP credits.',
    keyPortalUrl: 'https://console.cloud.google.com/iam-admin/serviceaccounts',
    keyPlaceholder: '{"type":"service_account","project_id":"...","client_email":"...","private_key":"..."}',
    unlocksEngines: ['veo'],
  },
  {
    provider: 'groq',
    displayName: 'Groq Free Odin Brain (Llama 3.3 70B)',
    roleSummary:
      'Zero-cost ultra-fast text Counsel & prompt refinement so Google credits stay focused on video pixels.',
    keyPortalUrl: 'https://console.groq.com/keys',
    keyPlaceholder: 'gsk_...',
    unlocksEngines: [],
    isLlmOnly: true,
  },
  {
    provider: 'fal_ai',
    displayName: 'fal.ai Queue Hub (Flash-Default Cost Guard)',
    roleSummary:
      'Flash-default cost guard active. Unlocks Seedance Flash, Kling Audio-OFF, Luma Ray & Motion Control via one key.',
    keyPortalUrl: 'https://fal.ai/dashboard/keys',
    keyPlaceholder: 'key_id:key_secret or fal_...',
    unlocksEngines: ['seedance', 'kling', 'luma', 'hailuo'],
    isHub: true,
  },
  {
    provider: 'seedance',
    displayName: 'ByteDance Seedance Direct (BytePlus ModelArk)',
    roleSummary:
      'Direct BytePlus / Volcano Ark Seedance 2.5 / 2.6 Pro & Lite endpoint with custom model Endpoint ID support.',
    keyPortalUrl: 'https://console.byteplus.com/ark',
    keyPlaceholder: 'BytePlus ModelArk API key',
    unlocksEngines: ['seedance'],
  },
  {
    provider: 'gemini_veo',
    displayName: 'Google Gemini Omni 1.2 Flash (Video & Odin)',
    roleSummary:
      'Gemini Omni 1.2 Flash (360p–1080p video + native audio) & Eye of Odin scene director.',
    keyPortalUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AQ.… or AIza… (Google AI Studio Paid Tier)',
    unlocksEngines: ['veo'],
  },
  {
    provider: 'higgsfield',
    displayName: 'Open Higgsfield Cloud',
    roleSummary: 'Cinema Studio lens, aperture, and dynamic physical rig renders.',
    keyPortalUrl: 'https://higgsfield.ai',
    keyPlaceholder: 'hf_...',
    unlocksEngines: ['higgsfield'],
  },
  {
    provider: 'runway',
    displayName: 'Runway API',
    roleSummary: 'Gen-4.5 expressive performance acting & director motion takes.',
    keyPortalUrl: 'https://dev.runwayml.com',
    keyPlaceholder: 'key_...',
    unlocksEngines: ['runway'],
  },
  {
    provider: 'kling',
    displayName: 'Kling AI Direct',
    roleSummary: 'Direct Kling AI API for multi-element @Element continuity and long takes.',
    keyPortalUrl: 'https://klingai.com/global/dev',
    keyPlaceholder: 'Kling API key',
    unlocksEngines: ['kling'],
  },
  {
    provider: 'luma',
    displayName: 'Luma Dream Machine Direct',
    roleSummary: 'Direct Luma Ray API for start/end keyframe match-cut morphs.',
    keyPortalUrl: 'https://lumalabs.ai/dream-machine/api/keys',
    keyPlaceholder: 'luma-...',
    unlocksEngines: ['luma'],
  },
  {
    provider: 'openrouter',
    displayName: 'OpenRouter (Eye of Odin LLM)',
    roleSummary: 'Optional LLM reasoning override for script breakdowns & continuity audits.',
    keyPortalUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-v1-...',
    unlocksEngines: [],
    isLlmOnly: true,
  },
];

export const BIFROST_ENGINE_CATALOG: ReadonlyArray<BifrostEngineCardDescriptor> = [
  {
    platform: 'seedance',
    displayName: 'ByteDance Seedance',
    shortName: 'Seedance',
    tagline: '2D/2.5D Anime, Kinetic Action & Multi-Beat Motion',
    craftStrengths: [
      'Fluid multi-beat choreography & dynamic fight/chase pacing',
      'Stylized 2D, 2.5D cel, painterly & cinema animation anchors',
      'Pro/Lite tiers with camera-fixed or dynamic motion + I2V',
    ],
    directProvider: 'seedance',
    hubProvider: 'fal_ai',
    supportsDirectApi: true,
    supportsLocalGpu: false,
    supportsNativeAudio: false,
    supportedAspectRatios: ['16:9', '9:16', '4:3', '1:1', '2.35:1'],
    resolutionBadges: ['480p', '720p', '1080p'],
    typicalDraftCostLabel: '~$0.15 / 5s Lite',
    affiliateToolSlug: 'seedance',
    keyPortalUrl: 'https://console.byteplus.com/ark',
    keyPlaceholder: 'BytePlus ModelArk key (or use fal.ai Hub)',
  },
  {
    platform: 'veo',
    displayName: 'Gemini Omni / Veo',
    shortName: 'Gemini Omni',
    tagline: 'Native Lip-Synced Dialogue, SFX & Match-Cut Frames',
    craftStrengths: [
      'Quoted lip-synced dialogue, ambience & foley in one pass',
      'First/last frame interpolation (3–10s) & 360p draft pricing',
      'Authenticated streaming preview directly inside Shot Monitor',
    ],
    directProvider: 'gemini_veo',
    hubProvider: null,
    supportsDirectApi: true,
    supportsLocalGpu: false,
    supportsNativeAudio: true,
    supportedAspectRatios: ['16:9', '9:16'],
    resolutionBadges: ['360p', '720p', '1080p'],
    typicalDraftCostLabel: '~$0.12 / 5s 360p',
    affiliateToolSlug: 'veo',
    keyPortalUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AQ.… or AIza… key',
  },
  {
    platform: 'kling',
    displayName: 'Kling AI',
    shortName: 'Kling',
    tagline: 'Multi-Element Cast Locks & Extended 10s+ Takes',
    craftStrengths: [
      '@Element1..N character consistency across complex scenes',
      'Smooth long-take action trajectories up to 10–15s',
      'Ready directly or via 1-key fal.ai Multi-Engine Hub',
    ],
    directProvider: 'kling',
    hubProvider: 'fal_ai',
    supportsDirectApi: true,
    supportsLocalGpu: false,
    supportsNativeAudio: false,
    supportedAspectRatios: ['16:9', '9:16', '1:1', '4:3', '2.35:1'],
    resolutionBadges: ['720p', '1080p'],
    typicalDraftCostLabel: '~$0.35 / 5s',
    affiliateToolSlug: 'kling',
    keyPortalUrl: 'https://klingai.com/global/dev',
    keyPlaceholder: 'Kling direct key (or use fal.ai Hub)',
  },
  {
    platform: 'higgsfield',
    displayName: 'Higgsfield Cinema Studio',
    shortName: 'Higgsfield',
    tagline: 'Physical Lens Stock, Aperture & Camera Rig Moves',
    craftStrengths: [
      'Explicit focal length, T-stop aperture & film stock tokens',
      'Tracking dolly, crane-up & whip-pan rig choreography',
      'Grounded lighting contrast for prestige live-action looks',
    ],
    directProvider: 'higgsfield',
    hubProvider: null,
    supportsDirectApi: true,
    supportsLocalGpu: false,
    supportsNativeAudio: false,
    supportedAspectRatios: ['2.35:1', '16:9', '9:16', '4:3'],
    resolutionBadges: ['720p', '1080p'],
    typicalDraftCostLabel: '~$0.45 / 5s',
    affiliateToolSlug: 'higgsfield',
    keyPortalUrl: 'https://higgsfield.ai',
    keyPlaceholder: 'hf_... key',
  },
  {
    platform: 'luma',
    displayName: 'Luma Ray',
    shortName: 'Luma Ray',
    tagline: 'Start/End Keyframe Match-Cut Interpolation',
    craftStrengths: [
      'Fluid start-to-end keyframe transitions between shots',
      'Physically plausible camera inertia on visual match-cuts',
      'Ready directly or via 1-key fal.ai Multi-Engine Hub',
    ],
    directProvider: 'luma',
    hubProvider: 'fal_ai',
    supportsDirectApi: true,
    supportsLocalGpu: false,
    supportsNativeAudio: false,
    supportedAspectRatios: ['16:9', '9:16', '4:3', '1:1', '2.35:1'],
    resolutionBadges: ['720p', '1080p'],
    typicalDraftCostLabel: '~$0.30 / 5s',
    affiliateToolSlug: 'luma',
    keyPortalUrl: 'https://lumalabs.ai/dream-machine/api/keys',
    keyPlaceholder: 'luma-... key (or use fal.ai Hub)',
  },
  {
    platform: 'runway',
    displayName: 'Runway Gen-4.5',
    shortName: 'Runway',
    tagline: 'Expressive Close-Up Acting & Video Restyle',
    craftStrengths: [
      'Subtle facial micro-expressions on dramatic close-ups',
      'Act-One performance transfer & photographic coherence',
      'Predictable Gen-4 Turbo draft turnarounds',
    ],
    directProvider: 'runway',
    hubProvider: null,
    supportsDirectApi: true,
    supportsLocalGpu: false,
    supportsNativeAudio: false,
    supportedAspectRatios: ['16:9', '9:16', '2.35:1', '4:3', '1:1'],
    resolutionBadges: ['720p', '1080p'],
    typicalDraftCostLabel: '~$0.40 / 5s',
    affiliateToolSlug: 'runway',
    keyPortalUrl: 'https://dev.runwayml.com',
    keyPlaceholder: 'key_... key',
  },
  {
    platform: 'hailuo',
    displayName: 'Hailuo & Wan',
    shortName: 'Hailuo / Wan',
    tagline: 'Expressive Motion & Stylized Value Drafts',
    craftStrengths: [
      'Strong motion realism & fast concept pre-vis iterations',
      'Low per-second draft cost via fal.ai Multi-Engine Hub',
      'Great for action blocking before hero renders',
    ],
    directProvider: 'hailuo',
    hubProvider: 'fal_ai',
    supportsDirectApi: true,
    supportsLocalGpu: false,
    supportsNativeAudio: false,
    supportedAspectRatios: ['16:9', '9:16', '1:1'],
    resolutionBadges: ['480p', '720p'],
    typicalDraftCostLabel: '~$0.22 / 5s',
    affiliateToolSlug: 'hailuo',
    keyPortalUrl: 'https://fal.ai/dashboard/keys',
    keyPlaceholder: 'Powered via fal.ai Hub key',
  },
  {
    platform: 'comfyui',
    displayName: 'Local ComfyUI GPU',
    shortName: 'ComfyUI GPU',
    tagline: 'Zero-Cost LoRAs, ControlNet & Deterministic Seeds',
    craftStrengths: [
      'Direct WebSocket bridge to 127.0.0.1:8188 or HTTPS tunnel',
      'Custom safetensors checkpoints, LoRA weights & PNG graphs',
      'Zero marginal cloud cost + SHA-256 node-graph provenance',
    ],
    directProvider: null,
    hubProvider: null,
    supportsDirectApi: false,
    supportsLocalGpu: true,
    supportsNativeAudio: false,
    supportedAspectRatios: ['16:9', '2.35:1', '4:3', '9:16', '1:1'],
    resolutionBadges: ['Custom'],
    typicalDraftCostLabel: '$0.00 Local',
    affiliateToolSlug: 'comfyui',
    keyPortalUrl: 'https://www.comfy.org/',
    keyPlaceholder: 'http://127.0.0.1:8188',
  },
];

export function sanitizeByokProviderConfig(raw: unknown): ByokProviderConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const cleaned: ByokProviderConfig = {};

  if (typeof obj.variant === 'string') {
    const v = obj.variant.trim().slice(0, 48);
    if (v === 'seedance_pro' || v === 'seedance_lite' || /^[a-z0-9._-]{2,48}$/i.test(v)) {
      cleaned.variant = v;
    }
  }

  if (typeof obj.endpointId === 'string') {
    const ep = obj.endpointId.trim();
    if (ep && isValidSeedanceEndpointId(ep)) {
      cleaned.endpointId = ep;
    }
  }

  if (obj.region === 'ap-southeast' || obj.region === 'cn-beijing') {
    cleaned.region = obj.region;
  }

  if (typeof obj.defaultResolution === 'string') {
    const res = obj.defaultResolution.trim().toLowerCase();
    if (res === '360p' || res === '480p' || res === '720p' || res === '1080p') {
      cleaned.defaultResolution = res;
    }
  }

  if (typeof obj.defaultEngine === 'string') {
    const eng = obj.defaultEngine.trim().toLowerCase();
    if (/^[a-z0-9_-]{2,32}$/.test(eng)) {
      cleaned.defaultEngine = eng;
    }
  }

  if (typeof obj.gcpProjectId === 'string') {
    const proj = obj.gcpProjectId.trim().slice(0, 80);
    if (/^[a-z0-9-]+$/i.test(proj)) {
      cleaned.gcpProjectId = proj;
    }
  }

  if (typeof obj.gcpLocation === 'string') {
    const loc = obj.gcpLocation.trim().toLowerCase().slice(0, 40);
    if (/^[a-z0-9-]+$/.test(loc)) {
      cleaned.gcpLocation = loc;
    }
  }

  if (typeof obj.runwareDefaultModel === 'string') {
    const model = obj.runwareDefaultModel.trim().slice(0, 96);
    if (/^[a-z0-9._:@/-]+$/i.test(model)) {
      cleaned.runwareDefaultModel = model;
    }
  }

  if (obj.falTier === 'flash_default' || obj.falTier === 'standard_50ref') {
    cleaned.falTier = obj.falTier;
  }

  if (obj.tier === 'flash_default' || obj.tier === 'standard_50ref') {
    cleaned.tier = obj.tier;
  }

  if (typeof obj.modalEndpointUrl === 'string') {
    const urlStr = obj.modalEndpointUrl.trim().slice(0, 240);
    if (urlStr.startsWith('https://')) {
      cleaned.modalEndpointUrl = urlStr;
    }
  }

  return cleaned;
}

export function getUnlockedEnginesForProvider(
  provider: ByokProviderSlug
): VideoPlatformSlug[] {
  const entry = BIFROST_PROVIDER_CATALOG.find((item) => item.provider === provider);
  if (entry) return [...entry.unlocksEngines];
  if (provider === 'hailuo') return ['hailuo'];
  return [];
}

export function resolveEffectiveEngineConnections(input: {
  connections?: ReadonlyArray<ByokConnectionRecord>;
  deviceEntries?: ReadonlyArray<DeviceByokEntry>;
  comfyOnline?: boolean;
}): Record<VideoPlatformSlug, ResolvedEngineConnectionState> {
  const connections = input.connections ?? [];
  const deviceEntries = input.deviceEntries ?? [];
  const comfyOnline = Boolean(input.comfyOnline);

  const cloudByProvider = new Map<ByokProviderSlug, ByokConnectionRecord>();
  for (const conn of connections) {
    if (conn.is_active) {
      cloudByProvider.set(conn.provider, conn);
    }
  }

  const deviceByProvider = new Map<ByokProviderSlug, DeviceByokEntry>();
  for (const entry of deviceEntries) {
    if (entry.apiKey.trim().length > 0) {
      deviceByProvider.set(entry.provider, entry);
    }
  }

  const resolveProviderInfo = (provider: ByokProviderSlug) => {
    const device = deviceByProvider.get(provider) ?? null;
    const cloud = cloudByProvider.get(provider) ?? null;
    if (!device && !cloud) return null;

    const mergedConfig: ByokProviderConfig = {
      ...(cloud?.provider_config ?? {}),
      ...(device?.providerConfig ?? {}),
    };

    const healthStatus: BifrostHealthStatus | null =
      device?.lastHealthStatus ?? cloud?.last_health_status ?? null;
    const latencyMs: number | null =
      typeof device?.lastLatencyMs === 'number'
        ? device.lastLatencyMs
        : typeof cloud?.last_latency_ms === 'number'
          ? cloud.last_latency_ms
          : null;
    const lastVerifiedAt =
      device?.lastVerifiedAt ?? cloud?.last_verified_at ?? null;

    return {
      keyHint: device?.keyHint ?? cloud?.key_hint ?? null,
      storageMode: cloud?.storage_mode ?? ('device_only' as const),
      healthStatus,
      latencyMs,
      lastVerifiedAt,
      providerConfig: mergedConfig,
    };
  };

  const runwareInfo = resolveProviderInfo('runware');
  const vertexVeoInfo = resolveProviderInfo('vertex_veo');
  const falInfo = resolveProviderInfo('fal_ai');

  const result = {} as Record<VideoPlatformSlug, ResolvedEngineConnectionState>;

  const makeBaseline = (platform: VideoPlatformSlug): ResolvedEngineConnectionState => ({
    platform,
    mode: 'launchpad_only',
    activeProvider: null,
    viaHub: false,
    keyHint: null,
    storageMode: null,
    healthStatus: null,
    latencyMs: null,
    lastVerifiedAt: null,
    providerConfig: {},
    isReady: false,
  });

  const allPlatforms: VideoPlatformSlug[] = [
    'seedance',
    'veo',
    'kling',
    'higgsfield',
    'luma',
    'runway',
    'hailuo',
    'comfyui',
    'elevenlabs',
  ];

  for (const platform of allPlatforms) {
    result[platform] = makeBaseline(platform);
  }

  for (const engine of BIFROST_ENGINE_CATALOG) {
    if (engine.supportsLocalGpu) {
      result[engine.platform] = comfyOnline
        ? {
            ...makeBaseline(engine.platform),
            mode: 'local_gpu_online',
            storageMode: 'local_gpu',
            healthStatus: 'verified',
            isReady: true,
          }
        : makeBaseline(engine.platform);
      continue;
    }

    if (engine.platform === 'veo' && vertexVeoInfo) {
      result[engine.platform] = {
        platform: engine.platform,
        mode: 'connected_direct',
        activeProvider: 'vertex_veo',
        viaHub: false,
        keyHint: vertexVeoInfo.keyHint,
        storageMode: vertexVeoInfo.storageMode,
        healthStatus: vertexVeoInfo.healthStatus,
        latencyMs: vertexVeoInfo.latencyMs,
        lastVerifiedAt: vertexVeoInfo.lastVerifiedAt,
        providerConfig: vertexVeoInfo.providerConfig,
        isReady: true,
      };
      continue;
    }

    const directInfo = engine.directProvider
      ? resolveProviderInfo(engine.directProvider)
      : null;

    if (directInfo && engine.directProvider) {
      result[engine.platform] = {
        platform: engine.platform,
        mode: 'connected_direct',
        activeProvider: engine.directProvider,
        viaHub: false,
        keyHint: directInfo.keyHint,
        storageMode: directInfo.storageMode,
        healthStatus: directInfo.healthStatus,
        latencyMs: directInfo.latencyMs,
        lastVerifiedAt: directInfo.lastVerifiedAt,
        providerConfig: directInfo.providerConfig,
        isReady: true,
      };
      continue;
    }

    if (engine.hubProvider === 'fal_ai' && runwareInfo) {
      result[engine.platform] = {
        platform: engine.platform,
        mode: 'connected_via_hub',
        activeProvider: 'runware',
        viaHub: true,
        keyHint: runwareInfo.keyHint,
        storageMode: runwareInfo.storageMode,
        healthStatus: runwareInfo.healthStatus,
        latencyMs: runwareInfo.latencyMs,
        lastVerifiedAt: runwareInfo.lastVerifiedAt,
        providerConfig: runwareInfo.providerConfig,
        isReady: true,
      };
      continue;
    }

    if (engine.hubProvider === 'fal_ai' && falInfo) {
      result[engine.platform] = {
        platform: engine.platform,
        mode: 'connected_via_hub',
        activeProvider: 'fal_ai',
        viaHub: true,
        keyHint: falInfo.keyHint,
        storageMode: falInfo.storageMode,
        healthStatus: falInfo.healthStatus,
        latencyMs: falInfo.latencyMs,
        lastVerifiedAt: falInfo.lastVerifiedAt,
        providerConfig: falInfo.providerConfig,
        isReady: true,
      };
    }
  }

  return result;
}

export function resolvePreferredByokProviderForPlatform(
  platform: VideoPlatformSlug,
  activeProviders: ReadonlySet<ByokProviderSlug>
): ByokProviderSlug | null {
  const engine = BIFROST_ENGINE_CATALOG.find((item) => item.platform === platform);
  if (!engine) return null;
  if (platform === 'veo' && activeProviders.has('vertex_veo')) {
    return 'vertex_veo';
  }
  if (engine.directProvider && activeProviders.has(engine.directProvider)) {
    return engine.directProvider;
  }
  if (
    RUNWARE_HUB_UNLOCKED_ENGINES.includes(platform) &&
    activeProviders.has('runware')
  ) {
    return 'runware';
  }
  if (engine.hubProvider && activeProviders.has(engine.hubProvider)) {
    return engine.hubProvider;
  }
  return engine.directProvider ?? engine.hubProvider ?? null;
}

export function validateBifrostKeyFormat(
  provider: ByokProviderSlug,
  rawKey: string
): { valid: boolean; error?: string } {
  const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';

  if (provider === 'vertex_veo') {
    if (!trimmed.startsWith('{') || trimmed.length > 16_384) {
      return {
        valid: false,
        error:
          'Paste a GCP Service Account JSON object containing project_id, client_email, and private_key.',
      };
    }
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
      const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
      const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key.trim() : '';
      if (!projectId || !clientEmail.includes('@') || !privateKey.includes('PRIVATE KEY')) {
        return {
          valid: false,
          error:
            'Service Account JSON must include project_id, client_email, and a PEM private_key.',
        };
      }
      return { valid: true };
    } catch (err) {
      void err;
      return {
        valid: false,
        error: 'Service Account JSON could not be parsed. Paste the full downloaded .json file.',
      };
    }
  }

  if (provider === 'gemini_veo') {
    if (!isValidGeminiApiKeyFormat(trimmed)) {
      return {
        valid: false,
        error:
          'Enter a valid Google AI Studio API key starting with AQ. or AIza (20–256 printable characters, no spaces).',
      };
    }
    return { valid: true };
  }

  if (provider === 'groq') {
    if (/\s/.test(trimmed) || trimmed.length < 16 || trimmed.length > 256) {
      return {
        valid: false,
        error: 'Enter a valid Groq API key (typically starting with gsk_, no spaces).',
      };
    }
    return { valid: true };
  }

  if (provider === 'comfyui') {
    if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://127.0.0.1')) {
      return {
        valid: false,
        error: 'Enter an https:// Modal or GPU tunnel URL (or http://127.0.0.1:8188).',
      };
    }
    return { valid: true };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      error: 'API keys cannot contain spaces or whitespace.',
    };
  }

  if (trimmed.length < 6) {
    return {
      valid: false,
      error: 'Enter a valid API key (minimum 6 characters, no spaces).',
    };
  }

  if (trimmed.length > 512) {
    return {
      valid: false,
      error: 'API key exceeds maximum allowed length (512 characters).',
    };
  }

  return { valid: true };
}

export function estimateBifrostTakeCostUsd(params: {
  platform: VideoPlatformSlug;
  durationSeconds: number;
  resolution?: GeminiVideoResolution | SeedanceResolution;
  seedanceVariant?: SeedanceVariant;
}): number {
  const safeDuration = Number.isFinite(params.durationSeconds)
    ? Math.max(1, params.durationSeconds)
    : 5;

  if (params.platform === 'veo') {
    const res: GeminiVideoResolution =
      params.resolution === '360p' ||
      params.resolution === '720p' ||
      params.resolution === '1080p'
        ? params.resolution
        : '720p';
    const rate = GEMINI_COST_PER_SECOND[res] ?? GEMINI_COST_PER_SECOND['720p'];
    return Number((rate * safeDuration).toFixed(3));
  }

  if (params.platform === 'seedance') {
    const isPro = params.seedanceVariant === 'seedance_pro';
    const resFactor =
      params.resolution === '480p'
        ? 0.65
        : params.resolution === '1080p'
          ? 1.65
          : 1.0;
    const baseRate = isPro ? 0.09 : 0.036;
    return Number((baseRate * resFactor * safeDuration).toFixed(3));
  }

  const rateByPlatform: Record<VideoPlatformSlug, number> = {
    seedance: 0.05,
    kling: 0.07,
    higgsfield: 0.09,
    veo: 0.12,
    runway: 0.08,
    luma: 0.06,
    hailuo: 0.045,
    comfyui: 0.0,
    elevenlabs: 0.02,
  };

  return Number((rateByPlatform[params.platform] * safeDuration).toFixed(3));
}

function scrubClientSafeSecrets(
  text: string,
  extraSecrets?: ReadonlyArray<string | null | undefined>
): string {
  let out = text;
  if (extraSecrets) {
    const unique = Array.from(
      new Set(
        extraSecrets
          .filter((s): s is string => typeof s === 'string' && s.trim().length >= 4)
          .map((s) => s.trim())
      )
    ).sort((a, b) => b.length - a.length);
    for (const secret of unique) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out
    .replace(/AQ\.[0-9A-Za-z\-_.]{8,}/g, '[REDACTED_KEY]')
    .replace(/AIza[0-9A-Za-z\-_]{8,}/g, '[REDACTED_KEY]')
    .replace(/sk-(?:proj-|live-|test-|or-v1-)?[0-9A-Za-z\-_]{8,}/g, '[REDACTED_KEY]')
    .replace(/\b(?:fal|hf|rw|key)_[0-9A-Za-z\-_]{6,}/gi, '[REDACTED_KEY]')
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9A-Za-z\-_]{6,}/gi,
      '[REDACTED_KEY]'
    )
    .replace(/(\bBearer\s+)[A-Za-z0-9\-._~+/=:]+/gi, '$1[REDACTED]')
    .replace(/(\bBasic\s+)[A-Za-z0-9\-._~+/=:]+/gi, '$1[REDACTED]')
    .replace(/(\bKey\s+)[A-Za-z0-9\-._~+/=:]+/gi, '$1[REDACTED]')
    .replace(/([?&](?:key|api_key|token|secret)=)[^&\s]+/gi, '$1[REDACTED]');
}

export function normalizeBifrostUpstreamError(input: {
  status?: number | null;
  rawMessage?: string | null;
  providerLabel?: string;
  extraSecrets?: ReadonlyArray<string | null | undefined>;
}): BifrostNormalizedError {
  const provider = input.providerLabel?.trim() || 'Provider';
  const cleaned = scrubClientSafeSecrets(
    (input.rawMessage ?? '').trim(),
    input.extraSecrets
  );
  const lower = cleaned.toLowerCase();
  const status = typeof input.status === 'number' ? input.status : 0;

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('invalid api key') ||
    lower.includes('unauthorized') ||
    lower.includes('authentication') ||
    lower.includes('api_key_invalid')
  ) {
    return {
      code: 'invalid_key',
      headline: `${provider} rejected your API key`,
      recoveryHint: `Open Bifrost to double-check or rotate your ${provider} key, then tap Verify Key.`,
      retryable: false,
    };
  }

  if (
    status === 402 ||
    lower.includes('insufficient') ||
    lower.includes('quota') ||
    lower.includes('billing') ||
    lower.includes('balance') ||
    lower.includes('credit')
  ) {
    return {
      code: 'quota_exhausted',
      headline: `${provider} credits or quota exhausted`,
      recoveryHint: `Top up billing on your ${provider} dashboard, switch to another connected engine, or use Open Web Studio.`,
      retryable: false,
    };
  }

  if (
    status === 429 ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('throttl')
  ) {
    return {
      code: 'rate_limited',
      headline: `${provider} is temporarily rate-limiting requests`,
      recoveryHint: 'Hold on — Bifrost will automatically retry with jittered backoff, or try again in a few seconds.',
      retryable: true,
    };
  }

  if (
    lower.includes('safety') ||
    lower.includes('moderation') ||
    lower.includes('content policy') ||
    lower.includes('sensitive') ||
    lower.includes('blocked')
  ) {
    return {
      code: 'safety_blocked',
      headline: `${provider} blocked this prompt under safety filters`,
      recoveryHint: 'Soften violent, trademarked, or photoreal likeness terms in your shot prompt and re-submit.',
      retryable: false,
    };
  }

  if (
    status === 404 ||
    lower.includes('endpoint') && lower.includes('not found') ||
    lower.includes('model not found')
  ) {
    return {
      code: 'endpoint_not_found',
      headline: `${provider} model or endpoint not found`,
      recoveryHint: 'Verify the configured Endpoint ID and region in Bifrost, or route via the fal.ai Multi-Engine Hub.',
      retryable: false,
    };
  }

  if (
    lower.includes('timeout') ||
    lower.includes('aborted') ||
    status === 504 ||
    status === 408
  ) {
    return {
      code: 'timeout',
      headline: `${provider} took too long to respond`,
      recoveryHint: 'The job may still be running upstream. Tap Re-check Status before dispatching a new take.',
      retryable: true,
    };
  }

  return {
    code: 'upstream_unavailable',
    headline: `${provider} is temporarily unavailable`,
    recoveryHint: cleaned
      ? `${cleaned.slice(0, 180)} — Retry status check or use Open Web Studio.`
      : `Retry in a few moments or switch to another ready Bifrost engine.`,
    retryable: true,
  };
}

export type { SeedanceRegion, SeedanceResolution, SeedanceVariant };
