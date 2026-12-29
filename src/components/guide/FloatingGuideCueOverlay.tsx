'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  GUIDE_RESTORE_EVENT,
  getGuideDestination,
  isValidGuideCueId,
  markGuideReturnRequested,
  peekGuideReturnSnapshot,
  type GuideCueId,
  type GuideCueStep,
} from '@/lib/guide/field-guide-schema';

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
  beaconTop: number;
  beaconLeft: number;
}

interface ResolvedCue {
  cueId: GuideCueId | null;
  isLoginRedirect: boolean;
}

interface FoundCueTarget {
  element: HTMLElement;
  isPrimaryAnchor: boolean;
}

const LOGIN_FALLBACK_SELECTORS: readonly string[] = [
  'main form',
  '[data-testid="login-card"]',
  'main [role="region"]',
  'main button',
];
const MAKER_GUEST_FALLBACK_SELECTORS: readonly string[] = [
  '[data-guide-cue="guild"]',
  '[data-testid="maker-guild-card"]',
  'main section a[href*="/bounties"]',
  'main section a[href*="/login"]',
  'main section',
];
const MAX_POLL_TICKS = 6;
const POLL_INTERVAL_MS = 300;
const TOP_VIEWPORT_SAFE_OFFSET = 64;
const BOTTOM_VIEWPORT_SAFE_OFFSET = 150;

function resolveCueFromParams(
  pathname: string,
  directCue: string | null,
  nextParam: string | null
): ResolvedCue {
  if (isValidGuideCueId(directCue)) {
    return { cueId: directCue, isLoginRedirect: pathname === '/login' };
  }

  if (pathname === '/login' && nextParam) {
    try {
      const normalizedNext = nextParam.trim();
      if (normalizedNext.startsWith('/') && !normalizedNext.startsWith('//')) {
        const parsedNext = new URL(normalizedNext, 'https://fableforge.local');
        const nestedCue = parsedNext.searchParams.get('cue');
        if (isValidGuideCueId(nestedCue)) {
          return { cueId: nestedCue, isLoginRedirect: true };
        }
      }
    } catch (err) {
      console.warn('[FloatingGuideCueOverlay] failed parsing next param', err);
    }
  }

  return { cueId: null, isLoginRedirect: false };
}

function isElementVisible(element: HTMLElement): boolean {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }
  const style = window.getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function findFirstVisible(selector: string): HTMLElement | null {
  try {
    const matches = document.querySelectorAll<HTMLElement>(selector);
    for (let i = 0; i < matches.length; i += 1) {
      const candidate = matches[i];
      if (candidate && isElementVisible(candidate)) {
        return candidate;
      }
    }
  } catch (err) {
    console.warn('[FloatingGuideCueOverlay] invalid selector skipped', selector, err);
  }
  return null;
}

function findFirstVisibleFromList(selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const match = findFirstVisible(selector);
    if (match) {
      return match;
    }
  }
  return null;
}

function findCueTarget(
  step: GuideCueStep,
  isLoginRedirect: boolean,
  pathname: string
): FoundCueTarget | null {
  const escapedAnchor = step.anchorId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const primaryMatch = findFirstVisible(`[data-guide-anchor="${escapedAnchor}"]`);
  if (primaryMatch) {
    return { element: primaryMatch, isPrimaryAnchor: true };
  }

  if (pathname === '/login' || isLoginRedirect) {
    const loginFallback = findFirstVisibleFromList(LOGIN_FALLBACK_SELECTORS);
    if (loginFallback) {
      return { element: loginFallback, isPrimaryAnchor: false };
    }
  }

  const fallbackMatch = findFirstVisibleFromList(step.fallbackSelectors);
  if (fallbackMatch) {
    return { element: fallbackMatch, isPrimaryAnchor: false };
  }

  if (pathname === '/maker') {
    const makerFallback = findFirstVisibleFromList(MAKER_GUEST_FALLBACK_SELECTORS);
    if (makerFallback) {
      return { element: makerFallback, isPrimaryAnchor: false };
    }
  }

  return null;
}

function computeClampedRect(rect: DOMRect): SpotlightRect | null {
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
    return null;
  }

  const rawTop = rect.top - 4;
  const rawLeft = rect.left - 4;
  const rawWidth = rect.width + 8;
  const rawHeight = rect.height + 8;

  const top = Math.max(4, Math.min(rawTop, vh - 16));
  const left = Math.max(4, Math.min(rawLeft, vw - 16));
  const maxRight = vw - 4;
  const maxBottom = vh - 4;
  const width = Math.max(12, Math.min(rawWidth, maxRight - left));
  const height = Math.max(12, Math.min(rawHeight, maxBottom - top));

  const beaconTop = Math.max(8, Math.min(top - 10, vh - 32));
  const beaconLeft = Math.max(8, Math.min(left - 8, vw - 32));

  return {
    top,
    left,
    width,
    height,
    beaconTop,
    beaconLeft,
  };
}

export function FloatingGuideCueOverlay() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const directCueParam = searchParams.get('cue');
  const nextParam = searchParams.get('next');
  const searchKey = searchParams.toString();

  const { cueId, isLoginRedirect } = useMemo(
    () => resolveCueFromParams(pathname, directCueParam, nextParam),
    [pathname, directCueParam, nextParam]
  );

  const activeCueKey = cueId ? `${pathname}?${searchKey}::${cueId}` : null;

  const [cueIndexState, setCueIndexState] = useState<{
    cueId: GuideCueId | null;
    index: number;
  }>({ cueId: null, index: 0 });
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [targetState, setTargetState] = useState<{
    stepKey: string;
    rect: SpotlightRect;
  } | null>(null);

  const scrolledStepKeyRef = useRef<string | null>(null);

  const destination = cueId ? getGuideDestination(cueId) : null;
  const isDismissed = Boolean(activeCueKey && dismissedKey === activeCueKey);
  const activeCueIndex =
    destination && cueIndexState.cueId === cueId
      ? cueIndexState.index % destination.cues.length
      : 0;
  const activeStep = destination ? destination.cues[activeCueIndex] ?? destination.cues[0] : null;
  const activeStepKey =
    cueId && activeStep ? `${pathname}|${cueId}|${activeCueIndex}` : null;
  const targetRect =
    targetState && activeStepKey && targetState.stepKey === activeStepKey
      ? targetState.rect
      : null;

  const isVisible = Boolean(cueId && destination && activeStep && activeStepKey && !isDismissed);

  useEffect(() => {
    if (!isVisible || !cueId || !activeStep || !activeStepKey) {
      return;
    }

    const stepKey = activeStepKey;
    let rafId: number | null = null;
    let pollIntervalId: number | null = null;
    let observedElement: HTMLElement | null = null;
    let pollTicks = 0;

    const syncRect = (rect: SpotlightRect | null) => {
      setTargetState((prev) => {
        if (!rect) {
          return prev && prev.stepKey === stepKey ? null : prev;
        }
        return { stepKey, rect };
      });
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (observedElement && observedElement.isConnected) {
              syncRect(computeClampedRect(observedElement.getBoundingClientRect()));
            }
          })
        : null;

    const stopPolling = () => {
      if (pollIntervalId !== null) {
        window.clearInterval(pollIntervalId);
        pollIntervalId = null;
      }
    };

    const measureAndSync = (): boolean => {
      const found = findCueTarget(activeStep, isLoginRedirect, pathname);
      if (!found) {
        if (observedElement && resizeObserver) {
          resizeObserver.unobserve(observedElement);
          observedElement = null;
        }
        syncRect(null);
        return false;
      }

      if (found.element !== observedElement) {
        if (observedElement && resizeObserver) {
          resizeObserver.unobserve(observedElement);
        }
        observedElement = found.element;
        if (resizeObserver) {
          resizeObserver.observe(found.element);
        }
      }

      const rect = found.element.getBoundingClientRect();
      if (scrolledStepKeyRef.current !== stepKey) {
        scrolledStepKeyRef.current = stepKey;
        if (
          rect.top < TOP_VIEWPORT_SAFE_OFFSET ||
          rect.bottom > window.innerHeight - BOTTOM_VIEWPORT_SAFE_OFFSET
        ) {
          found.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }

      syncRect(computeClampedRect(found.element.getBoundingClientRect()));
      return found.isPrimaryAnchor;
    };

    const handleViewportChange = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        measureAndSync();
      });
    };

    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      const foundPrimary = measureAndSync();
      if (!foundPrimary) {
        pollIntervalId = window.setInterval(() => {
          pollTicks += 1;
          const lockedPrimary = measureAndSync();
          if (lockedPrimary || pollTicks >= MAX_POLL_TICKS) {
            stopPolling();
          }
        }, POLL_INTERVAL_MS);
      }
    });

    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);

    return () => {
      stopPolling();
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [isVisible, cueId, activeStep, activeStepKey, isLoginRedirect, pathname]);

  const handleBackToGuide = useCallback(() => {
    markGuideReturnRequested();
    const snapshot = peekGuideReturnSnapshot();
    const currentFullPath =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : pathname;

    if (
      typeof window !== 'undefined' &&
      window.history.length > 1 &&
      snapshot &&
      snapshot.sourceRoute !== currentFullPath
    ) {
      window.history.back();
      return;
    }

    const fallbackRoute = snapshot?.sourceRoute ?? '/';
    router.push(fallbackRoute);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GUIDE_RESTORE_EVENT));
    }
  }, [pathname, router]);

  const handleNextCue = useCallback(() => {
    if (!cueId || !destination) {
      return;
    }
    setCueIndexState((prev) => {
      const current = prev.cueId === cueId ? prev.index : 0;
      return {
        cueId,
        index: (current + 1) % destination.cues.length,
      };
    });
  }, [cueId, destination]);

  const handleDismiss = useCallback(() => {
    if (activeCueKey) {
      setDismissedKey(activeCueKey);
    }
    setTargetState(null);

    if (typeof window !== 'undefined') {
      const nextUrl = new URL(window.location.href);
      if (nextUrl.searchParams.has('cue')) {
        nextUrl.searchParams.delete('cue');
        const cleaned = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
        window.history.replaceState(window.history.state, '', cleaned);
      }
    }
  }, [activeCueKey]);

  if (!isVisible || !destination || !activeStep) {
    return null;
  }

  const cardLabel = `0${destination.cardNum}`;
  const displayHint = isLoginRedirect
    ? `${activeStep.hint} Sign in to continue directly to this feature.`
    : activeStep.hint;

  return (
    <div className="pointer-events-none fixed inset-0 z-[90]">
      {targetRect && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed rounded-2xl border-2 border-[#C84B31] shadow-[0_0_0_4px_rgba(200,75,49,0.22)] animate-pulse transition-all duration-200"
            style={{
              top: targetRect.top,
              left: targetRect.left,
              width: targetRect.width,
              height: targetRect.height,
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed flex h-6 w-6 items-center justify-center rounded-full bg-[#C84B31] text-xs font-bold tabular-nums text-[#FAF9F6] shadow-md transition-all duration-200"
            style={{
              top: targetRect.beaconTop,
              left: targetRect.beaconLeft,
            }}
          >
            {activeStep.index}
          </div>
        </>
      )}

      <div
        role="region"
        aria-label="Field Guide cue coach"
        data-guide-coach-bar="true"
        className="pointer-events-auto fixed left-1/2 -translate-x-1/2 bottom-[76px] md:bottom-6 z-[91] w-[calc(100%-24px)] max-w-lg rounded-2xl border border-[#FAF9F6]/15 bg-[#191817] px-3.5 py-2.5 text-[#FAF9F6] shadow-[0_14px_38px_rgba(25,24,23,0.3)]"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#C84B31] text-xs font-bold tabular-nums text-[#FAF9F6]"
          >
            {activeStep.index}
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-[13px] font-semibold leading-snug text-[#FAF9F6] truncate">
              {activeStep.title}
            </p>
            <p className="text-[11.5px] leading-snug text-[#FAF9F6]/75">
              {displayHint}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <button
            type="button"
            data-guide-back-btn="true"
            onClick={handleBackToGuide}
            className="inline-flex min-h-[44px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAF9F6]/40"
          >
            <span className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-[#FAF9F6] px-3 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] whitespace-nowrap">
              {`← Back to Guide (Card ${cardLabel})`}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleNextCue}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAF9F6]/40"
            >
              <span className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[#FAF9F6]/20 bg-[#FAF9F6]/10 px-3 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#FAF9F6]/20 whitespace-nowrap">
                Next Cue →
              </span>
            </button>

            <button
              type="button"
              aria-label="Dismiss guide cue"
              onClick={handleDismiss}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FAF9F6]/40"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#FAF9F6]/20 text-sm font-medium text-[#FAF9F6]/85 transition-colors hover:bg-[#FAF9F6]/15 hover:text-[#FAF9F6]">
                ×
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
