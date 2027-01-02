'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  BIFROST_BYOK_PROVIDERS,
  BIFROST_ENGINE_CATALOG,
  BIFROST_PROVIDER_CATALOG,
  isValidSeedanceEndpointId,
  sanitizeByokProviderConfig,
  type BifrostProviderCatalogEntry,
} from '@/lib/forge/bifrost-engines';
import {
  dispatchByokUpdatedEvent,
  maskApiKeyHint,
  readDeviceByokVault,
  removeDeviceByokKey,
  saveDeviceByokKey,
  updateDeviceByokMeta,
  validateProviderKeyFormat,
} from '@/lib/storage/byok-vault';
import type {
  BifrostHealthStatus,
  BifrostKeyVerifyResult,
  ByokConnectionRecord,
  ByokProviderConfig,
  ByokProviderSlug,
  ByokProviderVaultModalProps,
  ByokStorageMode,
  DeviceByokEntry,
  SeedanceRegion,
  SeedanceVariant,
  VideoPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';

interface ByokApiGetResponse {
  ok?: boolean;
  cloudEncryptionAvailable?: boolean;
  connections?: ByokConnectionRecord[];
  migration0006Required?: boolean;
  schema0006Applied?: boolean;
  migration0012Required?: boolean;
  schema0012Applied?: boolean;
  error?: string;
}

interface ByokApiMutationResponse {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0006Required?: boolean;
  migration0012Required?: boolean;
  fallbackMode?: string;
  notice?: string;
  connection?: ByokConnectionRecord;
  error?: string;
}

interface VerifyFeedbackState {
  status: BifrostHealthStatus;
  latencyMs: number;
  message: string;
  unlockedEngines: VideoPlatformSlug[];
  verifiedAt?: string;
}

const VERTEX_GCP_LOCATION_OPTIONS = [
  'us-central1',
  'us-east4',
  'us-west1',
  'europe-west4',
  'asia-northeast1',
] as const;

function extractGcpProjectId(rawJson: string): string | undefined {
  const clean = rawJson.trim();
  if (!clean.startsWith('{')) return undefined;
  try {
    const parsed = JSON.parse(clean) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      typeof parsed.project_id === 'string'
    ) {
      const proj = parsed.project_id.trim();
      return proj ? proj.slice(0, 80) : undefined;
    }
  } catch (err) {
    void err;
  }
  return undefined;
}

const ENGINE_SHORT_LABELS: Partial<Record<VideoPlatformSlug, string>> =
  BIFROST_ENGINE_CATALOG.reduce<Partial<Record<VideoPlatformSlug, string>>>(
    (acc, engine) => {
      acc[engine.platform] = engine.shortName;
      return acc;
    },
    {}
  );

function getEngineShortLabel(slug: VideoPlatformSlug): string {
  return ENGINE_SHORT_LABELS[slug] ?? slug;
}

function getHealthBadgeMeta(
  status: BifrostHealthStatus,
  latencyMs?: number | null
): { label: string; className: string } {
  if (status === 'verified') {
    return {
      label:
        typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0
          ? `Verified · ${Math.round(latencyMs)}ms`
          : 'Verified',
      className: 'bg-[#E6EFEA] text-[#3B6E5C]',
    };
  }
  if (status === 'invalid_key') {
    return {
      label: 'Invalid Key',
      className: 'bg-[#F9ECE8] text-[#A63A22]',
    };
  }
  if (status === 'quota_exceeded') {
    return {
      label: 'Quota Exceeded',
      className: 'bg-[#F9ECE8] text-[#A63A22]',
    };
  }
  return {
    label: 'Unreachable',
    className: 'bg-[#F9ECE8] text-[#A63A22]',
  };
}

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn('[ByokProviderVaultModal] Failed parsing JSON response:', err);
    return null;
  }
}

export function ByokProviderVaultModal({
  isOpen,
  onClose,
  onVaultChanged,
  isCurator = false,
}: ByokProviderVaultModalProps) {
  const [deviceEntries, setDeviceEntries] = useState<DeviceByokEntry[]>([]);
  const [cloudConnections, setCloudConnections] = useState<ByokConnectionRecord[]>([]);
  const [cloudEncryptionAvailable, setCloudEncryptionAvailable] = useState(false);
  const [serverSyncHint, setServerSyncHint] = useState<string | null>(null);
  const [loadingHydration, setLoadingHydration] = useState(false);

  const [storageMode, setStorageMode] = useState<ByokStorageMode>('device_only');
  const [sessionOnly, setSessionOnly] = useState(false);

  const [keyInputs, setKeyInputs] = useState<Partial<Record<ByokProviderSlug, string>>>(
    {}
  );
  const [revealedMap, setRevealedMap] = useState<
    Partial<Record<ByokProviderSlug, boolean>>
  >({});
  const [busyProvider, setBusyProvider] = useState<ByokProviderSlug | 'all' | null>(
    null
  );
  const [verifyingProvider, setVerifyingProvider] = useState<ByokProviderSlug | null>(
    null
  );
  const [verifyFeedbackMap, setVerifyFeedbackMap] = useState<
    Partial<Record<ByokProviderSlug, VerifyFeedbackState>>
  >({});

  // Optional Seedance Direct (BytePlus ModelArk) configuration
  const [seedanceVariant, setSeedanceVariant] = useState<SeedanceVariant>('seedance_lite');
  const [seedanceEndpointId, setSeedanceEndpointId] = useState('');
  const [seedanceRegion, setSeedanceRegion] = useState<SeedanceRegion>('ap-southeast');
  const [seedanceConfigError, setSeedanceConfigError] = useState<string | null>(null);

  // Optional Vertex AI Veo 3.1 Lite & fal.ai Cost Guard configuration
  const [gcpLocation, setGcpLocation] = useState<string>('us-central1');
  const [falTier, setFalTier] = useState<'flash_default' | 'standard_50ref'>(
    'flash_default'
  );

  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [confirmingWipeAll, setConfirmingWipeAll] = useState(false);

  const mountedRef = useRef(true);
  const storageModeInitializedRef = useRef(false);
  const seedanceConfigHydratedRef = useRef(false);
  const vertexConfigHydratedRef = useRef(false);
  const falConfigHydratedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hydrateSeedanceConfig = useCallback(
    (devices: DeviceByokEntry[], clouds: ByokConnectionRecord[]) => {
      if (!seedanceConfigHydratedRef.current) {
        const devCfg = devices.find((e) => e.provider === 'seedance')?.providerConfig;
        const cloudCfg = clouds.find(
          (c) => c.provider === 'seedance' && c.is_active
        )?.provider_config;
        const merged = sanitizeByokProviderConfig({
          ...(cloudCfg ?? {}),
          ...(devCfg ?? {}),
        });
        if (merged.variant === 'seedance_pro' || merged.variant === 'seedance_lite') {
          setSeedanceVariant(merged.variant);
        }
        if (merged.endpointId) {
          setSeedanceEndpointId(merged.endpointId);
        }
        if (merged.region === 'ap-southeast' || merged.region === 'cn-beijing') {
          setSeedanceRegion(merged.region);
        }
        if (merged.variant || merged.endpointId || merged.region) {
          seedanceConfigHydratedRef.current = true;
        }
      }

      if (!vertexConfigHydratedRef.current) {
        const devCfg = devices.find((e) => e.provider === 'vertex_veo')?.providerConfig;
        const cloudCfg = clouds.find(
          (c) => c.provider === 'vertex_veo' && c.is_active
        )?.provider_config;
        const merged = sanitizeByokProviderConfig({
          ...(cloudCfg ?? {}),
          ...(devCfg ?? {}),
        });
        if (merged.gcpLocation) {
          setGcpLocation(merged.gcpLocation);
          vertexConfigHydratedRef.current = true;
        }
      }

      if (!falConfigHydratedRef.current) {
        const devCfg = devices.find((e) => e.provider === 'fal_ai')?.providerConfig;
        const cloudCfg = clouds.find(
          (c) => c.provider === 'fal_ai' && c.is_active
        )?.provider_config;
        const merged = sanitizeByokProviderConfig({
          ...(cloudCfg ?? {}),
          ...(devCfg ?? {}),
        });
        const nextTier = merged.falTier ?? merged.tier;
        if (nextTier === 'flash_default' || nextTier === 'standard_50ref') {
          setFalTier(nextTier);
          falConfigHydratedRef.current = true;
        }
      }
    },
    []
  );

  const hydrateVault = useCallback(async () => {
    const initialDeviceEntries = readDeviceByokVault();
    setDeviceEntries(initialDeviceEntries);
    hydrateSeedanceConfig(initialDeviceEntries, []);
    setLoadingHydration(true);
    setServerSyncHint(null);

    try {
      const response = await fetch('/api/maker/byok', {
        method: 'GET',
        cache: 'no-store',
      });

      if (!mountedRef.current) return;

      if (response.status === 401) {
        setCloudEncryptionAvailable(false);
        setCloudConnections([]);
        setServerSyncHint(
          'Device-Only Vault active. Sign in to also sync encrypted keys and health badges across your Maker account.'
        );
        return;
      }

      if (!response.ok) {
        setCloudEncryptionAvailable(false);
        setServerSyncHint(
          'Local Device Vault active. Cloud connection metadata sync is currently offline.'
        );
        return;
      }

      const data = await readJsonSafe<ByokApiGetResponse>(response);
      if (!mountedRef.current) return;

      const canEncrypt = Boolean(data?.cloudEncryptionAvailable);
      setCloudEncryptionAvailable(canEncrypt);
      if (!canEncrypt) {
        setStorageMode('device_only');
      } else if (!storageModeInitializedRef.current) {
        storageModeInitializedRef.current = true;
        setStorageMode('encrypted_cloud');
      }
      const nextClouds = Array.isArray(data?.connections) ? data.connections : [];
      setCloudConnections(nextClouds);
      hydrateSeedanceConfig(initialDeviceEntries, nextClouds);

      if (data?.migration0006Required || data?.schema0006Applied === false) {
        setServerSyncHint(
          isCurator
            ? 'Migration 0006 not applied yet — keys remain safely stored in your local browser Device Vault.'
            : 'Saved locally on this browser. Keys remain safely stored in your local Device Vault.'
        );
      } else if (data?.migration0012Required || data?.schema0012Applied === false) {
        setServerSyncHint(
          'Browser storage active for new engine connections until cloud sync finishes updating.'
        );
      }
    } catch (err) {
      console.warn('[ByokProviderVaultModal] Hydration fallback to local vault:', err);
      if (mountedRef.current) {
        setCloudEncryptionAvailable(false);
        setServerSyncHint(
          'Local Device Vault active. Connection metadata sync unavailable right now.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setLoadingHydration(false);
      }
    }
  }, [hydrateSeedanceConfig, isCurator]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown, true);
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSeedanceConfigError(null);
    setConfirmingWipeAll(false);
    storageModeInitializedRef.current = false;
    seedanceConfigHydratedRef.current = false;
    vertexConfigHydratedRef.current = false;
    falConfigHydratedRef.current = false;
    void hydrateVault();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [hydrateVault, isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const effectiveStorageMode: ByokStorageMode =
    storageMode === 'encrypted_cloud' && cloudEncryptionAvailable
      ? 'encrypted_cloud'
      : 'device_only';

  const buildSeedanceConfig = (): {
    valid: boolean;
    config?: ByokProviderConfig;
    error?: string;
  } => {
    const trimmedEp = seedanceEndpointId.trim();
    if (trimmedEp && !isValidSeedanceEndpointId(trimmedEp)) {
      return {
        valid: false,
        error:
          'Endpoint ID must be 3–96 letters, numbers, dots, underscores, or hyphens (no slashes).',
      };
    }
    const config = sanitizeByokProviderConfig({
      variant: seedanceVariant,
      region: seedanceRegion,
      ...(trimmedEp ? { endpointId: trimmedEp } : {}),
    });
    return { valid: true, config };
  };

  const handleSaveProviderKey = async (descriptor: BifrostProviderCatalogEntry) => {
    if (busyProvider || verifyingProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSeedanceConfigError(null);

    const rawKey = (keyInputs[descriptor.provider] ?? '').trim();
    const validation = validateProviderKeyFormat(descriptor.provider, rawKey);
    if (!validation.valid) {
      setFeedbackError(
        validation.error ?? `Enter a valid API key for ${descriptor.displayName}.`
      );
      return;
    }
    if (effectiveStorageMode === 'encrypted_cloud' && rawKey.length < 8) {
      setFeedbackError(
        `Enter a valid API key for ${descriptor.displayName} (minimum 8 characters for Encrypted Cloud Sync).`
      );
      return;
    }

    let providerConfig: ByokProviderConfig | undefined;
    if (descriptor.provider === 'seedance') {
      const cfgResult = buildSeedanceConfig();
      if (!cfgResult.valid) {
        setSeedanceConfigError(cfgResult.error ?? 'Invalid Seedance Endpoint ID.');
        return;
      }
      providerConfig = cfgResult.config;
    } else if (descriptor.provider === 'vertex_veo') {
      const projectId = extractGcpProjectId(rawKey);
      providerConfig = sanitizeByokProviderConfig({
        gcpLocation: gcpLocation || 'us-central1',
        ...(projectId ? { gcpProjectId: projectId } : {}),
      });
    } else if (descriptor.provider === 'fal_ai') {
      providerConfig = sanitizeByokProviderConfig({
        falTier,
        tier: falTier,
      });
    }

    setBusyProvider(descriptor.provider);
    const keyHint = maskApiKeyHint(rawKey);

    try {
      const updatedDeviceVault = saveDeviceByokKey(
        descriptor.provider,
        rawKey,
        sessionOnly,
        providerConfig ? { providerConfig } : undefined
      );
      setDeviceEntries(updatedDeviceVault);

      // Security invariant: NEVER include plaintext apiKey when storage_mode === 'device_only'
      const metadataPayload =
        effectiveStorageMode === 'encrypted_cloud'
          ? {
              provider: descriptor.provider,
              storage_mode: 'encrypted_cloud' as const,
              storageMode: 'encrypted_cloud' as const,
              key_hint: keyHint,
              keyHint,
              apiKey: rawKey,
              ...(providerConfig ? { providerConfig } : {}),
            }
          : {
              provider: descriptor.provider,
              storage_mode: 'device_only' as const,
              storageMode: 'device_only' as const,
              key_hint: keyHint,
              keyHint,
              ...(providerConfig ? { providerConfig } : {}),
            };

      const response = await fetch('/api/maker/byok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(metadataPayload),
      });

      const data = await readJsonSafe<ByokApiMutationResponse>(response);

      const usedLocalFallback = Boolean(
        data?.migration0012Required ||
          data?.migration0006Required ||
          data?.fallbackMode === 'device_only' ||
          data?.persistedToServer === false
      );

      if (response.ok && data?.connection && !usedLocalFallback) {
        setCloudConnections((prev) => {
          const rest = prev.filter((c) => c.provider !== descriptor.provider);
          return [...rest, data.connection as ByokConnectionRecord];
        });
      } else if (
        response.status !== 401 &&
        response.status !== 404 &&
        response.status !== 503 &&
        !response.ok &&
        effectiveStorageMode === 'encrypted_cloud'
      ) {
        setFeedbackError(
          data?.error ??
            `Saved locally, though encrypted cloud sync returned ${response.status}.`
        );
      }

      setKeyInputs((prev) => ({ ...prev, [descriptor.provider]: '' }));
      setRevealedMap((prev) => ({ ...prev, [descriptor.provider]: false }));
      setVerifyFeedbackMap((prev) => {
        const next = { ...prev };
        delete next[descriptor.provider];
        return next;
      });

      if (usedLocalFallback) {
        setFeedbackSuccess(
          `${descriptor.displayName} saved securely in this browser (${keyHint}).`
        );
      } else if (effectiveStorageMode === 'encrypted_cloud') {
        setFeedbackSuccess(
          `${descriptor.displayName} connected (${keyHint}) with encrypted cloud sync.`
        );
      } else {
        setFeedbackSuccess(
          `${descriptor.displayName} saved in ${
            sessionOnly ? 'Session-Only Memory' : 'Device-Only Vault'
          } (${keyHint}).`
        );
      }
      dispatchByokUpdatedEvent();
      onVaultChanged?.();
    } catch (err) {
      console.warn('[ByokProviderVaultModal] Cloud sync warning on save:', err);
      setKeyInputs((prev) => ({ ...prev, [descriptor.provider]: '' }));
      setFeedbackSuccess(
        `${descriptor.displayName} saved locally (${keyHint}). Cloud metadata sync skipped.`
      );
      dispatchByokUpdatedEvent();
      onVaultChanged?.();
    } finally {
      if (mountedRef.current) {
        setBusyProvider(null);
      }
    }
  };

  const handleSaveSeedanceConfigOnly = async (
    deviceEntry: DeviceByokEntry | null,
    cloudEntry: ByokConnectionRecord | null
  ) => {
    if (busyProvider || verifyingProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSeedanceConfigError(null);

    const cfgResult = buildSeedanceConfig();
    if (!cfgResult.valid || !cfgResult.config) {
      setSeedanceConfigError(cfgResult.error ?? 'Invalid Seedance Endpoint ID.');
      return;
    }

    if (!deviceEntry && !cloudEntry) {
      setFeedbackSuccess(
        'Seedance defaults staged. Paste your BytePlus ModelArk API key and tap Save Key.'
      );
      return;
    }

    setBusyProvider('seedance');
    try {
      if (deviceEntry) {
        const updated = updateDeviceByokMeta('seedance', {
          providerConfig: cfgResult.config,
        });
        setDeviceEntries(updated);
      }

      if (
        effectiveStorageMode === 'encrypted_cloud' &&
        deviceEntry?.apiKey?.trim()
      ) {
        const keyHint = maskApiKeyHint(deviceEntry.apiKey);
        const response = await fetch('/api/maker/byok', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'seedance',
            storage_mode: 'encrypted_cloud',
            storageMode: 'encrypted_cloud',
            key_hint: keyHint,
            keyHint,
            apiKey: deviceEntry.apiKey,
            providerConfig: cfgResult.config,
          }),
        });
        const data = await readJsonSafe<ByokApiMutationResponse>(response);
        if (
          response.ok &&
          data?.connection &&
          !data.migration0012Required &&
          data.fallbackMode !== 'device_only'
        ) {
          setCloudConnections((prev) => {
            const rest = prev.filter((c) => c.provider !== 'seedance');
            return [...rest, data.connection as ByokConnectionRecord];
          });
        }
      }

      setFeedbackSuccess(
        deviceEntry
          ? 'Saved Seedance model tier, endpoint, and region settings.'
          : 'Seedance settings staged for Verify Key. Re-enter your key above to update cloud config.'
      );
      onVaultChanged?.();
    } catch (err) {
      console.warn('[ByokProviderVaultModal] Failed saving Seedance config:', err);
      setFeedbackError('Unable to save Seedance configuration right now.');
    } finally {
      if (mountedRef.current) {
        setBusyProvider(null);
      }
    }
  };

  const handleSaveProviderConfigOnly = async (
    provider: 'vertex_veo' | 'fal_ai',
    deviceEntry: DeviceByokEntry | null,
    cloudEntry: ByokConnectionRecord | null
  ) => {
    if (busyProvider || verifyingProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);

    const providerConfig: ByokProviderConfig =
      provider === 'vertex_veo'
        ? sanitizeByokProviderConfig({
            ...(cloudEntry?.provider_config ?? {}),
            ...(deviceEntry?.providerConfig ?? {}),
            gcpLocation: gcpLocation || 'us-central1',
          })
        : sanitizeByokProviderConfig({
            ...(cloudEntry?.provider_config ?? {}),
            ...(deviceEntry?.providerConfig ?? {}),
            falTier,
            tier: falTier,
          });

    if (!deviceEntry && !cloudEntry) {
      setFeedbackSuccess(
        provider === 'vertex_veo'
          ? 'Vertex AI region staged. Paste your GCP Service Account JSON and tap Save Key.'
          : 'fal.ai cost guard staged. Paste your fal.ai API key and tap Save Key.'
      );
      return;
    }

    setBusyProvider(provider);
    try {
      if (deviceEntry) {
        const updated = updateDeviceByokMeta(provider, { providerConfig });
        setDeviceEntries(updated);
      }

      if (
        effectiveStorageMode === 'encrypted_cloud' &&
        deviceEntry?.apiKey?.trim()
      ) {
        const keyHint = maskApiKeyHint(deviceEntry.apiKey);
        const response = await fetch('/api/maker/byok', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider,
            storage_mode: 'encrypted_cloud',
            storageMode: 'encrypted_cloud',
            key_hint: keyHint,
            keyHint,
            apiKey: deviceEntry.apiKey,
            providerConfig,
          }),
        });
        const data = await readJsonSafe<ByokApiMutationResponse>(response);
        if (
          response.ok &&
          data?.connection &&
          !data.migration0012Required &&
          data.fallbackMode !== 'device_only'
        ) {
          setCloudConnections((prev) => {
            const rest = prev.filter((c) => c.provider !== provider);
            return [...rest, data.connection as ByokConnectionRecord];
          });
        }
      }

      setFeedbackSuccess(
        provider === 'vertex_veo'
          ? `Saved Vertex AI region (${gcpLocation || 'us-central1'}).`
          : falTier === 'flash_default'
            ? 'fal.ai cost guard set to Flash Default.'
            : 'fal.ai tier set to Standard 50-Ref.'
      );
      onVaultChanged?.();
    } catch (err) {
      console.warn('[ByokProviderVaultModal] Failed saving provider config:', err);
      setFeedbackError('Unable to save provider settings right now.');
    } finally {
      if (mountedRef.current) {
        setBusyProvider(null);
      }
    }
  };

  const handleVerifyProviderKey = async (descriptor: BifrostProviderCatalogEntry) => {
    if (busyProvider || verifyingProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSeedanceConfigError(null);

    const draftKey = (keyInputs[descriptor.provider] ?? '').trim();
    const deviceEntry =
      deviceEntries.find((e) => e.provider === descriptor.provider) ?? null;
    const cloudEntry =
      cloudConnections.find(
        (c) => c.provider === descriptor.provider && c.is_active
      ) ?? null;

    if (draftKey.length > 0) {
      const validation = validateProviderKeyFormat(descriptor.provider, draftKey);
      if (!validation.valid) {
        setFeedbackError(
          validation.error ?? `Enter a valid API key for ${descriptor.displayName}.`
        );
        return;
      }
    } else if (!deviceEntry?.apiKey?.trim() && !cloudEntry) {
      setFeedbackError(
        `Paste or save an API key for ${descriptor.displayName} before verifying.`
      );
      return;
    }

    let providerConfig: ByokProviderConfig | undefined;
    if (descriptor.provider === 'seedance') {
      const cfgResult = buildSeedanceConfig();
      if (!cfgResult.valid) {
        setSeedanceConfigError(cfgResult.error ?? 'Invalid Seedance Endpoint ID.');
        return;
      }
      providerConfig = cfgResult.config;
    } else if (descriptor.provider === 'vertex_veo') {
      const projectId =
        draftKey.length > 0
          ? extractGcpProjectId(draftKey)
          : deviceEntry?.providerConfig?.gcpProjectId ??
            cloudEntry?.provider_config?.gcpProjectId;
      providerConfig = sanitizeByokProviderConfig({
        gcpLocation: gcpLocation || 'us-central1',
        ...(projectId ? { gcpProjectId: projectId } : {}),
      });
    } else if (descriptor.provider === 'fal_ai') {
      providerConfig = sanitizeByokProviderConfig({
        falTier,
        tier: falTier,
      });
    }

    setVerifyingProvider(descriptor.provider);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const payload: {
        provider: ByokProviderSlug;
        rawKey?: string;
        useStoredCloudKey?: boolean;
        providerConfig?: ByokProviderConfig;
      } = {
        provider: descriptor.provider,
        ...(providerConfig ? { providerConfig } : {}),
      };

      if (draftKey.length > 0) {
        payload.rawKey = draftKey;
      } else if (deviceEntry?.apiKey?.trim()) {
        headers['x-ff-byok-provider'] = descriptor.provider;
        headers['x-ff-byok-key'] = deviceEntry.apiKey.trim();
      } else {
        payload.useStoredCloudKey = true;
      }

      const response = await fetch('/api/maker/byok/verify', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });

      const data = await readJsonSafe<
        Partial<BifrostKeyVerifyResult> & { error?: string }
      >(response);

      if (!mountedRef.current) return;

      const status: BifrostHealthStatus =
        data?.status === 'verified' ||
        data?.status === 'invalid_key' ||
        data?.status === 'quota_exceeded' ||
        data?.status === 'unreachable'
          ? data.status
          : response.ok && data?.ok
            ? 'verified'
            : response.status === 401 || response.status === 403
              ? 'invalid_key'
              : response.status === 402 || response.status === 429
                ? 'quota_exceeded'
                : 'unreachable';

      const latencyMs =
        typeof data?.latencyMs === 'number' && Number.isFinite(data.latencyMs)
          ? Math.max(0, Math.round(data.latencyMs))
          : 0;
      const unlockedEngines = Array.isArray(data?.unlockedEngines)
        ? data.unlockedEngines
        : descriptor.unlocksEngines;
      const message =
        data?.message?.trim() ||
        data?.error?.trim() ||
        (status === 'verified'
          ? `${descriptor.displayName} key verified.`
          : `Unable to verify ${descriptor.displayName} key.`);
      const verifiedAt =
        typeof data?.verifiedAt === 'string' && data.verifiedAt.trim()
          ? data.verifiedAt
          : new Date().toISOString();

      setVerifyFeedbackMap((prev) => ({
        ...prev,
        [descriptor.provider]: {
          status,
          latencyMs,
          message,
          unlockedEngines,
          verifiedAt,
        },
      }));

      // Only persist health meta onto existing stored keys (never silently save draft keys)
      if (draftKey.length === 0 && deviceEntry) {
        const updatedVault = updateDeviceByokMeta(descriptor.provider, {
          lastHealthStatus: status,
          lastLatencyMs: latencyMs,
          lastVerifiedAt: verifiedAt,
          ...(providerConfig ? { providerConfig } : {}),
        });
        setDeviceEntries(updatedVault);
      }

      if (draftKey.length === 0 && cloudEntry) {
        setCloudConnections((prev) =>
          prev.map((conn) =>
            conn.provider === descriptor.provider
              ? {
                  ...conn,
                  last_health_status: status,
                  last_latency_ms: latencyMs,
                  last_verified_at: verifiedAt,
                }
              : conn
          )
        );
      }

      if (status === 'verified') {
        setFeedbackSuccess(
          `${descriptor.displayName} verified (${latencyMs}ms).`
        );
      } else {
        setFeedbackError(message);
      }
      onVaultChanged?.();
    } catch (err) {
      console.warn('[ByokProviderVaultModal] Verify request failed:', err);
      if (!mountedRef.current) return;
      const fallbackMessage =
        'Could not reach verification endpoint. Check your connection and try again.';
      setVerifyFeedbackMap((prev) => ({
        ...prev,
        [descriptor.provider]: {
          status: 'unreachable',
          latencyMs: 0,
          message: fallbackMessage,
          unlockedEngines: descriptor.unlocksEngines,
        },
      }));
      setFeedbackError(fallbackMessage);
    } finally {
      if (mountedRef.current) {
        setVerifyingProvider(null);
      }
    }
  };

  const handleDisconnectProvider = async (descriptor: BifrostProviderCatalogEntry) => {
    if (busyProvider || verifyingProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setBusyProvider(descriptor.provider);

    try {
      const remaining = removeDeviceByokKey(descriptor.provider);
      setDeviceEntries(remaining);
      setKeyInputs((prev) => ({ ...prev, [descriptor.provider]: '' }));
      setVerifyFeedbackMap((prev) => {
        const next = { ...prev };
        delete next[descriptor.provider];
        return next;
      });

      const query = new URLSearchParams({ provider: descriptor.provider });
      const response = await fetch(`/api/maker/byok?${query.toString()}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: descriptor.provider }),
      });

      if (response.ok || response.status === 401 || response.status === 404) {
        setCloudConnections((prev) =>
          prev.filter((c) => c.provider !== descriptor.provider)
        );
      }

      setFeedbackSuccess(
        `Disconnected & wiped ${descriptor.displayName} key from this browser.`
      );
      dispatchByokUpdatedEvent();
      onVaultChanged?.();
    } catch (err) {
      console.warn('[ByokProviderVaultModal] Cloud disconnect warning:', err);
      setCloudConnections((prev) =>
        prev.filter((c) => c.provider !== descriptor.provider)
      );
      setFeedbackSuccess(
        `Wiped ${descriptor.displayName} key from local browser storage.`
      );
      dispatchByokUpdatedEvent();
      onVaultChanged?.();
    } finally {
      if (mountedRef.current) {
        setBusyProvider(null);
      }
    }
  };

  const handleWipeBrowserOnly = () => {
    if (busyProvider || verifyingProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setConfirmingWipeAll(false);

    for (const provider of BIFROST_BYOK_PROVIDERS) {
      removeDeviceByokKey(provider);
    }
    setDeviceEntries([]);
    setKeyInputs({});
    setVerifyFeedbackMap({});
    setFeedbackSuccess(
      cloudConnections.some((c) => c.is_active)
        ? 'Cleared all local keys from this browser only. Encrypted cloud keys remain intact.'
        : 'Cleared all local BYOK keys from this browser.'
    );
    dispatchByokUpdatedEvent();
    onVaultChanged?.();
  };

  const handleWipeDeviceAndCloud = async () => {
    if (busyProvider || verifyingProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setConfirmingWipeAll(false);
    setBusyProvider('all');

    try {
      for (const provider of BIFROST_BYOK_PROVIDERS) {
        removeDeviceByokKey(provider);
      }
      setDeviceEntries([]);
      setKeyInputs({});
      setVerifyFeedbackMap({});

      await Promise.allSettled(
        BIFROST_BYOK_PROVIDERS.map((provider) =>
          fetch(`/api/maker/byok?provider=${encodeURIComponent(provider)}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider }),
          })
        )
      );

      setCloudConnections([]);
      setFeedbackSuccess('All BYOK API keys wiped from this browser and encrypted cloud.');
      dispatchByokUpdatedEvent();
      onVaultChanged?.();
    } catch (err) {
      console.warn('[ByokProviderVaultModal] Wipe all warning:', err);
      setFeedbackSuccess('Local BYOK keys cleared from this device.');
      dispatchByokUpdatedEvent();
      onVaultChanged?.();
    } finally {
      if (mountedRef.current) {
        setBusyProvider(null);
      }
    }
  };

  const unsyncedDeviceEntries = cloudEncryptionAvailable
    ? deviceEntries.filter(
        (entry) =>
          !entry.sessionOnly &&
          !cloudConnections.some(
            (conn) =>
              conn.provider === entry.provider &&
              conn.storage_mode === 'encrypted_cloud' &&
              conn.is_active
          )
      )
    : [];

  const handleSyncDeviceKeysToCloud = async () => {
    if (
      busyProvider ||
      verifyingProvider ||
      !cloudEncryptionAvailable ||
      unsyncedDeviceEntries.length === 0
    ) {
      return;
    }
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setBusyProvider('all');

    let syncedCount = 0;
    let firstError: string | null = null;
    const syncedRecords: ByokConnectionRecord[] = [];

    try {
      for (const entry of unsyncedDeviceEntries) {
        const keyHint = maskApiKeyHint(entry.apiKey);
        const providerConfig =
          entry.provider === 'seedance'
            ? entry.providerConfig ?? buildSeedanceConfig().config
            : entry.providerConfig;
        try {
          const response = await fetch('/api/maker/byok', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              provider: entry.provider,
              storage_mode: 'encrypted_cloud',
              storageMode: 'encrypted_cloud',
              key_hint: keyHint,
              keyHint,
              apiKey: entry.apiKey,
              ...(providerConfig ? { providerConfig } : {}),
            }),
          });
          const data = await readJsonSafe<ByokApiMutationResponse>(response);
          if (
            response.ok &&
            data?.connection &&
            !data.migration0012Required &&
            data.fallbackMode !== 'device_only'
          ) {
            syncedCount += 1;
            syncedRecords.push(data.connection);
          } else if (data?.migration0012Required || data?.fallbackMode === 'device_only') {
            if (!firstError) {
              firstError = `Keeping ${entry.provider} securely on this device until cloud sync is ready.`;
            }
          } else if (!firstError) {
            firstError =
              data?.error ?? `Cloud sync returned ${response.status} for ${entry.provider}.`;
          }
        } catch (err) {
          console.warn('[ByokProviderVaultModal] Device-to-cloud sync error:', err);
          if (!firstError) {
            firstError = `Unable to reach server while syncing ${entry.provider}.`;
          }
        }
      }

      if (syncedRecords.length > 0) {
        setCloudConnections((prev) => {
          const next = new Map<ByokProviderSlug, ByokConnectionRecord>();
          for (const item of prev) next.set(item.provider, item);
          for (const rec of syncedRecords) next.set(rec.provider, rec);
          return Array.from(next.values());
        });
        dispatchByokUpdatedEvent();
        onVaultChanged?.();
      }

      if (syncedCount > 0) {
        setFeedbackSuccess(
          `Synced ${syncedCount} device ${syncedCount === 1 ? 'key' : 'keys'} to encrypted cloud storage for Desktop & Phone.`
        );
      }
      if (firstError) {
        setFeedbackError(firstError);
      }
    } finally {
      if (mountedRef.current) {
        setBusyProvider(null);
      }
    }
  };

  const catalogConnectedCount = BIFROST_PROVIDER_CATALOG.filter((item) => {
    const hasDevice = deviceEntries.some((d) => d.provider === item.provider);
    const hasCloud = cloudConnections.some(
      (c) => c.provider === item.provider && c.is_active
    );
    return hasDevice || hasCloud;
  }).length;

  const totalConnectedAcrossAllProviders = BIFROST_BYOK_PROVIDERS.filter((slug) => {
    const hasDevice = deviceEntries.some((d) => d.provider === slug);
    const hasCloud = cloudConnections.some(
      (c) => c.provider === slug && c.is_active
    );
    return hasDevice || hasCloud;
  }).length;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close Bifrost (API Keys)"
        onClick={onClose}
        className="fixed inset-0 bg-[#191817]/45 backdrop-blur-[2px] cursor-default"
      />

      {/* Modal Surface */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="byok-vault-modal-title"
        className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] shadow-2xl"
      >
        {/* Header */}
        <header className="flex items-start justify-between gap-3 border-b border-[#E2DFD7] bg-[#FFFFFF] px-5 py-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Zero-Markup BYOK</span>
              </span>
              <span className="text-[11px] font-semibold tabular-nums text-[#57534E]">
                {catalogConnectedCount} / {BIFROST_PROVIDER_CATALOG.length} Connected
              </span>
              {loadingHydration && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-[#57534E]"
                  aria-hidden="true"
                />
              )}
            </div>
            <h2
              id="byok-vault-modal-title"
              className="font-serif text-xl font-medium text-[#191817]"
            >
              Bifrost (API Keys)
            </h2>
            <p className="text-xs text-[#57534E] leading-relaxed">
              Manage Cost-Saver Hubs, free Odin Brain keys, and studio engines with live verification, zero-markup billing, and optional encrypted Cloud sync.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Bifrost (API Keys)"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Storage Mode Selector */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                Key Storage Mode
              </span>
              {totalConnectedAcrossAllProviders > 0 && !confirmingWipeAll && (
                <button
                  type="button"
                  disabled={busyProvider !== null || verifyingProvider !== null}
                  onClick={() => setConfirmingWipeAll(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8] disabled:opacity-50 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Wipe Keys...</span>
                </button>
              )}
            </div>

            {totalConnectedAcrossAllProviders > 0 && confirmingWipeAll && (
              <div
                role="alert"
                className="rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3 space-y-2.5"
              >
                <p className="text-xs font-semibold text-[#191817]">
                  Choose how to wipe your saved API keys (covers all{' '}
                  {BIFROST_BYOK_PROVIDERS.length} provider slots):
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyProvider !== null || verifyingProvider !== null}
                    onClick={handleWipeBrowserOnly}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                  >
                    <HardDrive className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                    <span>Wipe This Browser Only</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyProvider !== null || verifyingProvider !== null}
                    onClick={() => void handleWipeDeviceAndCloud()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/40 bg-[#FBF1EE] px-3.5 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8] disabled:opacity-50 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Wipe Device &amp; Cloud Keys</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyProvider !== null || verifyingProvider !== null}
                    onClick={() => setConfirmingWipeAll(false)}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#57534E] hover:text-[#191817] transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setStorageMode('device_only')}
                aria-pressed={effectiveStorageMode === 'device_only'}
                className={`flex min-h-[44px] min-w-0 items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                  effectiveStorageMode === 'device_only'
                    ? 'border-[#191817] bg-[#F6F4EF]'
                    : 'border-[#E2DFD7] bg-[#FFFFFF] hover:bg-[#F6F4EF]/60'
                }`}
              >
                <HardDrive
                  className="h-4 w-4 shrink-0 text-[#3B6E5C] mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-[#191817]">
                    Device-Only Vault
                  </p>
                  <p className="text-[11px] text-[#57534E] leading-relaxed">
                    Stays in this browser only. Other devices won&apos;t stream previews until synced.
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={!cloudEncryptionAvailable}
                onClick={() => {
                  if (cloudEncryptionAvailable) {
                    storageModeInitializedRef.current = true;
                    setStorageMode('encrypted_cloud');
                  }
                }}
                aria-pressed={effectiveStorageMode === 'encrypted_cloud'}
                className={`flex min-h-[44px] min-w-0 items-start gap-2.5 rounded-xl border p-3 text-left transition-colors disabled:opacity-55 disabled:cursor-not-allowed ${
                  effectiveStorageMode === 'encrypted_cloud'
                    ? 'border-[#191817] bg-[#F6F4EF]'
                    : 'border-[#E2DFD7] bg-[#FFFFFF] hover:bg-[#F6F4EF]/60'
                }`}
              >
                <Lock
                  className="h-4 w-4 shrink-0 text-[#3B6E5C] mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-[#191817]">
                    Encrypted Cloud Sync (Recommended)
                  </p>
                  <p className="text-[11px] text-[#57534E] leading-relaxed">
                    {cloudEncryptionAvailable
                      ? 'AES-256-GCM server envelope so renders & previews work on Desktop and Phone.'
                      : 'Unavailable unless server encryption secret is configured.'}
                  </p>
                </div>
              </button>
            </div>

            {unsyncedDeviceEntries.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/70 px-3 py-2.5">
                <p className="min-w-0 text-[11px] font-medium text-[#3B6E5C]">
                  {unsyncedDeviceEntries.length}{' '}
                  {unsyncedDeviceEntries.length === 1 ? 'key is' : 'keys are'} saved only on this device. Sync to access on Phone &amp; Desktop.
                </p>
                <button
                  type="button"
                  disabled={busyProvider !== null || verifyingProvider !== null}
                  onClick={() => void handleSyncDeviceKeysToCloud()}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#3B6E5C] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {busyProvider === 'all' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Sync Device Keys to Cloud Now</span>
                </button>
              </div>
            )}

            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-xs text-[#191817]">
              <input
                type="checkbox"
                checked={sessionOnly}
                onChange={(e) => setSessionOnly(e.target.checked)}
                className="h-4 w-4 accent-[#191817]"
              />
              <span>
                <span className="font-semibold">Session-Only Memory</span>{' '}
                <span className="text-[#57534E]">
                  (automatically forgets keys when this browser tab closes)
                </span>
              </span>
            </label>

            {serverSyncHint && (
              <p className="text-[11px] text-[#57534E] leading-relaxed">
                {serverSyncHint}
              </p>
            )}
          </section>

          {/* Status Feedback */}
          {feedbackError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3 text-xs text-[#A63A22]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{feedbackError}</span>
            </div>
          )}

          {feedbackSuccess && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3 text-xs text-[#3B6E5C]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{feedbackSuccess}</span>
            </div>
          )}

          {/* Provider Key Cards */}
          <div className="space-y-3 min-w-0">
            {BIFROST_PROVIDER_CATALOG.map((descriptor) => {
              const deviceEntry =
                deviceEntries.find((e) => e.provider === descriptor.provider) ?? null;
              const cloudEntry =
                cloudConnections.find(
                  (c) => c.provider === descriptor.provider && c.is_active
                ) ?? null;

              const connectedHint =
                deviceEntry?.keyHint || cloudEntry?.key_hint || null;
              const isConnected = Boolean(connectedHint);
              const inputValue = keyInputs[descriptor.provider] ?? '';
              const isRevealed = Boolean(revealedMap[descriptor.provider]);
              const isBusy =
                busyProvider === descriptor.provider || busyProvider === 'all';
              const isVerifying = verifyingProvider === descriptor.provider;

              const liveVerify = verifyFeedbackMap[descriptor.provider] ?? null;
              const effectiveHealthStatus: BifrostHealthStatus | null =
                liveVerify?.status ??
                deviceEntry?.lastHealthStatus ??
                cloudEntry?.last_health_status ??
                null;
              const effectiveLatencyMs: number | null =
                liveVerify?.latencyMs ??
                deviceEntry?.lastLatencyMs ??
                cloudEntry?.last_latency_ms ??
                null;
              const healthBadge = effectiveHealthStatus
                ? getHealthBadgeMeta(effectiveHealthStatus, effectiveLatencyMs)
                : null;
              const unlockedEnginesList =
                liveVerify?.unlockedEngines && liveVerify.unlockedEngines.length > 0
                  ? liveVerify.unlockedEngines
                  : descriptor.unlocksEngines;
              const canVerify =
                inputValue.trim().length > 0 ||
                Boolean(deviceEntry?.apiKey?.trim()) ||
                Boolean(cloudEntry);

              return (
                <article
                  key={descriptor.provider}
                  className={`rounded-2xl border bg-[#FFFFFF] p-4 space-y-3 transition-colors min-w-0 ${
                    isConnected ? 'border-[#3B6E5C]/40' : 'border-[#E2DFD7]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-serif text-base font-medium text-[#191817]">
                          {descriptor.displayName}
                        </h3>
                        {descriptor.isHub && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            <span>1-Key Hub</span>
                          </span>
                        )}
                        {isConnected && connectedHint && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                            <KeyRound className="h-3 w-3" aria-hidden="true" />
                            <span>Connected · {connectedHint}</span>
                            {deviceEntry?.sessionOnly && <span>· Session</span>}
                          </span>
                        )}
                        {healthBadge && (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${healthBadge.className}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                effectiveHealthStatus === 'verified'
                                  ? 'bg-[#3B6E5C]'
                                  : 'bg-[#C84B31]'
                              }`}
                              aria-hidden="true"
                            />
                            <span>{healthBadge.label}</span>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#57534E] leading-relaxed">
                        {descriptor.roleSummary}
                      </p>
                      {unlockedEnginesList.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[11px] font-medium text-[#57534E]">
                            Unlocks:
                          </span>
                          {unlockedEnginesList.map((slug) => (
                            <span
                              key={slug}
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                isConnected
                                  ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                                  : 'bg-[#ECE9E1] text-[#57534E]'
                              }`}
                            >
                              {getEngineShortLabel(slug)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <a
                      href={descriptor.keyPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      <span>Get Key</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  {descriptor.provider === 'runware' && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/70 px-3 py-2 text-[11px] leading-relaxed text-[#3B6E5C]">
                      <span className="font-semibold">$0/mo · Non-expiring credits</span>
                      <span>· ~$0.035–$0.10/s Seedance Flash &amp; Kling Drafts</span>
                    </div>
                  )}

                  {descriptor.provider === 'groq' && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/70 px-3 py-2 text-[11px] leading-relaxed text-[#3B6E5C]">
                      <span className="font-semibold">$0 text Counsel</span>
                      <span>· Groq &amp; OpenRouter free Odin Brain keeps video credits focused on pixels.</span>
                    </div>
                  )}

                  {descriptor.provider === 'vertex_veo' && (
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                            $0.03–$0.05/s silent HD
                          </span>
                          <span className="text-[11px] font-medium text-[#57534E]">
                            Vertex AI Region
                          </span>
                        </div>
                        {isConnected && (
                          <button
                            type="button"
                            disabled={isBusy || isVerifying}
                            onClick={() =>
                              void handleSaveProviderConfigOnly(
                                'vertex_veo',
                                deviceEntry,
                                cloudEntry
                              )
                            }
                            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                          >
                            Save Region
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end min-w-0">
                        <div className="space-y-1 min-w-0">
                          <label
                            htmlFor="vault-vertex-location"
                            className="block text-[11px] font-semibold text-[#57534E]"
                          >
                            GCP Location (Optional)
                          </label>
                          <select
                            id="vault-vertex-location"
                            value={gcpLocation}
                            onChange={(e) => setGcpLocation(e.target.value)}
                            className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                          >
                            {VERTEX_GCP_LOCATION_OPTIONS.map((loc) => (
                              <option key={loc} value={loc}>
                                {loc}
                              </option>
                            ))}
                          </select>
                        </div>
                        <p className="text-[11px] text-[#57534E] leading-relaxed">
                          Paste your full GCP Service Account JSON below. Private key characters are never displayed after saving.
                        </p>
                      </div>
                    </div>
                  )}

                  {descriptor.provider === 'fal_ai' && (
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {falTier === 'flash_default'
                              ? 'Flash-default cost guard active'
                              : 'Standard 50-Ref mode selected'}
                          </span>
                        </span>
                        {isConnected && (
                          <button
                            type="button"
                            disabled={isBusy || isVerifying}
                            onClick={() =>
                              void handleSaveProviderConfigOnly(
                                'fal_ai',
                                deviceEntry,
                                cloudEntry
                              )
                            }
                            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                          >
                            Save Guard
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                        <button
                          type="button"
                          aria-pressed={falTier === 'flash_default'}
                          onClick={() => setFalTier('flash_default')}
                          className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors ${
                            falTier === 'flash_default'
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:text-[#191817]'
                          }`}
                        >
                          Flash Default (Low Cost)
                        </button>
                        <button
                          type="button"
                          aria-pressed={falTier === 'standard_50ref'}
                          onClick={() => setFalTier('standard_50ref')}
                          className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors ${
                            falTier === 'standard_50ref'
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:text-[#191817]'
                          }`}
                        >
                          Standard 50-Ref
                        </button>
                      </div>
                    </div>
                  )}

                  {descriptor.provider === 'gemini_veo' && (
                    <p className="flex items-start gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-[11px] leading-relaxed text-[#57534E]">
                      <Info
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                        aria-hidden="true"
                      />
                      <span>
                        Google AI Studio accepts both{' '}
                        <strong className="font-semibold text-[#191817]">AQ.</strong> and{' '}
                        <strong className="font-semibold text-[#191817]">AIza</strong> auth keys.
                        API-rendered videos expire after 48 hours and can be previewed &amp;
                        downloaded as .mp4 directly from the Take Bin.
                      </span>
                    </p>
                  )}

                  {descriptor.provider === 'seedance' && (
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Seedance Direct Options (Optional)
                        </span>
                        {isConnected && (
                          <button
                            type="button"
                            disabled={isBusy || isVerifying}
                            onClick={() =>
                              void handleSaveSeedanceConfigOnly(deviceEntry, cloudEntry)
                            }
                            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                          >
                            Save Config
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
                        <div className="space-y-1 min-w-0">
                          <label
                            htmlFor="vault-seedance-variant"
                            className="block text-[11px] font-semibold text-[#57534E]"
                          >
                            Model Tier
                          </label>
                          <select
                            id="vault-seedance-variant"
                            value={seedanceVariant}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'seedance_pro' || val === 'seedance_lite') {
                                setSeedanceVariant(val);
                              }
                            }}
                            className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                          >
                            <option value="seedance_lite">Seedance Lite</option>
                            <option value="seedance_pro">Seedance Pro</option>
                          </select>
                        </div>

                        <div className="space-y-1 min-w-0">
                          <label
                            htmlFor="vault-seedance-endpoint"
                            className="block text-[11px] font-semibold text-[#57534E]"
                          >
                            Endpoint ID (Optional)
                          </label>
                          <input
                            id="vault-seedance-endpoint"
                            type="text"
                            value={seedanceEndpointId}
                            onChange={(e) => {
                              setSeedanceEndpointId(e.target.value);
                              if (seedanceConfigError) setSeedanceConfigError(null);
                            }}
                            placeholder="ep-202506..."
                            autoComplete="off"
                            spellCheck={false}
                            className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1 min-w-0">
                          <label
                            htmlFor="vault-seedance-region"
                            className="block text-[11px] font-semibold text-[#57534E]"
                          >
                            Region
                          </label>
                          <select
                            id="vault-seedance-region"
                            value={seedanceRegion}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'ap-southeast' || val === 'cn-beijing') {
                                setSeedanceRegion(val);
                              }
                            }}
                            className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                          >
                            <option value="ap-southeast">ap-southeast</option>
                            <option value="cn-beijing">cn-beijing</option>
                          </select>
                        </div>
                      </div>
                      {seedanceConfigError && (
                        <p className="text-[11px] font-medium text-[#A63A22]">
                          {seedanceConfigError}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-col gap-2 min-w-0">
                    {descriptor.provider === 'vertex_veo' ? (
                      <div className="space-y-1.5 min-w-0">
                        <textarea
                          rows={4}
                          value={inputValue}
                          onChange={(e) =>
                            setKeyInputs((prev) => ({
                              ...prev,
                              [descriptor.provider]: e.target.value,
                            }))
                          }
                          autoComplete="off"
                          spellCheck={false}
                          aria-label={`${descriptor.displayName} Service Account JSON`}
                          placeholder={
                            isConnected
                              ? `Paste new Service Account JSON to rotate (${connectedHint ?? 'connected'})`
                              : descriptor.keyPlaceholder
                          }
                          className="min-h-[96px] w-full resize-y rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-2.5 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                        />
                        {inputValue.trim().length > 0 && (
                          <p className="text-[11px] font-medium text-[#57534E]">
                            Preview hint: {maskApiKeyHint(inputValue)}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="relative flex-1 min-w-0">
                        <input
                          type={isRevealed ? 'text' : 'password'}
                          value={inputValue}
                          onChange={(e) =>
                            setKeyInputs((prev) => ({
                              ...prev,
                              [descriptor.provider]: e.target.value,
                            }))
                          }
                          autoComplete="off"
                          spellCheck={false}
                          aria-label={`${descriptor.displayName} API Key`}
                          placeholder={
                            isConnected
                              ? `Paste new key to rotate (${connectedHint ?? 'connected'})`
                              : descriptor.provider === 'gemini_veo'
                                ? descriptor.keyPlaceholder
                                : `Paste API key (${descriptor.keyPlaceholder})`
                          }
                          className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-3 pr-12 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedMap((prev) => ({
                              ...prev,
                              [descriptor.provider]: !isRevealed,
                            }))
                          }
                          aria-label={
                            isRevealed
                              ? `Hide ${descriptor.displayName} key`
                              : `Reveal ${descriptor.displayName} key`
                          }
                          className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#57534E] hover:text-[#191817]"
                        >
                          {isRevealed ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy || isVerifying || inputValue.trim().length === 0}
                        onClick={() => void handleSaveProviderKey(descriptor)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45 transition-opacity"
                      >
                        {busyProvider === descriptor.provider ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isConnected ? 'Update Key' : 'Save Key'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || isVerifying || !canVerify}
                        onClick={() => void handleVerifyProviderKey(descriptor)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                      >
                        {isVerifying ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <ShieldCheck
                            className="h-3.5 w-3.5 text-[#3B6E5C]"
                            aria-hidden="true"
                          />
                        )}
                        <span>{isVerifying ? 'Verifying...' : 'Verify Key'}</span>
                      </button>

                      {isConnected && (
                        <button
                          type="button"
                          disabled={isBusy || isVerifying}
                          onClick={() => void handleDisconnectProvider(descriptor)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#A63A22] disabled:opacity-50 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Disconnect</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {liveVerify && (
                    <div
                      role={liveVerify.status === 'verified' ? 'status' : 'alert'}
                      className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                        liveVerify.status === 'verified'
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70 text-[#3B6E5C]'
                          : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                      }`}
                    >
                      <p className="font-medium">{liveVerify.message}</p>
                    </div>
                  )}
                </article>
              );
            })}

            {/* Modal Nidavellir GPU Pod Info / Status Card */}
            <article className="rounded-2xl border border-[#3B6E5C]/35 bg-[#FFFFFF] p-4 space-y-3 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-serif text-base font-medium text-[#191817]">
                      Modal Nidavellir GPU Pod
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                      <Cpu className="h-3 w-3" aria-hidden="true" />
                      <span>$30/mo free GPU tier</span>
                    </span>
                  </div>
                  <p className="text-xs text-[#57534E] leading-relaxed">
                    Server-managed open-weights finishing passes powering Sync Voice (MuseTalk 1.5), 4K Upscale (Real-CUGAN / SeedVR2), Mask Repair (Wan 2.2), Motion Drive (Animate-2), and 2.5D Parallax directly inside the Take Bin.
                  </p>
                </div>

                {isCurator ? (
                  <Link
                    href="/curator/system"
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                  >
                    <span>Server Pod Status</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                ) : (
                  <span className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 text-[11px] font-semibold text-[#191817]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                    <span>Managed Studio Tier</span>
                  </span>
                )}
              </div>
            </article>
          </div>
        </div>

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DFD7] bg-[#FFFFFF] px-5 pt-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <span className="text-[11px] text-[#57534E]">
            Headers pass securely only during active render or Eye of Odin requests.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
