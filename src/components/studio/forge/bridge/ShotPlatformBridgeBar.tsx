'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Clapperboard,
  Copy,
  SlidersHorizontal,
  Sparkles,
  Star,
} from 'lucide-react';
import { resolveEffectiveEngineConnections } from '@/lib/forge/bifrost-engines';
import {
  ODIN_PLATFORM_SPECS,
  compilePlatformDialectPacket,
  normalizeTargetModelToPlatformSlug,
  recommendConnectedEngineForShot,
} from '@/lib/forge/odin-platform-registry';
import { useSparkWallet } from '@/lib/forge/use-spark-wallet';
import {
  BYOK_UPDATED_EVENT,
  readDeviceByokVault,
} from '@/lib/storage/byok-vault';
import type {
  BifrostRoutingPreference,
  ByokConnectionRecord,
  DeviceByokEntry,
  OdinDialectPacket,
  OdinPlatformSlug,
  ShotPlatformBridgeBarProps,
  VideoPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';

const BIFROST_ROUTING_PREF_KEY = 'fableforge_bifrost_routing_pref_v1';

function readRoutingPref(): BifrostRoutingPreference {
  if (typeof window === 'undefined') return 'odin_auto_connected';
  try {
    const raw = window.localStorage.getItem(BIFROST_ROUTING_PREF_KEY);
    if (!raw) return 'odin_auto_connected';
    const cleaned = raw.trim().replace(/^"|"$/g, '');
    if (cleaned === 'odin_auto_connected') return 'odin_auto_connected';
    if (Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, cleaned)) {
      return cleaned as VideoPlatformSlug;
    }
    return 'odin_auto_connected';
  } catch (err) {
    console.warn('[ShotPlatformBridgeBar] Unable to read routing pref:', err);
    return 'odin_auto_connected';
  }
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.warn('[ShotPlatformBridgeBar] Clipboard write failed, trying fallback:', err);
    }
  }

  if (typeof document === 'undefined') return false;

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch (err) {
    console.warn('[ShotPlatformBridgeBar] Fallback clipboard copy failed:', err);
    return false;
  }
}

export function ShotPlatformBridgeBar({
  shot,
  seriesSlug,
  creatorHandle,
  characters,
  location,
  lensLut,
  takesForShot,
  onAdoptTargetModel,
  onOpenDialectInspector,
  onQuickLogLaunchpadTake,
  onOpenTakeBin,
}: ShotPlatformBridgeBarProps) {
  const [copiedToast, setCopiedToast] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [deviceKeys, setDeviceKeys] = useState<DeviceByokEntry[]>([]);
  const [cloudConnections, setCloudConnections] = useState<ByokConnectionRecord[]>([]);
  const [routingPref, setRoutingPref] = useState<BifrostRoutingPreference>('odin_auto_connected');
  const { wallet } = useSparkWallet();
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const syncConnections = useCallback(async () => {
    if (mountedRef.current) {
      setDeviceKeys(readDeviceByokVault());
      setRoutingPref(readRoutingPref());
    }
    try {
      const response = await fetch('/api/maker/byok', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok || !mountedRef.current) return;
      const data = (await response.json()) as {
        connections?: ByokConnectionRecord[];
      };
      if (mountedRef.current && Array.isArray(data?.connections)) {
        setCloudConnections(data.connections);
      }
    } catch (err) {
      console.warn('[ShotPlatformBridgeBar] Non-fatal BYOK sync warning:', err);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const handleVaultSync = () => {
      void syncConnections();
    };
    void syncConnections();
    window.addEventListener(BYOK_UPDATED_EVENT, handleVaultSync);
    window.addEventListener('focus', handleVaultSync);
    return () => {
      mountedRef.current = false;
      window.removeEventListener(BYOK_UPDATED_EVENT, handleVaultSync);
      window.removeEventListener('focus', handleVaultSync);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, [syncConnections]);

  const activePlatform = useMemo(
    () => normalizeTargetModelToPlatformSlug(shot.target_model),
    [shot.target_model]
  );

  const connectedSlugs = useMemo(() => {
    const states = resolveEffectiveEngineConnections({
      connections: cloudConnections,
      deviceEntries: deviceKeys,
    });
    const set = new Set<OdinPlatformSlug>();
    for (const slug of Object.keys(states) as OdinPlatformSlug[]) {
      if (states[slug]?.isReady) {
        set.add(slug);
      }
    }
    return set;
  }, [cloudConnections, deviceKeys]);

  const connectedRec = useMemo(
    () =>
      recommendConnectedEngineForShot(shot, connectedSlugs, routingPref, {
        characters,
        location,
        lensLut,
      }),
    [shot, connectedSlugs, routingPref, characters, location, lensLut]
  );
  const rec = connectedRec.effectiveRecommendation;
  const isConnectedReady = connectedRec.isConnectedReady;

  const activePacket = useMemo<OdinDialectPacket>(() => {
    const compiled = compilePlatformDialectPacket({
      platform: activePlatform,
      shot,
      seriesSlug,
      creatorHandle,
      characters,
      location,
      lensLut,
    });
    return {
      ...compiled,
      recommendedReason:
        activePlatform === rec.recommendedPlatform ? rec.shortReason : undefined,
    };
  }, [
    activePlatform,
    shot,
    seriesSlug,
    creatorHandle,
    characters,
    location,
    lensLut,
    rec.recommendedPlatform,
    rec.shortReason,
  ]);

  const activeModelLabel =
    ODIN_PLATFORM_SPECS[activePlatform]?.targetModelLabel ??
    (shot.target_model.trim() || 'Kling');

  const availableSparkCredits = wallet?.availableCredits ?? 0;
  const canDirectBifrost =
    isConnectedReady ||
    ((activePlatform === 'veo' || activePlatform === 'seedance') &&
      availableSparkCredits > 0);

  const mismatchWithOdin = activePlatform !== rec.recommendedPlatform;
  const winningTake = useMemo(
    () => takesForShot.find((take) => take.is_winning_take) ?? null,
    [takesForShot]
  );
  const hasPendingRender = useMemo(
    () =>
      takesForShot.some(
        (take) => take.status === 'queued' || take.status === 'rendering'
      ),
    [takesForShot]
  );

  const handleCopyAndLaunch = async () => {
    if (launching) return;
    setLaunchError(null);
    setLaunching(true);

    try {
      await copyTextWithFallback(activePacket.formattedPrompt);
      if (typeof window !== 'undefined') {
        window.open(activePacket.launchpadOutUrl, '_blank', 'noopener,noreferrer');
      }

      setCopiedToast(true);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = setTimeout(() => {
        setCopiedToast(false);
      }, 2800);

      await onQuickLogLaunchpadTake(activePacket);
    } catch (err) {
      console.warn('[ShotPlatformBridgeBar] Launchpad take logging warning:', err);
      setLaunchError(
        err instanceof Error
          ? err.message
          : 'Copied & launched, though the Launchpad take could not be logged.'
      );
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Odin Pick · Best Engine Pill + 1-Tap Adopt */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div
            className="inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs text-[#191817]"
            title={rec.detailedRationale}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                isConnectedReady ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">
              <span className="font-semibold">
                {isConnectedReady
                  ? `Odin Pick · Ready in Bifrost: ${rec.targetModelLabel}`
                  : `Odin Pick · Web Launchpad: ${rec.targetModelLabel}`}
              </span>
              <span className="text-[#57534E]"> · {rec.shortReason}</span>
            </span>
            <span className="hidden sm:inline text-[11px] font-medium tabular-nums text-[#57534E]">
              ~${activePacket.estimatedCostUsd.toFixed(2)}
            </span>
          </div>

          {mismatchWithOdin && (
            <button
              type="button"
              onClick={() => onAdoptTargetModel(rec.targetModelLabel)}
              className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-3 text-xs font-semibold text-[#A63A22] hover:bg-[#C84B31]/15 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Use Pick</span>
            </button>
          )}
        </div>

        {/* Tier 1 Launchpad & Tier 3 Take Bin Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenDialectInspector(activePlatform)}
            className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
            <span>Prompt Formatter</span>
          </button>

          {canDirectBifrost ? (
            <>
              <button
                type="button"
                onClick={onOpenTakeBin}
                title="Open Take Bin & Render directly via Bifrost"
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span>Render via Bifrost</span>
              </button>

              <button
                type="button"
                disabled={launching}
                onClick={() => void handleCopyAndLaunch()}
                className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                  copiedToast
                    ? 'border-[#3B6E5C] bg-[#3B6E5C] text-[#FAF9F6]'
                    : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                {copiedToast ? (
                  <>
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Copied · Launching</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Copy &amp; Launch {activeModelLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenTakeBin}
                title="Open Take Bin & Bifrost Cloud/Local Render"
                className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                  winningTake
                    ? 'border-[#3B6E5C]/40 bg-white text-[#191817] hover:bg-[#E6EFEA]/50'
                    : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                <Clapperboard className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
                <span className="tabular-nums">Take Bin ({takesForShot.length})</span>
                {winningTake && (
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                    <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                    <span>Locked</span>
                  </span>
                )}
                {!winningTake && hasPendingRender && (
                  <span
                    className="h-2 w-2 rounded-full bg-[#C84B31] animate-pulse"
                    aria-label="Render in progress"
                  />
                )}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={launching}
                onClick={() => void handleCopyAndLaunch()}
                className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-xs font-semibold transition-colors disabled:opacity-60 ${
                  copiedToast
                    ? 'bg-[#3B6E5C] text-[#FAF9F6]'
                    : 'bg-[#191817] text-[#FAF9F6] hover:opacity-90'
                }`}
              >
                {copiedToast ? (
                  <>
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Copied · Launching</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Copy &amp; Launch {activeModelLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenTakeBin}
                title="Open Take Bin & Bifrost Cloud/Local Render"
                className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                  winningTake
                    ? 'border-[#3B6E5C]/40 bg-white text-[#191817] hover:bg-[#E6EFEA]/50'
                    : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                <Clapperboard className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
                <span className="tabular-nums">Take Bin ({takesForShot.length})</span>
                {winningTake && (
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                    <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                    <span>Locked</span>
                  </span>
                )}
                {!winningTake && hasPendingRender && (
                  <span
                    className="h-2 w-2 rounded-full bg-[#C84B31] animate-pulse"
                    aria-label="Render in progress"
                  />
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {launchError && (
        <div
          role="status"
          className="flex items-center gap-1.5 text-[11px] font-medium text-[#A63A22]"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{launchError}</span>
        </div>
      )}
    </div>
  );
}
