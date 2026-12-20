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
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          registration.update().catch((err) => {
            console.warn('[PWA] service worker update check skipped:', err);
          });
        })
        .catch((err) => {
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
    <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] left-4 right-4 z-40 md:hidden print:hidden">
      <div className="mx-auto max-w-md flex items-center justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-white/95 px-3.5 py-2.5 shadow-[0_8px_28px_rgba(25,24,23,0.10)] backdrop-blur-md">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[#191817]">Install FableForge</p>
          {showIosHint ? (
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#6E6A63]">
              Tap <Share className="inline h-3.5 w-3.5 text-[#C84B31]" /> then{' '}
              <span className="font-medium text-[#191817]">Add to Home Screen</span>
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-[#6E6A63]">
              Editorial cinema folio &amp; 1-tap vault access
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {deferredPrompt && (
            <button
              type="button"
              onClick={triggerInstall}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <Download className="h-3.5 w-3.5" />
              Install App
            </button>
          )}
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Dismiss install banner"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63] hover:text-[#191817] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
