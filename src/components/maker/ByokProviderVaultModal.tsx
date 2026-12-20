'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  dispatchByokUpdatedEvent,
  maskApiKeyHint,
  readDeviceByokVault,
  removeDeviceByokKey,
  saveDeviceByokKey,
  validateProviderKeyFormat,
} from '@/lib/storage/byok-vault';
import type {
  ByokConnectionRecord,
  ByokProviderSlug,
  ByokProviderVaultModalProps,
  ByokStorageMode,
  DeviceByokEntry,
} from '@/lib/types/phase6-odin-bridge.types';

interface ByokProviderDescriptor {
  provider: ByokProviderSlug;
  displayName: string;
  roleSummary: string;
  keyPortalUrl: string;
  keyPlaceholder: string;
}

const BYOK_PROVIDER_CATALOG: ReadonlyArray<ByokProviderDescriptor> = [
  {
    provider: 'gemini_veo',
    displayName: 'Google Gemini Omni 1.2 Flash (Video & Odin)',
    roleSummary:
      'Gemini Omni 1.2 Flash (360p–1080p video + audio) & Eye of Odin scene director',
    keyPortalUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder:
      'AQ.… or AIza… (Google AI Studio Paid Tier · Gemini Omni 1.2 Flash)',
  },
  {
    provider: 'higgsfield',
    displayName: 'Open Higgsfield Cloud',
    roleSummary: 'Cinema Studio lens, aperture, and dynamic physical rig renders',
    keyPortalUrl: 'https://higgsfield.ai',
    keyPlaceholder: 'hf_...',
  },
  {
    provider: 'fal_ai',
    displayName: 'fal.ai (Kling 4.0 · Luma · Flux)',
    roleSummary: 'Multi-element Kling continuity, Luma Dream Machine & Flux keyframe stills',
    keyPortalUrl: 'https://fal.ai/dashboard/keys',
    keyPlaceholder: 'fal_...',
  },
  {
    provider: 'runway',
    displayName: 'Runway API',
    roleSummary: 'Gen-4.5 expressive performance acting & director motion takes',
    keyPortalUrl: 'https://dev.runwayml.com',
    keyPlaceholder: 'key_...',
  },
  {
    provider: 'openrouter',
    displayName: 'OpenRouter (Eye of Odin LLM)',
    roleSummary: 'Optional LLM reasoning override for multi-model script breakdown & audits',
    keyPortalUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-v1-...',
  },
];

interface ByokApiGetResponse {
  ok?: boolean;
  cloudEncryptionAvailable?: boolean;
  connections?: ByokConnectionRecord[];
  migration0006Required?: boolean;
  schema0006Applied?: boolean;
  error?: string;
}

interface ByokApiMutationResponse {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0006Required?: boolean;
  connection?: ByokConnectionRecord;
  error?: string;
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

  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [confirmingWipeAll, setConfirmingWipeAll] = useState(false);

  const mountedRef = useRef(true);
  const storageModeInitializedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hydrateVault = useCallback(async () => {
    setDeviceEntries(readDeviceByokVault());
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
          'Device-Only Vault active. Sign in to also sync non-secret connection badges across your Maker account.'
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
      if (Array.isArray(data?.connections)) {
        setCloudConnections(data.connections);
      }
      if (data?.migration0006Required || data?.schema0006Applied === false) {
        setServerSyncHint(
          isCurator
            ? 'Migration 0006 not applied yet — keys remain safely stored in your local browser Device Vault.'
            : 'Saved locally on this browser. Keys remain safely stored in your local Device Vault.'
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
  }, [isCurator]);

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
    setConfirmingWipeAll(false);
    storageModeInitializedRef.current = false;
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

  const handleSaveProviderKey = async (descriptor: ByokProviderDescriptor) => {
    if (busyProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);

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

    setBusyProvider(descriptor.provider);
    const keyHint = maskApiKeyHint(rawKey);

    try {
      const updatedDeviceVault = saveDeviceByokKey(
        descriptor.provider,
        rawKey,
        sessionOnly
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
            }
          : {
              provider: descriptor.provider,
              storage_mode: 'device_only' as const,
              storageMode: 'device_only' as const,
              key_hint: keyHint,
              keyHint,
            };

      const response = await fetch('/api/maker/byok', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(metadataPayload),
      });

      const data = await readJsonSafe<ByokApiMutationResponse>(response);

      if (response.ok && data?.connection) {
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
      setFeedbackSuccess(
        effectiveStorageMode === 'encrypted_cloud'
          ? `${descriptor.displayName} connected (${keyHint}) with encrypted cloud sync.`
          : `${descriptor.displayName} saved in ${
              sessionOnly ? 'Session-Only Memory' : 'Device-Only Vault'
            } (${keyHint}).`
      );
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

  const handleDisconnectProvider = async (descriptor: ByokProviderDescriptor) => {
    if (busyProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setBusyProvider(descriptor.provider);

    try {
      const remaining = removeDeviceByokKey(descriptor.provider);
      setDeviceEntries(remaining);
      setKeyInputs((prev) => ({ ...prev, [descriptor.provider]: '' }));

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
    if (busyProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setConfirmingWipeAll(false);

    for (const item of BYOK_PROVIDER_CATALOG) {
      removeDeviceByokKey(item.provider);
    }
    setDeviceEntries([]);
    setKeyInputs({});
    setFeedbackSuccess(
      cloudConnections.some((c) => c.is_active)
        ? 'Cleared all local keys from this browser only. Encrypted cloud keys remain intact.'
        : 'Cleared all local BYOK keys from this browser.'
    );
    dispatchByokUpdatedEvent();
    onVaultChanged?.();
  };

  const handleWipeDeviceAndCloud = async () => {
    if (busyProvider) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setConfirmingWipeAll(false);
    setBusyProvider('all');

    try {
      for (const item of BYOK_PROVIDER_CATALOG) {
        removeDeviceByokKey(item.provider);
      }
      setDeviceEntries([]);
      setKeyInputs({});

      await Promise.allSettled(
        BYOK_PROVIDER_CATALOG.map((item) =>
          fetch(`/api/maker/byok?provider=${encodeURIComponent(item.provider)}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider: item.provider }),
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
    if (busyProvider || !cloudEncryptionAvailable || unsyncedDeviceEntries.length === 0) {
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
            }),
          });
          const data = await readJsonSafe<ByokApiMutationResponse>(response);
          if (response.ok && data?.connection) {
            syncedCount += 1;
            syncedRecords.push(data.connection);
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

  const connectedCount = BYOK_PROVIDER_CATALOG.filter((item) => {
    const hasDevice = deviceEntries.some((d) => d.provider === item.provider);
    const hasCloud = cloudConnections.some(
      (c) => c.provider === item.provider && c.is_active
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
        <header className="flex items-start justify-between gap-3 border-b border-[#E2DFD7] bg-white px-5 py-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Zero-Markup BYOK</span>
              </span>
              <span className="text-[11px] font-semibold tabular-nums text-[#6E6A63]">
                {connectedCount} / {BYOK_PROVIDER_CATALOG.length} Connected
              </span>
              {loadingHydration && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-[#6E6A63]"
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
            <p className="text-xs text-[#6E6A63] leading-relaxed">
              Zero-markup encrypted Cloud BYOK keys synced across Desktop &amp; Phone. Pay your chosen AI studios directly at cost.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Bifrost (API Keys)"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Storage Mode Selector */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Key Storage Mode
              </span>
              {connectedCount > 0 && !confirmingWipeAll && (
                <button
                  type="button"
                  disabled={busyProvider !== null}
                  onClick={() => setConfirmingWipeAll(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#C84B31] hover:bg-[#F9ECE8] disabled:opacity-50 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Wipe Keys...</span>
                </button>
              )}
            </div>

            {connectedCount > 0 && confirmingWipeAll && (
              <div
                role="alert"
                className="rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3 space-y-2.5"
              >
                <p className="text-xs font-semibold text-[#191817]">
                  Choose how to wipe your saved API keys:
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyProvider !== null}
                    onClick={handleWipeBrowserOnly}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                  >
                    <HardDrive className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                    <span>Wipe This Browser Only</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyProvider !== null}
                    onClick={() => void handleWipeDeviceAndCloud()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/40 bg-[#FBF1EE] px-3.5 text-xs font-semibold text-[#C84B31] hover:bg-[#F9ECE8] disabled:opacity-50 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Wipe Device &amp; Cloud Keys</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyProvider !== null}
                    onClick={() => setConfirmingWipeAll(false)}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#6E6A63] hover:text-[#191817] transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setStorageMode('device_only')}
                aria-pressed={effectiveStorageMode === 'device_only'}
                className={`flex min-h-[44px] items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                  effectiveStorageMode === 'device_only'
                    ? 'border-[#191817] bg-[#F6F4EF]'
                    : 'border-[#DCD9D0] bg-white hover:bg-[#F6F4EF]/60'
                }`}
              >
                <HardDrive
                  className="h-4 w-4 shrink-0 text-[#3B6E5C] mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-[#191817]">
                    Device-Only Vault
                  </p>
                  <p className="text-[11px] text-[#6E6A63] leading-relaxed">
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
                className={`flex min-h-[44px] items-start gap-2.5 rounded-xl border p-3 text-left transition-colors disabled:opacity-55 disabled:cursor-not-allowed ${
                  effectiveStorageMode === 'encrypted_cloud'
                    ? 'border-[#191817] bg-[#F6F4EF]'
                    : 'border-[#DCD9D0] bg-white hover:bg-[#F6F4EF]/60'
                }`}
              >
                <Lock
                  className="h-4 w-4 shrink-0 text-[#3B6E5C] mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-[#191817]">
                    Encrypted Cloud Sync (Recommended)
                  </p>
                  <p className="text-[11px] text-[#6E6A63] leading-relaxed">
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
                  disabled={busyProvider !== null}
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
                <span className="text-[#6E6A63]">
                  (automatically forgets keys when this browser tab closes)
                </span>
              </span>
            </label>

            {serverSyncHint && (
              <p className="text-[11px] text-[#6E6A63] leading-relaxed">
                {serverSyncHint}
              </p>
            )}
          </section>

          {/* Status Feedback */}
          {feedbackError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3 text-xs text-[#C84B31]"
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
          <div className="space-y-3">
            {BYOK_PROVIDER_CATALOG.map((descriptor) => {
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

              return (
                <article
                  key={descriptor.provider}
                  className={`rounded-2xl border bg-white p-4 space-y-3 transition-colors ${
                    isConnected ? 'border-[#3B6E5C]/40' : 'border-[#E2DFD7]'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-serif text-base font-medium text-[#191817]">
                          {descriptor.displayName}
                        </h3>
                        {isConnected && connectedHint && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                            <KeyRound className="h-3 w-3" aria-hidden="true" />
                            <span>Connected · {connectedHint}</span>
                            {deviceEntry?.sessionOnly && (
                              <span>· Session</span>
                            )}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6E6A63] leading-relaxed">
                        {descriptor.roleSummary}
                      </p>
                    </div>

                    <a
                      href={descriptor.keyPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      <span>Get Key</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  {descriptor.provider === 'gemini_veo' && (
                    <p className="flex items-start gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-[11px] leading-relaxed text-[#6E6A63]">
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

                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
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
                              : `Paste ${descriptor.displayName} API key (${descriptor.keyPlaceholder})`
                        }
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] pl-3 pr-11 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                        className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#6E6A63] hover:text-[#191817]"
                      >
                        {isRevealed ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy || inputValue.trim().length === 0}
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

                      {isConnected && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDisconnectProvider(descriptor)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#6E6A63] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#C84B31] disabled:opacity-50 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Disconnect</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-between gap-3 border-t border-[#E2DFD7] bg-white px-5 pt-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <span className="text-[11px] text-[#6E6A63]">
            Headers pass securely only during active render or Eye of Odin requests.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
          >
            Done
          </button>
        </footer>
      </div>
    </div>
  );
}
