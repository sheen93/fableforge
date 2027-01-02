import {
  sanitizeByokProviderConfig,
  validateBifrostKeyFormat,
} from '@/lib/forge/bifrost-engines';
import type {
  BifrostHealthStatus,
  BifrostRoutingPreference,
  ByokProviderConfig,
  ByokProviderSlug,
  DeviceByokEntry,
  ForgeShotTake,
} from '@/lib/types/phase6-odin-bridge.types';

const DEVICE_VAULT_KEY = 'fableforge_byok_device_vault_v1';
const LOCAL_TAKES_PREFIX = 'fableforge_shot_takes_v1_';
const ROUTING_PREF_KEY = 'fableforge_bifrost_routing_pref_v1';

const VALID_ROUTING_PREFS = new Set<BifrostRoutingPreference>([
  'odin_auto_connected',
  'seedance',
  'kling',
  'higgsfield',
  'veo',
  'runway',
  'luma',
  'hailuo',
  'comfyui',
  'elevenlabs',
]);

export const BYOK_UPDATED_EVENT = 'fableforge:byok-updated';
export const COMFY_STATUS_EVENT = 'fableforge:comfy-status';

export interface ComfyStatusEventDetail {
  connected: boolean;
  endpointUrl: string;
  primaryGpuName?: string | null;
  vramFreeGb?: number;
  vramTotalGb?: number;
}

export interface DeviceByokMetaPatch {
  providerConfig?: ByokProviderConfig;
  lastHealthStatus?: BifrostHealthStatus | null;
  lastLatencyMs?: number | null;
  lastVerifiedAt?: string | null;
}

export function dispatchByokUpdatedEvent(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(BYOK_UPDATED_EVENT));
}

export function dispatchComfyStatusEvent(detail: ComfyStatusEventDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ComfyStatusEventDetail>(COMFY_STATUS_EVENT, { detail }));
}

export function validateProviderKeyFormat(
  provider: ByokProviderSlug,
  rawKey: string
): { valid: boolean; error?: string } {
  return validateBifrostKeyFormat(provider, rawKey);
}

function maskEmailHint(rawEmail: string): string {
  const atIndex = rawEmail.indexOf('@');
  if (atIndex <= 0) return '•••';
  const local = rawEmail.slice(0, atIndex);
  const domain = rawEmail.slice(atIndex);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}•••${domain}`;
}

export function maskApiKeyHint(rawKey: string): string {
  const clean = rawKey.trim();
  if (clean.startsWith('{')) {
    try {
      const parsed = JSON.parse(clean) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const projectId =
          typeof parsed.project_id === 'string'
            ? parsed.project_id.trim().slice(0, 48)
            : '';
        const clientEmail =
          typeof parsed.client_email === 'string'
            ? parsed.client_email.trim()
            : '';
        const hasEmail = clientEmail.includes('@');
        if (projectId && hasEmail) {
          return `${projectId} · ${maskEmailHint(clientEmail)}`;
        }
        if (projectId) {
          return `GCP · ${projectId}`;
        }
        if (hasEmail) {
          return `GCP · ${maskEmailHint(clientEmail)}`;
        }
      }
    } catch (err) {
      void err;
    }
    return 'GCP Service Account JSON';
  }
  if (clean.length <= 4) return '****';
  const suffix = clean.slice(-4);
  if (clean.startsWith('gsk_') && clean.length >= 10) {
    return `gsk_••••${suffix}`;
  }
  if (clean.startsWith('AQ.') && clean.length >= 10) {
    return `AQ.••••${suffix}`;
  }
  if (clean.startsWith('AIza') && clean.length >= 10) {
    return `AIza••••${suffix}`;
  }
  return `...${suffix}`;
}

function readStorageEntries(storage: Storage): DeviceByokEntry[] {
  try {
    const raw = storage.getItem(DEVICE_VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DeviceByokEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as DeviceByokEntry).provider === 'string' &&
        typeof (item as DeviceByokEntry).apiKey === 'string'
    );
  } catch (err) {
    console.warn('[byok-vault] Failed reading device storage:', err);
    return [];
  }
}

export function readDeviceByokVault(): DeviceByokEntry[] {
  if (typeof window === 'undefined') return [];
  const merged = new Map<ByokProviderSlug, DeviceByokEntry>();
  for (const item of readStorageEntries(window.localStorage)) {
    merged.set(item.provider, item);
  }
  for (const item of readStorageEntries(window.sessionStorage)) {
    merged.set(item.provider, { ...item, sessionOnly: true });
  }
  return Array.from(merged.values());
}

export function saveDeviceByokKey(
  provider: ByokProviderSlug,
  apiKey: string,
  sessionOnly: boolean,
  meta?: DeviceByokMetaPatch
): DeviceByokEntry[] {
  const trimmed = apiKey.trim();
  const entry: DeviceByokEntry = {
    provider,
    apiKey: trimmed,
    sessionOnly,
    keyHint: maskApiKeyHint(trimmed),
    ...(meta?.providerConfig !== undefined
      ? { providerConfig: sanitizeByokProviderConfig(meta.providerConfig) }
      : {}),
    ...(meta?.lastHealthStatus !== undefined
      ? { lastHealthStatus: meta.lastHealthStatus }
      : {}),
    ...(meta?.lastLatencyMs !== undefined
      ? { lastLatencyMs: meta.lastLatencyMs }
      : {}),
    ...(meta?.lastVerifiedAt !== undefined
      ? { lastVerifiedAt: meta.lastVerifiedAt }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  if (typeof window === 'undefined') return [entry];

  try {
    const localList = readStorageEntries(window.localStorage).filter(
      (e) => e.provider !== provider
    );
    const sessionList = readStorageEntries(window.sessionStorage).filter(
      (e) => e.provider !== provider
    );

    if (sessionOnly) {
      sessionList.push(entry);
    } else {
      localList.push(entry);
    }

    window.localStorage.setItem(DEVICE_VAULT_KEY, JSON.stringify(localList));
    window.sessionStorage.setItem(DEVICE_VAULT_KEY, JSON.stringify(sessionList));
    dispatchByokUpdatedEvent();
  } catch (err) {
    console.warn('[byok-vault] Failed writing device vault entry:', err);
  }

  return readDeviceByokVault();
}

export function updateDeviceByokMeta(
  provider: ByokProviderSlug,
  patch: DeviceByokMetaPatch
): DeviceByokEntry[] {
  if (typeof window === 'undefined') return [];

  const applyPatch = (entry: DeviceByokEntry): DeviceByokEntry => ({
    ...entry,
    ...(patch.providerConfig !== undefined
      ? { providerConfig: sanitizeByokProviderConfig(patch.providerConfig) }
      : {}),
    ...(patch.lastHealthStatus !== undefined
      ? { lastHealthStatus: patch.lastHealthStatus }
      : {}),
    ...(patch.lastLatencyMs !== undefined
      ? { lastLatencyMs: patch.lastLatencyMs }
      : {}),
    ...(patch.lastVerifiedAt !== undefined
      ? { lastVerifiedAt: patch.lastVerifiedAt }
      : {}),
    updatedAt: new Date().toISOString(),
  });

  try {
    let changed = false;
    const localList = readStorageEntries(window.localStorage).map((entry) => {
      if (entry.provider !== provider) return entry;
      changed = true;
      return applyPatch(entry);
    });
    const sessionList = readStorageEntries(window.sessionStorage).map((entry) => {
      if (entry.provider !== provider) return entry;
      changed = true;
      return applyPatch(entry);
    });

    if (changed) {
      window.localStorage.setItem(DEVICE_VAULT_KEY, JSON.stringify(localList));
      window.sessionStorage.setItem(DEVICE_VAULT_KEY, JSON.stringify(sessionList));
      dispatchByokUpdatedEvent();
    }
  } catch (err) {
    console.warn('[byok-vault] Failed updating device vault metadata:', err);
  }

  return readDeviceByokVault();
}

export function readBifrostRoutingPreference(): BifrostRoutingPreference {
  if (typeof window === 'undefined') return 'odin_auto_connected';
  try {
    const raw = window.localStorage.getItem(ROUTING_PREF_KEY);
    if (raw && VALID_ROUTING_PREFS.has(raw as BifrostRoutingPreference)) {
      return raw as BifrostRoutingPreference;
    }
  } catch (err) {
    console.warn('[byok-vault] Failed reading routing preference:', err);
  }
  return 'odin_auto_connected';
}

export function writeBifrostRoutingPreference(pref: BifrostRoutingPreference): void {
  if (typeof window === 'undefined') return;
  const safePref: BifrostRoutingPreference = VALID_ROUTING_PREFS.has(pref)
    ? pref
    : 'odin_auto_connected';
  try {
    window.localStorage.setItem(ROUTING_PREF_KEY, safePref);
    dispatchByokUpdatedEvent();
  } catch (err) {
    console.warn('[byok-vault] Failed writing routing preference:', err);
  }
}

export function removeDeviceByokKey(provider: ByokProviderSlug): DeviceByokEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const localList = readStorageEntries(window.localStorage).filter(
      (e) => e.provider !== provider
    );
    const sessionList = readStorageEntries(window.sessionStorage).filter(
      (e) => e.provider !== provider
    );
    window.localStorage.setItem(DEVICE_VAULT_KEY, JSON.stringify(localList));
    window.sessionStorage.setItem(DEVICE_VAULT_KEY, JSON.stringify(sessionList));
    dispatchByokUpdatedEvent();
  } catch (err) {
    console.warn('[byok-vault] Failed removing device vault entry:', err);
  }
  return readDeviceByokVault();
}

export function getDeviceByokKey(provider: ByokProviderSlug): string | null {
  const entry = readDeviceByokVault().find((e) => e.provider === provider);
  return entry?.apiKey?.trim() || null;
}

export function getByokHeaderForProvider(
  provider: ByokProviderSlug
): Record<string, string> {
  const key = getDeviceByokKey(provider);
  if (!key) return {};
  return {
    'x-ff-byok-provider': provider,
    'x-ff-byok-key': key,
  };
}

export function getBestOdinLlmByokHeader(): Record<string, string> {
  const preferenceOrder: ByokProviderSlug[] = ['gemini_veo', 'openrouter', 'openai'];
  for (const provider of preferenceOrder) {
    const headers = getByokHeaderForProvider(provider);
    if (headers['x-ff-byok-key']) {
      return headers;
    }
  }
  return {};
}

export function readLocalShotTakes(seriesId: string): ForgeShotTake[] {
  if (typeof window === 'undefined' || !seriesId) return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_TAKES_PREFIX}${seriesId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ForgeShotTake[]) : [];
  } catch (err) {
    console.warn('[byok-vault] Failed reading local takes:', err);
    return [];
  }
}

export function writeLocalShotTakes(seriesId: string, takes: ForgeShotTake[]): void {
  if (typeof window === 'undefined' || !seriesId) return;
  try {
    window.localStorage.setItem(
      `${LOCAL_TAKES_PREFIX}${seriesId}`,
      JSON.stringify(takes.slice(0, 200))
    );
  } catch (err) {
    console.warn('[byok-vault] Failed writing local takes:', err);
  }
}
