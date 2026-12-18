import { canonicalizeForHash, sha256Hex } from '@/lib/provenance/fingerprint';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ComfyEndpointValidationResult,
  ComfyNodeBindings,
  ComfyWorkflowTemplate,
} from '@/lib/types/phase7-comfy-xray.types';

interface ComfyApiNode {
  class_type?: unknown;
  inputs?: Record<string, unknown>;
  _meta?: { title?: unknown };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPrivateOrMetadataHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === '0.0.0.0' ||
    host === '127.0.0.1' ||
    host === 'localhost' ||
    host === '::1' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  // Reject integer-encoded IP literals (e.g. 2130706433 or 0x7f000001)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  // Reject IPv4 private / link-local / public literals on remote https URLs
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return true;
  }
  if (host.includes(':')) return true;
  return false;
}

export function validateComfyEndpointUrl(
  rawUrl: string
): ComfyEndpointValidationResult {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return {
      valid: false,
      httpBaseUrl: '',
      wsBaseUrl: '',
      isLoopback: false,
      requiresCorsFlag: false,
      error: 'Enter a ComfyUI endpoint URL (e.g. http://127.0.0.1:8188).',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      httpBaseUrl: '',
      wsBaseUrl: '',
      isLoopback: false,
      requiresCorsFlag: false,
      error: 'Invalid URL format. Example: http://127.0.0.1:8188',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      httpBaseUrl: '',
      wsBaseUrl: '',
      isLoopback: false,
      requiresCorsFlag: false,
      error: 'Embedded URL credentials are not permitted.',
    };
  }

  const hostLower = parsed.hostname.toLowerCase();
  const isLoopback = hostLower === '127.0.0.1' || hostLower === 'localhost';

  if (parsed.protocol === 'http:') {
    if (!isLoopback) {
      return {
        valid: false,
        httpBaseUrl: '',
        wsBaseUrl: '',
        isLoopback: false,
        requiresCorsFlag: false,
        error:
          'Cleartext HTTP is permitted ONLY for local loopback (127.0.0.1 or localhost). Use an HTTPS GPU tunnel (RunPod, Cloudflare) for remote endpoints.',
      };
    }
  } else if (parsed.protocol === 'https:') {
    if (isPrivateOrMetadataHost(hostLower)) {
      return {
        valid: false,
        httpBaseUrl: '',
        wsBaseUrl: '',
        isLoopback: false,
        requiresCorsFlag: false,
        error: 'Private LAN, IP literal, or link-local metadata hosts are blocked.',
      };
    }
  } else {
    return {
      valid: false,
      httpBaseUrl: '',
      wsBaseUrl: '',
      isLoopback: false,
      requiresCorsFlag: false,
      error: 'Only http://127.0.0.1 / localhost or https:// endpoints are supported.',
    };
  }

  const originNoTrailing = `${parsed.protocol}//${parsed.host}`;
  const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsBaseUrl = `${wsProto}//${parsed.host}`;

  return {
    valid: true,
    httpBaseUrl: originNoTrailing,
    wsBaseUrl,
    isLoopback,
    requiresCorsFlag: isLoopback,
  };
}

export function mapAspectRatioToComfyDimensions(aspectRatio: AspectRatio): {
  width: number;
  height: number;
} {
  switch (aspectRatio) {
    case '2.35:1':
      return { width: 1344, height: 576 };
    case '4:3':
      return { width: 1024, height: 768 };
    case '9:16':
      return { width: 720, height: 1280 };
    case '1:1':
      return { width: 1024, height: 1024 };
    case '16:9':
    default:
      return { width: 1280, height: 720 };
  }
}

function readLinkId(val: unknown): string | null {
  if (Array.isArray(val) && val.length >= 1) {
    const first = val[0];
    if (typeof first === 'string' || typeof first === 'number') {
      return String(first);
    }
  }
  return null;
}

export function detectComfyApiNodeBindings(
  apiGraph: Record<string, unknown>
): ComfyNodeBindings {
  if (Array.isArray(apiGraph.nodes)) {
    return {
      positiveNodeId: null,
      negativeNodeId: null,
      samplerNodeId: null,
      latentNodeId: null,
      checkpointNodeId: null,
      saveNodeId: null,
      isUiOnlyGraph: true,
      error:
        "Export using 'Save (API Format)' in ComfyUI Dev Mode — or drop a rendered ComfyUI .png to extract its embedded API prompt graph.",
    };
  }

  const entries = Object.entries(apiGraph).filter(([, v]) => isPlainObject(v)) as Array<
    [string, ComfyApiNode]
  >;

  if (entries.length === 0) {
    return {
      positiveNodeId: null,
      negativeNodeId: null,
      samplerNodeId: null,
      latentNodeId: null,
      checkpointNodeId: null,
      saveNodeId: null,
      isUiOnlyGraph: false,
      error: 'Workflow graph JSON is empty or missing API node keys.',
    };
  }

  let samplerNodeId: string | null = null;
  let positiveNodeId: string | null = null;
  let negativeNodeId: string | null = null;
  let latentNodeId: string | null = null;
  let checkpointNodeId: string | null = null;
  let saveNodeId: string | null = null;

  for (const [nodeId, node] of entries) {
    const classType = typeof node.class_type === 'string' ? node.class_type : '';
    const lower = classType.toLowerCase();

    if (
      !samplerNodeId &&
      (lower.includes('ksampler') || lower === 'samplercustom')
    ) {
      samplerNodeId = nodeId;
      if (isPlainObject(node.inputs)) {
        positiveNodeId = readLinkId(node.inputs.positive);
        negativeNodeId = readLinkId(node.inputs.negative);
      }
    }
    if (
      !latentNodeId &&
      (lower.includes('emptylatent') || lower.includes('latentimage'))
    ) {
      latentNodeId = nodeId;
    }
    if (
      !checkpointNodeId &&
      (lower.includes('checkpointloader') || lower.includes('unetloader'))
    ) {
      checkpointNodeId = nodeId;
    }
    if (
      !saveNodeId &&
      (lower.includes('saveimage') ||
        lower.includes('vhs_videocombine') ||
        lower.includes('savevideo'))
    ) {
      saveNodeId = nodeId;
    }
  }

  // Fallback CLIPTextEncode detection when sampler isn't directly linked to CLIPTextEncode
  const clipNodes = entries.filter(([, node]) => {
    const ct = typeof node.class_type === 'string' ? node.class_type.toLowerCase() : '';
    return ct.includes('cliptextencode');
  });

  if (!positiveNodeId && clipNodes.length > 0) {
    const firstClip = clipNodes[0];
    positiveNodeId = firstClip[0];
  }
  if (!negativeNodeId && clipNodes.length > 1) {
    const negCand = clipNodes.find(([id]) => id !== positiveNodeId);
    if (negCand) {
      negativeNodeId = negCand[0];
    }
  }

  return {
    positiveNodeId,
    negativeNodeId,
    samplerNodeId,
    latentNodeId,
    checkpointNodeId,
    saveNodeId,
    isUiOnlyGraph: false,
  };
}

function replaceTemplateString(
  raw: string,
  tokens: {
    positivePrompt: string;
    negativePrompt: string;
    seed: number;
    width: number;
    height: number;
  }
): string {
  const tokenValues: Record<string, string> = {
    '{{FF_POSITIVE}}': tokens.positivePrompt,
    '{{FF_NEGATIVE}}': tokens.negativePrompt,
    '{{FF_SEED}}': String(tokens.seed),
    '{{FF_WIDTH}}': String(tokens.width),
    '{{FF_HEIGHT}}': String(tokens.height),
  };
  return raw.replace(
    /\{\{FF_(?:POSITIVE|NEGATIVE|SEED|WIDTH|HEIGHT)\}\}/g,
    (match) => tokenValues[match] ?? match
  );
}

export function injectShotIntoComfyApiGraph(params: {
  apiGraph: Record<string, unknown>;
  bindings?: Partial<ComfyNodeBindings>;
  positivePrompt: string;
  negativePrompt: string;
  seed: number;
  steps?: number;
  cfg?: number;
  aspectRatio: AspectRatio;
  checkpointName?: string | null;
}): {
  patchedGraph: Record<string, unknown>;
  workflowSha256: string;
  shortHash: string;
  appliedBindings: ComfyNodeBindings;
} {
  const cloned = JSON.parse(JSON.stringify(params.apiGraph)) as Record<string, unknown>;
  const detected = detectComfyApiNodeBindings(cloned);
  const appliedBindings: ComfyNodeBindings = {
    ...detected,
    ...params.bindings,
  };

  const dims = mapAspectRatioToComfyDimensions(params.aspectRatio);
  const safeSeed = Number.isFinite(params.seed)
    ? Math.max(0, Math.floor(params.seed))
    : 42;
  const safeSteps =
    typeof params.steps === 'number' && Number.isFinite(params.steps)
      ? Math.min(100, Math.max(1, Math.round(params.steps)))
      : undefined;
  const safeCfg =
    typeof params.cfg === 'number' && Number.isFinite(params.cfg)
      ? Math.min(30, Math.max(1, Number(params.cfg.toFixed(1))))
      : undefined;

  // 1. Replace {{FF_*}} placeholder strings anywhere in inputs (single-pass, safe against $& / nested tokens)
  const templatedPositiveNodes = new Set<string>();
  const templatedNegativeNodes = new Set<string>();
  for (const [nodeId, rawNode] of Object.entries(cloned)) {
    if (!isPlainObject(rawNode) || !isPlainObject(rawNode.inputs)) continue;
    const inputs = rawNode.inputs;
    for (const [k, v] of Object.entries(inputs)) {
      if (typeof v === 'string' && v.includes('{{FF_')) {
        if (v.includes('{{FF_POSITIVE}}')) templatedPositiveNodes.add(nodeId);
        if (v.includes('{{FF_NEGATIVE}}')) templatedNegativeNodes.add(nodeId);
        if (v.trim() === '{{FF_SEED}}') {
          inputs[k] = safeSeed;
        } else if (v.trim() === '{{FF_WIDTH}}') {
          inputs[k] = dims.width;
        } else if (v.trim() === '{{FF_HEIGHT}}') {
          inputs[k] = dims.height;
        } else {
          inputs[k] = replaceTemplateString(v, {
            positivePrompt: params.positivePrompt,
            negativePrompt: params.negativePrompt,
            seed: safeSeed,
            width: dims.width,
            height: dims.height,
          });
        }
      }
    }
  }

  // 2. Patch bound Positive CLIPTextEncode (preserve custom prefix/suffix templates that used {{FF_POSITIVE}})
  if (
    appliedBindings.positiveNodeId &&
    !templatedPositiveNodes.has(appliedBindings.positiveNodeId) &&
    isPlainObject(cloned[appliedBindings.positiveNodeId])
  ) {
    const posNode = cloned[appliedBindings.positiveNodeId] as ComfyApiNode;
    if (isPlainObject(posNode.inputs)) {
      if ('text' in posNode.inputs || !('t5xxl' in posNode.inputs)) {
        posNode.inputs.text = params.positivePrompt;
      }
      if ('t5xxl' in posNode.inputs) {
        posNode.inputs.t5xxl = params.positivePrompt;
      }
      if ('clip_l' in posNode.inputs) {
        posNode.inputs.clip_l = params.positivePrompt;
      }
    }
  }

  // 3. Patch bound Negative CLIPTextEncode (preserve custom templates that used {{FF_NEGATIVE}})
  if (
    appliedBindings.negativeNodeId &&
    !templatedNegativeNodes.has(appliedBindings.negativeNodeId) &&
    isPlainObject(cloned[appliedBindings.negativeNodeId])
  ) {
    const negNode = cloned[appliedBindings.negativeNodeId] as ComfyApiNode;
    if (isPlainObject(negNode.inputs)) {
      if ('text' in negNode.inputs || !('t5xxl' in negNode.inputs)) {
        negNode.inputs.text = params.negativePrompt;
      }
      if ('t5xxl' in negNode.inputs) {
        negNode.inputs.t5xxl = params.negativePrompt;
      }
    }
  }

  // 4. Patch bound KSampler / Noise
  if (appliedBindings.samplerNodeId && isPlainObject(cloned[appliedBindings.samplerNodeId])) {
    const samplerNode = cloned[appliedBindings.samplerNodeId] as ComfyApiNode;
    if (isPlainObject(samplerNode.inputs)) {
      if ('seed' in samplerNode.inputs) {
        samplerNode.inputs.seed = safeSeed;
      }
      if ('noise_seed' in samplerNode.inputs) {
        samplerNode.inputs.noise_seed = safeSeed;
      }
      if (safeSteps !== undefined && 'steps' in samplerNode.inputs) {
        samplerNode.inputs.steps = safeSteps;
      }
      if (safeCfg !== undefined && 'cfg' in samplerNode.inputs) {
        samplerNode.inputs.cfg = safeCfg;
      }
    }
  }

  // 5. Patch bound EmptyLatentImage dimensions
  if (appliedBindings.latentNodeId && isPlainObject(cloned[appliedBindings.latentNodeId])) {
    const latentNode = cloned[appliedBindings.latentNodeId] as ComfyApiNode;
    if (isPlainObject(latentNode.inputs)) {
      latentNode.inputs.width = dims.width;
      latentNode.inputs.height = dims.height;
    }
  }

  // 6. Patch CheckpointLoaderSimple / UNETLoader when explicit checkpoint selected
  if (
    params.checkpointName &&
    params.checkpointName.trim() &&
    appliedBindings.checkpointNodeId &&
    isPlainObject(cloned[appliedBindings.checkpointNodeId])
  ) {
    const ckptNode = cloned[appliedBindings.checkpointNodeId] as ComfyApiNode;
    if (isPlainObject(ckptNode.inputs)) {
      if ('ckpt_name' in ckptNode.inputs) {
        ckptNode.inputs.ckpt_name = params.checkpointName.trim();
      } else if ('unet_name' in ckptNode.inputs) {
        ckptNode.inputs.unet_name = params.checkpointName.trim();
      }
    }
  }

  const workflowSha256 = sha256Hex(canonicalizeForHash(cloned));
  return {
    patchedGraph: cloned,
    workflowSha256,
    shortHash: workflowSha256.slice(0, 12),
    appliedBindings,
  };
}

const STARTER_KEYFRAME_GRAPH: Record<string, unknown> = {
  '3': {
    class_type: 'KSampler',
    inputs: {
      cfg: 6.5,
      denoise: 1,
      latent_image: ['5', 0],
      model: ['4', 0],
      negative: ['7', 0],
      positive: ['6', 0],
      sampler_name: 'dpmpp_2m',
      scheduler: 'karras',
      seed: 448102,
      steps: 24,
    },
  },
  '4': {
    class_type: 'CheckpointLoaderSimple',
    inputs: {
      ckpt_name: 'juggernautXL_v9Rundiffusionphoto2.safetensors',
    },
  },
  '5': {
    class_type: 'EmptyLatentImage',
    inputs: {
      batch_size: 1,
      height: 720,
      width: 1280,
    },
  },
  '6': {
    class_type: 'CLIPTextEncode',
    inputs: {
      clip: ['4', 1],
      text: '{{FF_POSITIVE}}',
    },
  },
  '7': {
    class_type: 'CLIPTextEncode',
    inputs: {
      clip: ['4', 1],
      text: '{{FF_NEGATIVE}}',
    },
  },
  '8': {
    class_type: 'VAEDecode',
    inputs: {
      samples: ['3', 0],
      vae: ['4', 2],
    },
  },
  '9': {
    class_type: 'SaveImage',
    inputs: {
      filename_prefix: 'FableForge_Keyframe',
      images: ['8', 0],
    },
  },
};

const STARTER_HIGHRES_MOTION_GRAPH: Record<string, unknown> = {
  '1': {
    class_type: 'CheckpointLoaderSimple',
    inputs: {
      ckpt_name: 'flux1-dev-fp8.safetensors',
    },
  },
  '2': {
    class_type: 'CLIPTextEncode',
    inputs: {
      clip: ['1', 1],
      text: '{{FF_POSITIVE}}',
    },
  },
  '3': {
    class_type: 'CLIPTextEncode',
    inputs: {
      clip: ['1', 1],
      text: '{{FF_NEGATIVE}}',
    },
  },
  '4': {
    class_type: 'EmptyLatentImage',
    inputs: {
      batch_size: 1,
      height: 576,
      width: 1344,
    },
  },
  '5': {
    class_type: 'KSampler',
    inputs: {
      cfg: 3.5,
      denoise: 1,
      latent_image: ['4', 0],
      model: ['1', 0],
      negative: ['3', 0],
      positive: ['2', 0],
      sampler_name: 'euler',
      scheduler: 'simple',
      seed: 910244,
      steps: 28,
    },
  },
  '6': {
    class_type: 'VAEDecode',
    inputs: {
      samples: ['5', 0],
      vae: ['1', 2],
    },
  },
  '7': {
    class_type: 'SaveImage',
    inputs: {
      filename_prefix: 'FableForge_ScenePlate',
      images: ['6', 0],
    },
  },
};

export const STARTER_COMFY_WORKFLOWS: ComfyWorkflowTemplate[] = [
  {
    id: 'starter-sdxl-keyframe',
    name: 'Standard SDXL / 2M Karras Keyframe Graph',
    workflow_kind: 'txt2img_keyframe',
    description:
      'Clean 7-node API workflow auto-binding CLIPTextEncode prompts, KSampler seed/steps, and aspect-locked EmptyLatentImage.',
    api_graph_json: STARTER_KEYFRAME_GRAPH,
    node_bindings: detectComfyApiNodeBindings(STARTER_KEYFRAME_GRAPH),
    preferred_checkpoint: 'juggernautXL_v9Rundiffusionphoto2.safetensors',
    gpu_label: '8GB+ VRAM',
    created_at: '2026-12-18T00:00:00.000Z',
    updated_at: '2026-12-18T00:00:00.000Z',
    isStarter: true,
  },
  {
    id: 'starter-flux-motion-plate',
    name: 'Euler Cinema Plate & Match-Cut Anchor Graph',
    workflow_kind: 'img2vid_motion',
    description:
      'Low-CFG Euler graph optimized for anamorphic keyframe plates and First/Last-Frame Match-Cut anchors.',
    api_graph_json: STARTER_HIGHRES_MOTION_GRAPH,
    node_bindings: detectComfyApiNodeBindings(STARTER_HIGHRES_MOTION_GRAPH),
    preferred_checkpoint: 'flux1-dev-fp8.safetensors',
    gpu_label: '12GB+ VRAM',
    created_at: '2026-12-18T00:00:00.000Z',
    updated_at: '2026-12-18T00:00:00.000Z',
    isStarter: true,
  },
];
