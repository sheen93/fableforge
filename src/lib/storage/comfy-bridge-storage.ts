import type { ComfyWorkflowTemplate } from '@/lib/types/phase7-comfy-xray.types';

export const DEFAULT_COMFY_ENDPOINT = 'http://127.0.0.1:8188';

const COMFY_ENDPOINT_KEY = 'fableforge_comfy_endpoint_v1';
const COMFY_WORKFLOWS_KEY = 'fableforge_comfy_workflows_v1';

export function readComfyEndpointUrl(): string {
  if (typeof window === 'undefined') return DEFAULT_COMFY_ENDPOINT;
  try {
    const raw = window.localStorage.getItem(COMFY_ENDPOINT_KEY);
    return raw && raw.trim() ? raw.trim() : DEFAULT_COMFY_ENDPOINT;
  } catch (err) {
    console.warn('[comfy-bridge-storage] Failed reading ComfyUI endpoint:', err);
    return DEFAULT_COMFY_ENDPOINT;
  }
}

export function writeComfyEndpointUrl(url: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      COMFY_ENDPOINT_KEY,
      url.trim() || DEFAULT_COMFY_ENDPOINT
    );
  } catch (err) {
    console.warn('[comfy-bridge-storage] Failed saving ComfyUI endpoint:', err);
  }
}

export function readLocalComfyWorkflows(): ComfyWorkflowTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(COMFY_WORKFLOWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ComfyWorkflowTemplate[]) : [];
  } catch (err) {
    console.warn('[comfy-bridge-storage] Failed reading local ComfyUI workflows:', err);
    return [];
  }
}

export function writeLocalComfyWorkflows(
  templates: ComfyWorkflowTemplate[]
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      COMFY_WORKFLOWS_KEY,
      JSON.stringify(templates.slice(0, 50))
    );
  } catch (err) {
    console.warn('[comfy-bridge-storage] Failed writing local ComfyUI workflows:', err);
  }
}
