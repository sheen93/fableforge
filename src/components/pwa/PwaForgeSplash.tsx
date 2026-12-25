'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  DOUBLE_F_LEFT_PATH,
  DOUBLE_F_RIGHT_PATH,
} from '@/components/shared/FableForgeBrand';
import {
  computeAnvilMorphFrame,
  computeHammerPose,
  computeSparkState,
  DURATION_MS,
  FADE_MS,
  FAILSAFE_UNMOUNT_MS,
  FORGE_SPLASH_SESSION_KEY,
  HAMMER_HEAD_PATH,
  HOLD_MS,
  INITIAL_FRAME_0_POSE,
  LAUNCH_ROUTE_FALLBACK_MS,
  LAUNCH_ROUTE_REDIRECT_MS,
  shouldPlayForgeSplash,
  verticesToPolygonPoints,
} from '@/lib/pwa/forge-splash-geometry';

const ANVIL_ANCHOR_Y = 695;
const INITIAL_HAMMER_TRANSFORM = `translate(${INITIAL_FRAME_0_POSE.hammer.gx}, ${INITIAL_FRAME_0_POSE.hammer.gy}) rotate(${INITIAL_FRAME_0_POSE.hammer.deg})`;
const INITIAL_HAMMER_OPACITY = String(INITIAL_FRAME_0_POSE.hammer.opacity);

type SplashPhase = 'playing' | 'fading' | 'done';

export interface PwaForgeSplashProps {
  mode?: 'overlay' | 'launch-route';
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

function isStandalonePwa(): boolean {
  const nav = window.navigator as NavigatorWithStandalone;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    Boolean(nav.standalone) ||
    document.referrer.startsWith('android-app://')
  );
}

function stripSplashParam(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('splash')) return;
    url.searchParams.delete('splash');
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', nextUrl);
  } catch (err) {
    console.warn('[PwaForgeSplash] unable to strip splash query param:', err);
  }
}

function isStillOnLaunchPath(): boolean {
  return (
    window.location.pathname === '/launch' ||
    window.location.pathname.startsWith('/launch/')
  );
}

export function PwaForgeSplash({ mode = 'overlay' }: PwaForgeSplashProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isSuppressedOverlayOnLaunch = mode === 'overlay' && pathname === '/launch';

  const [phase, setPhase] = useState<SplashPhase>(
    isSuppressedOverlayOnLaunch ? 'done' : 'playing'
  );

  const decisionRef = useRef<boolean | null>(null);
  const forceSplashRef = useRef(false);
  const didStripRef = useRef(false);
  const didRedirectRef = useRef(false);
  const isFadingRef = useRef(false);
  const isDoneRef = useRef(isSuppressedOverlayOnLaunch);
  const progressRef = useRef(0);

  const rafIdRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const failsafeTimerRef = useRef<number | null>(null);
  const launchRedirectTimerRef = useRef<number | null>(null);
  const launchFallbackTimerRef = useRef<number | null>(null);

  const curtainRef = useRef<HTMLDivElement | null>(null);
  const anvilGroupRef = useRef<SVGGElement | null>(null);
  const upperPolygonRef = useRef<SVGPolygonElement | null>(null);
  const lowerPolygonRef = useRef<SVGPolygonElement | null>(null);
  const leftAnalyticPathRef = useRef<SVGPathElement | null>(null);
  const rightAnalyticPathRef = useRef<SVGPathElement | null>(null);
  const fractureLineRef = useRef<SVGLineElement | null>(null);
  const sweepArcRef = useRef<SVGPathElement | null>(null);
  const hammerGroupRef = useRef<SVGGElement | null>(null);
  const sparkCircleRef = useRef<SVGCircleElement | null>(null);
  const sparkCoreRef = useRef<SVGCircleElement | null>(null);
  const sparkRippleRef = useRef<SVGCircleElement | null>(null);

  const clearNonFallbackTimers = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
    if (failsafeTimerRef.current !== null) {
      window.clearTimeout(failsafeTimerRef.current);
      failsafeTimerRef.current = null;
    }
    if (launchRedirectTimerRef.current !== null) {
      window.clearTimeout(launchRedirectTimerRef.current);
      launchRedirectTimerRef.current = null;
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    clearNonFallbackTimers();
    if (launchFallbackTimerRef.current !== null) {
      window.clearTimeout(launchFallbackTimerRef.current);
      launchFallbackTimerRef.current = null;
    }
  }, [clearNonFallbackTimers]);

  const finishAndCleanup = useCallback(() => {
    if (isDoneRef.current) return;
    isDoneRef.current = true;
    clearAllTimers();
    if (forceSplashRef.current && !didStripRef.current) {
      didStripRef.current = true;
      stripSplashParam();
    }
    document.documentElement.classList.add('ff-skip-splash');
    document.documentElement.classList.remove('ff-force-splash');
    setPhase('done');
  }, [clearAllTimers]);

  const beginFade = useCallback(() => {
    if (isFadingRef.current || isDoneRef.current) return;
    isFadingRef.current = true;
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setPhase('fading');
    fadeTimerRef.current = window.setTimeout(() => {
      finishAndCleanup();
    }, FADE_MS);
  }, [finishAndCleanup]);

  const applyFrame = useCallback((t: number) => {
    const hammer = computeHammerPose(t);
    const morph = computeAnvilMorphFrame(t);
    const spark = computeSparkState(t);

    if (anvilGroupRef.current) {
      const anchoredTy =
        hammer.anvilTranslateY + ANVIL_ANCHOR_Y * (1 - hammer.anvilScaleY);
      anvilGroupRef.current.setAttribute(
        'transform',
        `translate(0, ${anchoredTy.toFixed(2)}) scale(1, ${hammer.anvilScaleY.toFixed(4)})`
      );
    }

    if (morph.useAnalyticPaths) {
      if (upperPolygonRef.current) upperPolygonRef.current.style.display = 'none';
      if (lowerPolygonRef.current) lowerPolygonRef.current.style.display = 'none';
      if (leftAnalyticPathRef.current) leftAnalyticPathRef.current.style.display = '';
      if (rightAnalyticPathRef.current) rightAnalyticPathRef.current.style.display = '';
    } else {
      if (leftAnalyticPathRef.current) {
        leftAnalyticPathRef.current.style.display = 'none';
      }
      if (rightAnalyticPathRef.current) {
        rightAnalyticPathRef.current.style.display = 'none';
      }

      const upperPoints = verticesToPolygonPoints(morph.upperLeftVertices);
      const lowerPoints = verticesToPolygonPoints(morph.lowerRightVertices);
      const seamStroke = morph.showSeamStroke ? '#191817' : 'none';
      const seamWidth = morph.showSeamStroke ? '1.2' : '0';

      if (upperPolygonRef.current) {
        upperPolygonRef.current.style.display = '';
        upperPolygonRef.current.setAttribute('points', upperPoints);
        upperPolygonRef.current.setAttribute('stroke', seamStroke);
        upperPolygonRef.current.setAttribute('stroke-width', seamWidth);
      }

      if (lowerPolygonRef.current) {
        lowerPolygonRef.current.style.display = '';
        lowerPolygonRef.current.setAttribute('points', lowerPoints);
        lowerPolygonRef.current.setAttribute('stroke', seamStroke);
        lowerPolygonRef.current.setAttribute('stroke-width', seamWidth);
      }
    }

    if (fractureLineRef.current) {
      fractureLineRef.current.setAttribute('opacity', morph.fractureOpacity.toFixed(4));
    }

    if (sweepArcRef.current) {
      sweepArcRef.current.setAttribute('opacity', hammer.sweepArcOpacity.toFixed(4));
    }

    if (hammerGroupRef.current) {
      hammerGroupRef.current.setAttribute(
        'transform',
        `translate(${hammer.gx.toFixed(2)}, ${hammer.gy.toFixed(2)}) rotate(${hammer.deg.toFixed(2)})`
      );
      hammerGroupRef.current.setAttribute('opacity', hammer.opacity.toFixed(4));
    }

    if (sparkCircleRef.current) {
      sparkCircleRef.current.setAttribute('cy', spark.cy.toFixed(2));
      sparkCircleRef.current.setAttribute(
        'r',
        (spark.visible ? spark.radius : 0).toFixed(2)
      );
      sparkCircleRef.current.setAttribute('opacity', spark.visible ? '1' : '0');
    }

    if (sparkCoreRef.current) {
      sparkCoreRef.current.setAttribute('cy', spark.cy.toFixed(2));
      sparkCoreRef.current.setAttribute(
        'r',
        (spark.visible ? spark.coreRadius : 0).toFixed(2)
      );
      sparkCoreRef.current.setAttribute(
        'opacity',
        (spark.visible ? spark.coreOpacity : 0).toFixed(4)
      );
    }

    if (sparkRippleRef.current) {
      sparkRippleRef.current.setAttribute('cy', spark.cy.toFixed(2));
      sparkRippleRef.current.setAttribute('r', spark.rippleRadius.toFixed(2));
      sparkRippleRef.current.setAttribute(
        'stroke-width',
        spark.rippleStrokeWidth.toFixed(2)
      );
      sparkRippleRef.current.setAttribute('opacity', spark.rippleOpacity.toFixed(4));
    }
  }, []);

  useEffect(() => {
    if (isSuppressedOverlayOnLaunch || isDoneRef.current) return;

    if (decisionRef.current === null) {
      let sessionSeen = false;
      try {
        sessionSeen = window.sessionStorage.getItem(FORGE_SPLASH_SESSION_KEY) === '1';
      } catch (err) {
        console.warn('[PwaForgeSplash] unable to read sessionStorage:', err);
      }

      const forceSplash =
        new URLSearchParams(window.location.search).get('splash') === '1';
      forceSplashRef.current = forceSplash;

      const shouldPlay = shouldPlayForgeSplash({
        search: window.location.search,
        pathname: window.location.pathname,
        isStandalone: isStandalonePwa(),
        isWebDriver: Boolean(window.navigator.webdriver),
        prefersReducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)')
          .matches,
        sessionSeen,
      });

      decisionRef.current = shouldPlay;

      if (shouldPlay) {
        try {
          window.sessionStorage.setItem(FORGE_SPLASH_SESSION_KEY, '1');
        } catch (err) {
          console.warn('[PwaForgeSplash] unable to persist sessionStorage:', err);
        }
      }
    }

    if (!decisionRef.current) {
      isDoneRef.current = true;
      document.documentElement.classList.add('ff-skip-splash');
      setPhase('done');

      if (mode === 'launch-route') {
        if (!didRedirectRef.current) {
          didRedirectRef.current = true;
          router.replace('/');
        }
        launchFallbackTimerRef.current = window.setTimeout(() => {
          if (isStillOnLaunchPath()) {
            window.location.replace('/');
          }
        }, LAUNCH_ROUTE_FALLBACK_MS);
      }

      return () => {
        clearAllTimers();
      };
    }

    if (curtainRef.current) {
      curtainRef.current.style.animation = 'none';
    }

    if (forceSplashRef.current) {
      document.documentElement.classList.remove('ff-skip-splash');
      document.documentElement.classList.add('ff-force-splash');
    }

    isFadingRef.current = false;
    progressRef.current = 0;

    applyFrame(0);
    const startTime = performance.now();

    const tick = (now: number) => {
      if (isFadingRef.current || isDoneRef.current) return;
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / DURATION_MS);
      progressRef.current = t;
      applyFrame(t);

      if (t < 1) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = null;
        if (mode === 'overlay') {
          holdTimerRef.current = window.setTimeout(() => {
            beginFade();
          }, HOLD_MS);
        }
      }
    };

    rafIdRef.current = window.requestAnimationFrame(tick);

    if (mode === 'launch-route') {
      router.prefetch('/');
      launchRedirectTimerRef.current = window.setTimeout(() => {
        if (didRedirectRef.current) return;
        didRedirectRef.current = true;
        document.documentElement.classList.add('ff-skip-splash');
        document.documentElement.classList.remove('ff-force-splash');
        clearNonFallbackTimers();
        router.replace('/');
      }, LAUNCH_ROUTE_REDIRECT_MS);
      launchFallbackTimerRef.current = window.setTimeout(() => {
        if (isStillOnLaunchPath()) {
          window.location.replace('/');
        }
      }, LAUNCH_ROUTE_FALLBACK_MS);
    } else {
      failsafeTimerRef.current = window.setTimeout(() => {
        finishAndCleanup();
      }, FAILSAFE_UNMOUNT_MS);
    }

    return () => {
      clearAllTimers();
    };
  }, [
    isSuppressedOverlayOnLaunch,
    mode,
    router,
    applyFrame,
    beginFade,
    finishAndCleanup,
    clearNonFallbackTimers,
    clearAllTimers,
  ]);

  const handleOverlayClick = useCallback(() => {
    if (mode !== 'overlay') return;
    if (progressRef.current > 0.55) {
      beginFade();
    }
  }, [mode, beginFade]);

  if (phase === 'done') {
    return null;
  }

  return (
    <div
      ref={curtainRef}
      id="ff-forge-boot-curtain"
      data-testid="pwa-forge-splash"
      aria-hidden="true"
      onClick={handleOverlayClick}
      className={`fixed inset-0 z-[120] flex items-center justify-center bg-[#F6F4EF] transition-opacity duration-[220ms] ease-out ${
        phase === 'fading' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <svg
        viewBox="0 0 1000 1000"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="h-[min(78vw,340px)] w-[min(78vw,340px)] max-h-[72vh] overflow-visible"
      >
        <g ref={anvilGroupRef} transform="translate(0, 0) scale(1, 1)">
          <polygon
            ref={upperPolygonRef}
            points={INITIAL_FRAME_0_POSE.upperPolygonPoints}
            fill="#191817"
            stroke="#191817"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <polygon
            ref={lowerPolygonRef}
            points={INITIAL_FRAME_0_POSE.lowerPolygonPoints}
            fill="#191817"
            stroke="#191817"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            ref={leftAnalyticPathRef}
            d={DOUBLE_F_LEFT_PATH}
            fill="#191817"
            style={{ display: 'none' }}
          />
          <path
            ref={rightAnalyticPathRef}
            d={DOUBLE_F_RIGHT_PATH}
            fill="#191817"
            style={{ display: 'none' }}
          />
          <line
            ref={fractureLineRef}
            x1="595"
            y1="470"
            x2="370"
            y2="695"
            stroke="#C84B31"
            strokeWidth="6"
            strokeLinecap="round"
            opacity="0"
          />
        </g>

        <path
          ref={sweepArcRef}
          d="M 390 190 A 290 290 0 0 1 505 445"
          stroke="#191817"
          strokeWidth="14"
          strokeLinecap="round"
          fill="none"
          opacity="0"
        />

        <g
          ref={hammerGroupRef}
          transform={INITIAL_HAMMER_TRANSFORM}
          opacity={INITIAL_HAMMER_OPACITY}
        >
          <rect x="-252" y="-11" width="256" height="22" rx="9" fill="#2A2724" />
          <rect x="-230" y="-13" width="10" height="26" rx="2" fill="#6E6A63" />
          <path d={HAMMER_HEAD_PATH} fill="#191817" />
        </g>

        <circle
          ref={sparkRippleRef}
          cx="500"
          cy="470"
          r="95"
          fill="none"
          stroke="#C84B31"
          strokeWidth="2.5"
          opacity="0"
        />
        <circle ref={sparkCircleRef} cx="500" cy="470" r="0" fill="#C84B31" opacity="0" />
        <circle ref={sparkCoreRef} cx="500" cy="470" r="0" fill="#FAF6F0" opacity="0" />
      </svg>
    </div>
  );
}
