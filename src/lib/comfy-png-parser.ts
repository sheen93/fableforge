export interface ParsedPngMetadata {
  source: 'comfyui' | 'automatic1111' | 'unknown';
  positivePrompt: string;
  negativePrompt?: string;
  seed?: string;
  sampler?: string;
  steps?: number;
  cfg?: number;
  model?: string;
  rawChunks: Record<string, string>;
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

interface ComfyPromptNode {
  class_type?: unknown;
  inputs?: Record<string, unknown>;
  _meta?: { title?: unknown };
}

interface ComfyWorkflowNode {
  id?: unknown;
  type?: unknown;
  title?: unknown;
  widgets_values?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasPngMagic(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_MAGIC.length) return false;
  for (let i = 0; i < PNG_MAGIC.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC[i]) return false;
  }
  return true;
}

function findNullByte(bytes: Uint8Array, start: number, end: number): number {
  for (let i = start; i < end; i += 1) {
    if (bytes[i] === 0) return i;
  }
  return -1;
}

function decodeLatin1(bytes: Uint8Array): string {
  const decoder = new TextDecoder('latin1');
  return decoder.decode(bytes);
}

function decodeUtf8Safe(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (err) {
    console.warn('[comfy-png-parser] UTF-8 decode fallback to latin1:', err);
    return decodeLatin1(bytes);
  }
}

function extractPngTextChunks(buffer: ArrayBuffer): Record<string, string> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const chunks: Record<string, string> = {};

  if (!hasPngMagic(bytes)) {
    console.warn('[comfy-png-parser] File does not match PNG magic signature.');
    return chunks;
  }

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = decodeLatin1(bytes.subarray(offset + 4, offset + 8));
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (dataEnd + 4 > bytes.length) {
      console.warn('[comfy-png-parser] Truncated PNG chunk encountered:', type);
      break;
    }

    if (type === 'tEXt') {
      const sepIndex = findNullByte(bytes, dataStart, dataEnd);
      if (sepIndex > dataStart) {
        const keyword = decodeLatin1(bytes.subarray(dataStart, sepIndex)).trim();
        const text = decodeUtf8Safe(bytes.subarray(sepIndex + 1, dataEnd));
        if (keyword) {
          chunks[keyword] = text;
        }
      }
    } else if (type === 'iTXt') {
      const keyEnd = findNullByte(bytes, dataStart, dataEnd);
      if (keyEnd > dataStart && keyEnd + 3 <= dataEnd) {
        const keyword = decodeLatin1(bytes.subarray(dataStart, keyEnd)).trim();
        const compressionFlag = bytes[keyEnd + 1];
        // compressionFlag === 0 => uncompressed UTF-8 text
        if (compressionFlag === 0) {
          const langStart = keyEnd + 3;
          const langEnd = findNullByte(bytes, langStart, dataEnd);
          if (langEnd !== -1) {
            const transStart = langEnd + 1;
            const transEnd = findNullByte(bytes, transStart, dataEnd);
            if (transEnd !== -1) {
              const text = decodeUtf8Safe(bytes.subarray(transEnd + 1, dataEnd));
              if (keyword) {
                chunks[keyword] = text;
              }
            }
          }
        }
      }
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  return chunks;
}

function extractLinkNodeId(value: unknown): string | null {
  if (Array.isArray(value) && value.length >= 1) {
    const first = value[0];
    if (typeof first === 'string' || typeof first === 'number') {
      return String(first);
    }
  }
  return null;
}

function extractStringFromNodeInputs(inputs: Record<string, unknown>): string | null {
  const candidates = [inputs.text, inputs.t5xxl, inputs.clip_l, inputs.text_g, inputs.text_l, inputs.string, inputs.value];
  for (const cand of candidates) {
    if (typeof cand === 'string' && cand.trim().length > 0) {
      return cand.trim();
    }
  }
  return null;
}

function traceConditioningText(
  graph: Record<string, ComfyPromptNode>,
  startNodeId: string | null,
  visited = new Set<string>(),
  depth = 0
): string | null {
  if (!startNodeId || depth > 8 || visited.has(startNodeId)) return null;
  visited.add(startNodeId);

  const node = graph[startNodeId];
  if (!node || !isRecord(node.inputs)) return null;

  const classType = typeof node.class_type === 'string' ? node.class_type : '';
  if (
    classType.includes('CLIPTextEncode') ||
    classType.includes('Text') ||
    classType.includes('Prompt')
  ) {
    const direct = extractStringFromNodeInputs(node.inputs);
    if (direct) return direct;
  }

  const upstreamKeys = ['conditioning', 'conditioning_1', 'conditioning_to', 'clip', 'text'];
  for (const key of upstreamKeys) {
    const linkedId = extractLinkNodeId(node.inputs[key]);
    if (linkedId) {
      const found = traceConditioningText(graph, linkedId, visited, depth + 1);
      if (found) return found;
    }
  }

  return null;
}

function parseComfyPromptJson(rawJson: string): Partial<ParsedPngMetadata> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    console.warn('[comfy-png-parser] Failed parsing ComfyUI prompt JSON:', err);
    return null;
  }

  if (!isRecord(parsed)) return null;
  const graph: Record<string, ComfyPromptNode> = {};
  for (const [id, val] of Object.entries(parsed)) {
    if (isRecord(val)) {
      graph[id] = val as ComfyPromptNode;
    }
  }

  let positivePrompt = '';
  let negativePrompt: string | undefined;
  let seed: string | undefined;
  let sampler: string | undefined;
  let steps: number | undefined;
  let cfg: number | undefined;
  let model: string | undefined;

  for (const node of Object.values(graph)) {
    const classType = typeof node.class_type === 'string' ? node.class_type : '';
    const inputs = isRecord(node.inputs) ? node.inputs : {};

    if (classType.includes('KSampler') || classType.includes('SamplerCustom')) {
      const rawSeed = inputs.seed ?? inputs.noise_seed;
      if (typeof rawSeed === 'number' || typeof rawSeed === 'string') {
        seed = String(rawSeed);
      }
      if (typeof inputs.steps === 'number' && Number.isFinite(inputs.steps)) {
        steps = inputs.steps;
      }
      if (typeof inputs.cfg === 'number' && Number.isFinite(inputs.cfg)) {
        cfg = inputs.cfg;
      }
      if (typeof inputs.sampler_name === 'string' && inputs.sampler_name.trim()) {
        sampler = inputs.sampler_name.trim();
      }

      const posId = extractLinkNodeId(inputs.positive);
      const negId = extractLinkNodeId(inputs.negative);
      const tracedPos = traceConditioningText(graph, posId);
      const tracedNeg = traceConditioningText(graph, negId);
      if (tracedPos && !positivePrompt) {
        positivePrompt = tracedPos;
      }
      if (tracedNeg && !negativePrompt) {
        negativePrompt = tracedNeg;
      }
    }

    if (
      classType.includes('CheckpointLoader') ||
      classType.includes('UNETLoader') ||
      classType.includes('Checkpoint')
    ) {
      const ckpt = inputs.ckpt_name ?? inputs.unet_name ?? inputs.model_name;
      if (typeof ckpt === 'string' && ckpt.trim() && !model) {
        model = ckpt.trim();
      }
    }
  }

  // Fallback scan across CLIPTextEncode nodes if sampler links weren't resolved
  if (!positivePrompt) {
    const textEntries: Array<{ title: string; text: string }> = [];
    for (const node of Object.values(graph)) {
      const classType = typeof node.class_type === 'string' ? node.class_type : '';
      if (!classType.includes('CLIPTextEncode') && !classType.includes('TextEncode')) continue;
      const inputs = isRecord(node.inputs) ? node.inputs : {};
      const text = extractStringFromNodeInputs(inputs);
      if (!text) continue;
      const title =
        isRecord(node._meta) && typeof node._meta.title === 'string'
          ? node._meta.title.toLowerCase()
          : '';
      textEntries.push({ title, text });
    }

    for (const entry of textEntries) {
      if (entry.title.includes('neg')) {
        if (!negativePrompt) negativePrompt = entry.text;
      } else if (!positivePrompt) {
        positivePrompt = entry.text;
      } else if (!negativePrompt) {
        negativePrompt = entry.text;
      }
    }
  }

  if (!positivePrompt && !negativePrompt && !seed && !sampler && !model) {
    return null;
  }

  return {
    source: 'comfyui',
    positivePrompt,
    negativePrompt,
    seed,
    sampler,
    steps,
    cfg,
    model,
  };
}

function parseComfyWorkflowJson(rawJson: string): Partial<ParsedPngMetadata> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    console.warn('[comfy-png-parser] Failed parsing ComfyUI workflow JSON:', err);
    return null;
  }

  if (!isRecord(parsed) || !Array.isArray(parsed.nodes)) return null;

  let positivePrompt = '';
  let negativePrompt: string | undefined;
  let seed: string | undefined;
  let sampler: string | undefined;
  let steps: number | undefined;
  let cfg: number | undefined;
  let model: string | undefined;

  for (const rawNode of parsed.nodes) {
    if (!isRecord(rawNode)) continue;
    const node = rawNode as ComfyWorkflowNode;
    const type = typeof node.type === 'string' ? node.type : '';
    const title = typeof node.title === 'string' ? node.title.toLowerCase() : '';
    const widgets = Array.isArray(node.widgets_values) ? node.widgets_values : [];

    if (type.includes('CLIPTextEncode') && typeof widgets[0] === 'string' && widgets[0].trim()) {
      const text = widgets[0].trim();
      if (title.includes('neg')) {
        if (!negativePrompt) negativePrompt = text;
      } else if (!positivePrompt) {
        positivePrompt = text;
      } else if (!negativePrompt) {
        negativePrompt = text;
      }
    } else if (type.includes('KSampler')) {
      for (const val of widgets) {
        if (typeof val === 'number' && Number.isInteger(val) && val > 1000 && !seed) {
          seed = String(val);
        } else if (
          typeof val === 'string' &&
          /^(euler|dpm|ddim|uni_pc|heun|lms|lcm)/i.test(val) &&
          !sampler
        ) {
          sampler = val;
        }
      }
      if (typeof widgets[2] === 'number' && widgets[2] > 0 && widgets[2] <= 200) {
        steps = widgets[2];
      }
      if (typeof widgets[3] === 'number' && widgets[3] > 0 && widgets[3] <= 40) {
        cfg = widgets[3];
      }
    } else if (type.includes('CheckpointLoader') && typeof widgets[0] === 'string') {
      model = widgets[0].trim();
    }
  }

  if (!positivePrompt && !negativePrompt && !seed && !sampler && !model) {
    return null;
  }

  return {
    source: 'comfyui',
    positivePrompt,
    negativePrompt,
    seed,
    sampler,
    steps,
    cfg,
    model,
  };
}

function parseA1111Parameters(rawParams: string): Partial<ParsedPngMetadata> | null {
  const normalized = rawParams.replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const lines = normalized.split('\n');
  let settingsLineIndex = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (/\bSteps:\s*\d+/i.test(lines[i])) {
      settingsLineIndex = i;
      break;
    }
  }

  const promptBlock =
    settingsLineIndex >= 0 ? lines.slice(0, settingsLineIndex).join('\n').trim() : normalized;
  const settingsLine = settingsLineIndex >= 0 ? lines.slice(settingsLineIndex).join(' ') : '';

  const negMatch = promptBlock.match(/(?:^|\n)Negative prompt:\s*([\s\S]*)$/i);
  const positivePrompt = negMatch
    ? promptBlock.slice(0, negMatch.index).trim()
    : promptBlock.trim();
  const negativePrompt = negMatch ? negMatch[1].trim() || undefined : undefined;

  const stepsMatch = settingsLine.match(/\bSteps:\s*(\d+)/i);
  const samplerMatch = settingsLine.match(/\bSampler:\s*([^,]+)/i);
  const cfgMatch = settingsLine.match(/\bCFG scale:\s*([0-9.]+)/i);
  const seedMatch = settingsLine.match(/\bSeed:\s*([0-9-]+)/i);
  const modelMatch = settingsLine.match(/\bModel:\s*([^,]+)/i);

  const steps = stepsMatch ? Number.parseInt(stepsMatch[1], 10) : undefined;
  const cfg = cfgMatch ? Number.parseFloat(cfgMatch[1]) : undefined;

  if (!positivePrompt && !negativePrompt && !seedMatch && !samplerMatch && !modelMatch) {
    return null;
  }

  return {
    source: 'automatic1111',
    positivePrompt,
    negativePrompt,
    seed: seedMatch ? seedMatch[1].trim() : undefined,
    sampler: samplerMatch ? samplerMatch[1].trim() : undefined,
    steps: Number.isFinite(steps) ? steps : undefined,
    cfg: Number.isFinite(cfg) ? cfg : undefined,
    model: modelMatch ? modelMatch[1].trim() : undefined,
  };
}

export async function parseComfyPngFile(file: File): Promise<ParsedPngMetadata | null> {
  try {
    const buffer = await file.arrayBuffer();
    const rawChunks = extractPngTextChunks(buffer);
    if (Object.keys(rawChunks).length === 0) {
      return null;
    }

    if (rawChunks.prompt) {
      const comfyPrompt = parseComfyPromptJson(rawChunks.prompt);
      if (comfyPrompt) {
        const workflowFallback = rawChunks.workflow
          ? parseComfyWorkflowJson(rawChunks.workflow)
          : null;
        return {
          source: 'comfyui',
          positivePrompt: comfyPrompt.positivePrompt || workflowFallback?.positivePrompt || '',
          negativePrompt: comfyPrompt.negativePrompt ?? workflowFallback?.negativePrompt,
          seed: comfyPrompt.seed ?? workflowFallback?.seed,
          sampler: comfyPrompt.sampler ?? workflowFallback?.sampler,
          steps: comfyPrompt.steps ?? workflowFallback?.steps,
          cfg: comfyPrompt.cfg ?? workflowFallback?.cfg,
          model: comfyPrompt.model ?? workflowFallback?.model,
          rawChunks,
        };
      }
    }

    if (rawChunks.workflow) {
      const workflow = parseComfyWorkflowJson(rawChunks.workflow);
      if (workflow) {
        return {
          source: 'comfyui',
          positivePrompt: workflow.positivePrompt ?? '',
          negativePrompt: workflow.negativePrompt,
          seed: workflow.seed,
          sampler: workflow.sampler,
          steps: workflow.steps,
          cfg: workflow.cfg,
          model: workflow.model,
          rawChunks,
        };
      }
    }

    if (rawChunks.parameters) {
      const a1111 = parseA1111Parameters(rawChunks.parameters);
      if (a1111) {
        return {
          source: 'automatic1111',
          positivePrompt: a1111.positivePrompt ?? '',
          negativePrompt: a1111.negativePrompt,
          seed: a1111.seed,
          sampler: a1111.sampler,
          steps: a1111.steps,
          cfg: a1111.cfg,
          model: a1111.model,
          rawChunks,
        };
      }
    }

    // Check any generic Description / Comment chunk as fallback
    const fallbackText = rawChunks.Description || rawChunks.Comment || rawChunks.description;
    if (fallbackText && fallbackText.trim()) {
      return {
        source: 'unknown',
        positivePrompt: fallbackText.trim(),
        rawChunks,
      };
    }

    return null;
  } catch (err) {
    console.warn('[comfy-png-parser] Failed to parse PNG metadata:', err);
    return null;
  }
}
