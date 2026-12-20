import { isValidGeminiApiKeyFormat } from '@/lib/forge/gemini-omni-protocol';
import type {
  ByokProviderSlug,
  DeviceByokEntry,
  ForgeShotTake,
} from '@/lib/types/phase6-odin-bridge.types';

const DEVICE_VAULT_KEY = 'fableforge_byok_device_vault_v1';
const LOCAL_TAKES_PREFIX = 'fableforge_shot_takes_v1_';

export const BYOK_UPDATED_EVENT = 'fableforge:byok-updated';
export const COMFY_STATUS_EVENT = 'fableforge:comfy-status';

export interface ComfyStatusEventDetail {
  connected: boolean;
  endpointUrl: string;
  primaryGpuName?: string | null;
  vramFreeGb?: number;
  vramTotalGb?: number;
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
  const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';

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

  return { valid: true };
}

export function maskApiKeyHint(rawKey: string): string {
  const clean = rawKey.trim();
  if (clean.length <= 4) return '****';
  const suffix = clean.slice(-4);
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
  sessionOnly: boolean
): DeviceByokEntry[] {
  const trimmed = apiKey.trim();
  const entry: DeviceByokEntry = {
    provider,
    apiKey: trimmed,
    sessionOnly,
    keyHint: maskApiKeyHint(trimmed),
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
