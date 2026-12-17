'use client';

import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

const DISMISS_KEY = 'fableforge_pwa_install_dismissed_v1';

export function PwaRegistrar() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const wasDismissed = window.localStorage.getItem(DISMISS_KEY) === '1';
    setDismissed(wasDismissed);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('[PWA] service worker registration skipped:', err);
      });
    }

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    const ua = window.navigator.userAgent.toLowerCase();
    const isIosSafari =
      /iphone|ipad|ipod/.test(ua) && /safari/.test(ua) && !/crios|fxios|edgios/.test(ua);

    if (isIosSafari && !isStandalone && !wasDismissed) {
      setShowIosHint(true);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, []);

  const dismissBanner = () => {
    setDismissed(true);
    setShowIosHint(false);
    setDeferredPrompt(null);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch (err) {
      console.warn('[PWA] unable to persist dismiss preference:', err);
    }
  };

  const triggerInstall = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } catch (err) {
      console.warn('[PWA] install prompt error:', err);
    }
  };

  if (dismissed || (!deferredPrompt && !showIosHint)) {
    return null;
  }

  return (
    <div className="fixed bottom-20 left-3 right-3 z-40 md:hidden">
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#F59E0B]/40 bg-[#161B26]/95 px-3.5 py-2.5 shadow-2xl backdrop-blur-md">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[#F8FAFC]">Install FableForge App</p>
          {showIosHint ? (
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#94A3B8]">
              Tap <Share className="inline h-3.5 w-3.5 text-[#F59E0B]" /> then{' '}
              <span className="font-medium text-[#F8FAFC]">Add to Home Screen</span>
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-[#94A3B8]">
              Full-screen cinema & 1-tap vault access
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {deferredPrompt && (
            <button
              type="button"
              onClick={triggerInstall}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-3 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90"
            >
              <Download className="h-3.5 w-3.5" />
              Install
            </button>
          )}
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Dismiss install banner"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#1E2433] text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
