'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { HelpCircle, Loader2, X } from 'lucide-react';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';
import { GUIDE_OPEN_EVENT } from '@/lib/guide/field-guide-schema';
import {
  FORGE_ODIN_OPEN_EVENT,
  GLOBAL_ODIN_TOGGLE_EVENT,
} from '@/lib/odin/odin-events';

const OdinCounselChatPanel = dynamic(
  () =>
    import('@/components/studio/forge/odin/OdinCounselChatPanel').then(
      (m) => m.OdinCounselChatPanel
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-1 min-h-0 items-center justify-center bg-[#F6F4EF] p-6 text-xs font-semibold text-[#6E6A63]">
        <Loader2
          className="mr-2 h-4 w-4 animate-spin text-[#C84B31]"
          aria-hidden="true"
        />
        <span>Opening Ask Odin…</span>
      </div>
    ),
  }
);

export interface GlobalOdinShellProps {
  isAuthenticated: boolean;
  hasOpsAccess?: boolean;
  isCurator?: boolean;
  makerLevel?: number;
}

function isEditableElementInsideOtherDialog(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const isEditable =
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable;
  if (!isEditable) return false;
  const dialog = target.closest('[role="dialog"]');
  if (!dialog) return false;
  return dialog.getAttribute('aria-label') !== 'Ask Odin Global Navigator';
}

export function GlobalOdinShell({
  isAuthenticated,
  hasOpsAccess = false,
  isCurator = false,
  makerLevel = 1,
}: GlobalOdinShellProps) {
  const pathname = usePathname() || '/';
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [isCompactKeyboard, setIsCompactKeyboard] = useState<boolean>(false);
  const [isDesktopRail, setIsDesktopRail] = useState<boolean>(false);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    setIsCompactKeyboard(false);
  }, []);

  const handleOpenFieldGuide = useCallback(() => {
    setIsOpen(false);
    setIsCompactKeyboard(false);
    window.dispatchEvent(new CustomEvent(GUIDE_OPEN_EVENT));
  }, []);

  const triggerToggleOrDeferToForge = useCallback(() => {
    const forgeOdinHost = document.querySelector('[data-forge-odin-host="true"]');
    if (forgeOdinHost) {
      setIsOpen(false);
      setIsCompactKeyboard(false);
      window.dispatchEvent(new CustomEvent(FORGE_ODIN_OPEN_EVENT));
      return;
    }
    setIsOpen((prev) => {
      if (prev) {
        setIsCompactKeyboard(false);
      }
      return !prev;
    });
  }, []);

  // Track lg breakpoint so desktop 430px rail uses compact controls while mobile keeps kb-open detection
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => {
      setIsDesktopRail(mq.matches);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => {
      mq.removeEventListener('change', sync);
    };
  }, []);

  // Listen for global header button event & Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const handleToggleEvent = () => {
      triggerToggleOrDeferToForge();
    };

    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (isOpen) {
          event.preventDefault();
          handleClose();
          return;
        }
        if (isEditableElementInsideOtherDialog(event.target)) {
          return;
        }
        event.preventDefault();
        triggerToggleOrDeferToForge();
        return;
      }

      if (event.key === 'Escape' && isOpen) {
        event.preventDefault();
        handleClose();
      }
    };

    window.addEventListener(GLOBAL_ODIN_TOGGLE_EVENT, handleToggleEvent);
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener(GLOBAL_ODIN_TOGGLE_EVENT, handleToggleEvent);
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [handleClose, isOpen, triggerToggleOrDeferToForge]);

  // Lock body scroll while global overlay is open and restore cleanly on close/unmount
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Close global shell if a /forge host mounts while open (prevent duplicate drawers)
  useEffect(() => {
    if (!isOpen) return;
    const forgeOdinHost = document.querySelector('[data-forge-odin-host="true"]');
    if (forgeOdinHost) {
      setIsOpen(false);
      setIsCompactKeyboard(false);
    }
  }, [isOpen, pathname]);

  if (!isOpen) return null;

  const compactRouteLabel =
    pathname.length > 22 ? `${pathname.slice(0, 21)}…` : pathname;

  return (
    <div
      className="fixed inset-0 z-[75] flex h-[100dvh] max-h-[100dvh] justify-end overflow-hidden bg-[#191817]/35 backdrop-blur-[2px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ask Odin Global Navigator"
        data-testid="global-odin-shell"
        className="flex h-[100dvh] max-h-[100dvh] w-full min-h-0 flex-col overflow-hidden border-l border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] shadow-[-12px_0_32px_rgba(25,24,23,0.14)] lg:max-w-[430px]"
      >
        {/* Single-row <= 50px Warm Gallery Header */}
        <header className="flex h-[48px] max-h-[50px] shrink-0 items-center justify-between gap-2 border-b border-[#E2DFD7] bg-[#FFFFFF] px-3 py-0.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E2DFD7] bg-[#F6F4EF]">
              <OdinIrisIcon size={17} />
            </span>
            <h2 className="truncate font-serif text-sm font-medium tracking-tight text-[#191817] sm:text-base">
              Ask Odin
            </h2>
            {!isCompactKeyboard && (
              <span
                className="inline-flex min-w-0 max-w-[116px] items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]"
                title={pathname}
              >
                <span className="truncate">{compactRouteLabel}</span>
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="odin-open-field-guide-btn"
              aria-label="Open 4-Card Quick Field Guide"
              title="Open 4-Card Quick Field Guide"
              onClick={handleOpenFieldGuide}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-0 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors sm:px-3"
            >
              <HelpCircle className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
              <span className="hidden sm:inline">Guide</span>
            </button>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Close Ask Odin"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="flex flex-1 min-h-0 flex-col overflow-hidden [&_button[class*='text-[#6E6A63]']]:text-[#57534E]! [&_span[class*='bg-[#ECE9E1]'][class*='text-[#6E6A63]']]:text-[#57534E]! [&_button[class*='bg-[#FBF1EE]'][class*='text-[#C84B31]']]:text-[#A63A22]! [&_button[class*='bg-[#FFFFFF]'][class*='text-[#C84B31]']]:text-[#A63A22]! [&_div[class*='bg-[#FBF1EE]'][class*='text-[#C84B31]']]:text-[#A63A22]! [&_p[class*='text-[#C84B31]']]:text-[#A63A22]! [&_input::placeholder]:text-[#57534E]! [&_textarea::placeholder]:text-[#57534E]!">
          <OdinCounselChatPanel
            initialLensMode="app_guide"
            isDocked={isDesktopRail}
            isAuthenticated={isAuthenticated}
            hasOpsAccess={hasOpsAccess}
            isCurator={isCurator}
            makerLevel={makerLevel}
            currentPathname={pathname}
            onRequestCloseShell={handleClose}
            onKeyboardCompactChange={setIsCompactKeyboard}
          />
        </div>
      </div>
    </div>
  );
}
