'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  ODIN_PLATFORM_SPECS,
  compilePlatformDialectPacket,
  normalizeTargetModelToPlatformSlug,
  recommendPlatformForShot,
} from '@/lib/forge/odin-platform-registry';
import type {
  OdinDialectPacket,
  ShotPlatformBridgeBarProps,
} from '@/lib/types/phase6-odin-bridge.types';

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
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const activePlatform = useMemo(
    () => normalizeTargetModelToPlatformSlug(shot.target_model),
    [shot.target_model]
  );

  const rec = useMemo(
    () => recommendPlatformForShot(shot, characters, location, lensLut),
    [shot, characters, location, lensLut]
  );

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
              className="h-2 w-2 shrink-0 rounded-full bg-[#C84B31]"
              aria-hidden="true"
            />
            <span className="truncate">
              <span className="font-semibold">Odin Pick · Best Engine: {rec.targetModelLabel}</span>
              <span className="text-[#6E6A63]"> · {rec.shortReason}</span>
            </span>
            <span className="hidden sm:inline text-[11px] font-medium tabular-nums text-[#6E6A63]">
              ~${activePacket.estimatedCostUsd.toFixed(2)}
            </span>
          </div>

          {mismatchWithOdin && (
            <button
              type="button"
              onClick={() => onAdoptTargetModel(rec.targetModelLabel)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-3 text-xs font-semibold text-[#C84B31] hover:bg-[#C84B31]/15 transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Use Pick</span>
            </button>
          )}
        </div>

        {/* Tier 1 Launchpad & Tier 3 Take Bin Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenDialectInspector(activePlatform)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
            <span>Prompt Formatter</span>
          </button>

          <button
            type="button"
            disabled={launching}
            onClick={() => void handleCopyAndLaunch()}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors disabled:opacity-60 ${
              copiedToast
                ? 'bg-[#3B6E5C] text-[#FAF9F6]'
                : 'bg-[#191817] text-[#FAF9F6] hover:opacity-90'
            }`}
          >
            {copiedToast ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copied · Launching</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copy &amp; Launch {activeModelLabel}</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenTakeBin}
            title="Open Take Bin & Bifrost Cloud/Local Render"
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
              winningTake
                ? 'border-[#3B6E5C]/40 bg-white text-[#191817] hover:bg-[#E6EFEA]/50'
                : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
            }`}
          >
            <Clapperboard className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
            <span className="tabular-nums">Take Bin ({takesForShot.length})</span>
            {winningTake && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                <Star className="h-3 w-3 fill-current" aria-hidden="true" />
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
        </div>
      </div>

      {launchError && (
        <div
          role="status"
          className="flex items-center gap-1.5 text-[11px] font-medium text-[#C84B31]"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{launchError}</span>
        </div>
      )}
    </div>
  );
}
