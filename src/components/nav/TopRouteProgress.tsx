'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { usePathname } from 'next/navigation';

type ProgressPhase = 'idle' | 'loading' | 'completing' | 'fading';

const NAV_START_EVENT = 'fableforge:nav-start';

export function emitNavigationStart(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(NAV_START_EVENT));
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const PHASE_STYLES: Record<ProgressPhase, CSSProperties> = {
  idle: {
    transform: 'scaleX(0)',
    opacity: 0,
    transition: 'none',
  },
  loading: {
    transform: 'scaleX(0.76)',
    opacity: 1,
    transition:
      'transform 600ms cubic-bezier(0.16, 1, 0.3, 1), opacity 120ms ease-out',
  },
  completing: {
    transform: 'scaleX(1)',
    opacity: 1,
    transition:
      'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 100ms ease-out',
  },
  fading: {
    transform: 'scaleX(1)',
    opacity: 0,
    transition: 'opacity 180ms ease-out',
  },
};

export function TopRouteProgress() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<ProgressPhase>('idle');
  const prevPathnameRef = useRef(pathname);
  const rafRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  const clearScheduled = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const beginSweep = useCallback(() => {
    if (prefersReducedMotion()) return;
    clearScheduled();
    setPhase('idle');
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setPhase('loading');
    });
    safetyTimerRef.current = window.setTimeout(() => {
      safetyTimerRef.current = null;
      setPhase('fading');
      resetTimerRef.current = window.setTimeout(() => {
        resetTimerRef.current = null;
        setPhase('idle');
      }, 200);
    }, 5000);
  }, [clearScheduled]);

  const finishSweep = useCallback(() => {
    clearScheduled();
    if (prefersReducedMotion()) {
      return;
    }
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setPhase('completing');
      fadeTimerRef.current = window.setTimeout(() => {
        fadeTimerRef.current = null;
        setPhase('fading');
        resetTimerRef.current = window.setTimeout(() => {
          resetTimerRef.current = null;
          setPhase('idle');
        }, 200);
      }, 190);
    });
  }, [clearScheduled]);

  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.hasAttribute('download')) return;
      if (anchor.target && anchor.target !== '_self') return;

      try {
        const nextUrl = new URL(anchor.href, window.location.href);
        if (nextUrl.origin !== window.location.origin) return;
        const isSameDocument =
          nextUrl.pathname === window.location.pathname &&
          nextUrl.search === window.location.search;
        if (isSameDocument) return;

        beginSweep();
      } catch (err) {
        console.warn('[TopRouteProgress] Failed to parse navigation URL:', err);
      }
    };

    const handleCustomStart = () => {
      beginSweep();
    };

    document.addEventListener('click', handleDocumentClick, { capture: true });
    window.addEventListener(NAV_START_EVENT, handleCustomStart);

    return () => {
      document.removeEventListener('click', handleDocumentClick, { capture: true });
      window.removeEventListener(NAV_START_EVENT, handleCustomStart);
      clearScheduled();
    };
  }, [beginSweep, clearScheduled]);

  useEffect(() => {
    if (prevPathnameRef.current === pathname) return;
    prevPathnameRef.current = pathname;
    finishSweep();
  }, [pathname, finishSweep]);

  return (
    <div
      aria-hidden="true"
      style={PHASE_STYLES[phase]}
      className="fixed top-0 left-0 right-0 z-[70] h-[2px] pointer-events-none origin-left bg-[#C84B31] will-change-transform motion-reduce:transition-none print:hidden"
    />
  );
}
