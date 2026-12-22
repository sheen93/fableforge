'use client';

import { useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Gift,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  SPARK_CREDIT_PACKS,
  WELCOME_SPARK_GRANT,
  formatSparkCredits,
} from '@/lib/forge/spark-credit-pricing';
import {
  useSparkWallet,
  type SparkCheckoutNotice,
} from '@/lib/forge/use-spark-wallet';
import type {
  SparkLedgerEntryType,
  SparkPaymentProvider,
} from '@/lib/types/spark-credits.types';

export interface SparkTopUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenByokVault?: () => void;
  requiredCreditsHint?: number | null;
  paymentProvider?: SparkPaymentProvider;
  isSandboxMode?: boolean;
  checkoutNotice?: SparkCheckoutNotice;
  onDismissCheckoutNotice?: () => void;
}

const LEDGER_ENTRY_LABELS: Record<SparkLedgerEntryType, string> = {
  welcome_grant: 'Welcome Grant',
  pack_purchase: 'Pack Purchase',
  pack_refund: 'Pack Refund',
  render_hold: 'In-Flight Hold',
  render_settle: 'Render Settled',
  render_release: 'Auto-Refund',
  curator_grant: 'Curator Grant',
};

function formatLedgerTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function SparkTopUpModal({
  isOpen,
  onClose,
  onOpenByokVault,
  requiredCreditsHint = null,
  paymentProvider: paymentProviderProp,
  isSandboxMode: isSandboxModeProp,
  checkoutNotice: checkoutNoticeProp,
  onDismissCheckoutNotice,
}: SparkTopUpModalProps) {
  const titleId = useId();
  const [activityOpen, setActivityOpen] = useState(false);

  const {
    wallet,
    loading,
    error,
    paymentProvider: hookPaymentProvider,
    isSandboxMode: hookIsSandboxMode,
    verifyingSession,
    checkoutNotice: hookCheckoutNotice,
    dismissCheckoutNotice: hookDismissCheckoutNotice,
    refreshWallet,
    claimWelcomeSpark,
    startPackCheckout,
    claimingWelcome,
    checkoutPackSlug,
    actionMessage,
    actionTone,
    clearActionFeedback,
  } = useSparkWallet({ enabled: isOpen });

  useEffect(() => {
    if (!isOpen) return;
    clearActionFeedback();
    void refreshWallet(true);
  }, [clearActionFeedback, isOpen, refreshWallet]);

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const availableCredits = wallet?.availableCredits ?? 0;
  const heldCredits = wallet?.heldCredits ?? 0;
  const effectivePaymentProvider: SparkPaymentProvider =
    paymentProviderProp && paymentProviderProp !== 'none'
      ? paymentProviderProp
      : hookPaymentProvider;
  const effectiveIsSandboxMode =
    typeof isSandboxModeProp === 'boolean'
      ? isSandboxModeProp || hookIsSandboxMode
      : hookIsSandboxMode;
  const effectiveCheckoutNotice =
    checkoutNoticeProp !== undefined ? checkoutNoticeProp : hookCheckoutNotice;
  const handleDismissCheckoutNotice =
    onDismissCheckoutNotice ?? hookDismissCheckoutNotice;
  const hasHintShortfall =
    typeof requiredCreditsHint === 'number' &&
    Number.isFinite(requiredCreditsHint) &&
    requiredCreditsHint > availableCredits;
  const shortfallAmount = hasHintShortfall
    ? Math.max(1, Math.round(requiredCreditsHint - availableCredits))
    : 0;
  const showWelcomeCard = Boolean(
    wallet &&
      wallet.schemaApplied &&
      wallet.welcomeEligible &&
      !wallet.welcomeGrantClaimed
  );
  const recentLedger = wallet?.ledger.slice(0, 20) ?? [];

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <button
        type="button"
        aria-label="Close Spark Credits modal"
        onClick={onClose}
        className="fixed inset-0 bg-[#191817]/45 backdrop-blur-[2px] cursor-default"
      />

      <div className="relative z-10 flex w-full max-w-2xl max-h-[92vh] flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-[#E2DFD7] bg-[#F6F4EF] shadow-2xl">
        {/* Header */}
        <header className="border-b border-[#E2DFD7] bg-[#FFFFFF] px-4 py-4 sm:px-6 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/25 bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#C84B31]">
                  <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Bifrost Managed Wallet</span>
                </div>
                {effectiveIsSandboxMode && (
                  <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#6E6A63]">
                    Sandbox Test Mode
                  </span>
                )}
              </div>
              <h2
                id={titleId}
                className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.015em] text-[#191817]"
              >
                Spark Credits
              </h2>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                Render Gemini Omni 1.2 &amp; Seedance with zero API keys. Failed upstream renders refund automatically.
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void refreshWallet(true)}
                disabled={loading}
                aria-label="Refresh Spark balance"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817] disabled:opacity-50 transition-colors"
              >
                <RefreshCw
                  className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Spark Credits dialog"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Balance Summary */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Available
              </span>
              <span className="inline-flex items-center gap-1 text-base font-semibold tabular-nums text-[#191817]">
                <span>{formatSparkCredits(availableCredits)}</span>
                <span aria-hidden="true">⚡</span>
              </span>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                In-Flight Held
              </span>
              <span className="inline-flex items-center gap-1 text-base font-semibold tabular-nums text-[#6E6A63]">
                <span>{formatSparkCredits(heldCredits)}</span>
                <span aria-hidden="true">⚡</span>
              </span>
            </div>
          </div>

          {hasHintShortfall && requiredCreditsHint !== null && (
            <div className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-1 text-[11px] font-semibold tabular-nums text-[#C84B31]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                This shot needs {formatSparkCredits(requiredCreditsHint)} ⚡ ({formatSparkCredits(shortfallAmount)} ⚡ more)
              </span>
            </div>
          )}
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 space-y-4">
          {loading && !wallet && (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 text-xs text-[#6E6A63]">
              <Loader2 className="h-4 w-4 animate-spin text-[#C84B31]" aria-hidden="true" />
              <span>Loading Spark Credits wallet...</span>
            </div>
          )}

          {verifyingSession && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 py-2.5 text-xs text-[#6E6A63]"
            >
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#C84B31]" aria-hidden="true" />
              <span>Confirming your Stripe Spark Pack…</span>
            </div>
          )}

          {effectiveCheckoutNotice && (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-xl border pl-3.5 pr-1.5 py-1.5 text-xs leading-relaxed ${
                effectiveCheckoutNotice.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
              }`}
            >
              <div className="flex min-w-0 items-start gap-2 py-1">
                {effectiveCheckoutNotice.tone === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#6E6A63]" aria-hidden="true" />
                )}
                <span>{effectiveCheckoutNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={handleDismissCheckoutNotice}
                aria-label="Dismiss checkout notice"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-current opacity-75 hover:opacity-100 hover:bg-[#191817]/5 transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {actionMessage && (
            <div
              role={actionTone === 'error' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                actionTone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : actionTone === 'error'
                    ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
                    : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
              }`}
            >
              {actionTone === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>{actionMessage}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3.5 py-2.5 text-xs text-[#C84B31]"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void refreshWallet(true)}
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-[#C84B31]/35 bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#C84B31] hover:bg-[#FBF1EE] transition-colors"
              >
                Retry
              </button>
            </div>
          )}

          {/* Welcome Grant Card */}
          {showWelcomeCard && (
            <section className="rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/65 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#3B6E5C]">
                  <Gift className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>One-Time Welcome Grant</span>
                </div>
                <p className="text-sm font-semibold text-[#191817]">
                  Claim {WELCOME_SPARK_GRANT} Free Welcome Spark
                </p>
                <p className="text-xs leading-relaxed text-[#6E6A63]">
                  Enough for two 5s draft renders on Seedance Lite (480p) or Gemini Omni (360p) — no credit card required.
                </p>
              </div>
              <button
                type="button"
                disabled={claimingWelcome}
                onClick={() => void claimWelcomeSpark()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity whitespace-nowrap"
              >
                {claimingWelcome ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Claiming...</span>
                  </>
                ) : (
                  <>
                    <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Claim {WELCOME_SPARK_GRANT} Free Welcome Spark</span>
                  </>
                )}
              </button>
            </section>
          )}

          {/* Schema Not Ready Notice */}
          {wallet && !wallet.schemaApplied && !loading && (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#ECE9E1]/80 px-4 py-3 text-xs leading-relaxed text-[#6E6A63]">
              Spark Credits wallet is coming online shortly. Personal API keys continue to work at $0 forever.
            </div>
          )}

          {/* Signed-Out Notice */}
          {!wallet && !loading && !error && (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#ECE9E1]/80 px-4 py-3 text-xs leading-relaxed text-[#6E6A63]">
              Sign in to claim your welcome Spark or top up packs. Personal API keys stay $0 forever.
            </div>
          )}

          {/* 3 Credit Pack Cards */}
          <section aria-label="Spark Credit Packs" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Pre-Paid Spark Packs
              </h3>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#3B6E5C]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Unused Spark never expires</span>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {SPARK_CREDIT_PACKS.map((pack) => {
                const isCheckingOut = checkoutPackSlug === pack.slug;
                const disablePack =
                  checkoutPackSlug !== null ||
                  (wallet !== null && !wallet.schemaApplied);

                return (
                  <article
                    key={pack.slug}
                    className={`flex flex-col justify-between rounded-2xl border bg-[#FFFFFF] p-4 space-y-3 min-w-0 ${
                      pack.slug === 'spark_director_25'
                        ? 'border-[#191817]/35 shadow-sm'
                        : 'border-[#E2DFD7]'
                    }`}
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2 min-h-[20px]">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                          {pack.label}
                        </span>
                        {pack.badgeText ? (
                          <span className="rounded-full bg-[#FBF1EE] px-2 py-0.5 text-[10px] font-semibold text-[#C84B31] whitespace-nowrap">
                            {pack.badgeText}
                          </span>
                        ) : null}
                      </div>

                      <p className="font-serif text-xl font-medium tabular-nums text-[#191817] leading-snug">
                        {pack.priceUsdLabel} · {formatSparkCredits(pack.credits)} ⚡
                      </p>

                      <p className="text-xs leading-relaxed text-[#6E6A63]">
                        {pack.shotYieldLabel}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={disablePack}
                      onClick={() => void startPackCheckout(pack.slug)}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45 transition-opacity"
                    >
                      {isCheckingOut ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Opening Checkout...</span>
                        </>
                      ) : (
                        <span>Get Pack</span>
                      )}
                    </button>
                  </article>
                );
              })}
            </div>

            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[#6E6A63]">
              <ShieldCheck
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                aria-hidden="true"
              />
              <span>
                {effectivePaymentProvider === 'stripe'
                  ? 'Secure one-time checkout via Stripe · Non-expiring Spark Credits · Automatic refund on failed renders'
                  : 'Secure one-time checkout · Non-expiring Spark Credits · Automatic refund on failed renders'}
              </span>
            </p>
          </section>

          {/* Transparent BYOK Footer Note */}
          <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0 text-xs text-[#6E6A63]">
              <KeyRound className="h-4 w-4 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
              <span>Prefer using your own API key? BYOK stays $0 forever.</span>
            </div>
            {onOpenByokVault ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenByokVault();
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors whitespace-nowrap"
              >
                <span>Open BYOK Vault</span>
              </button>
            ) : null}
          </div>

          {/* Collapsible Recent Spark Activity */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] px-4 py-1">
            <button
              type="button"
              aria-expanded={activityOpen}
              onClick={() => setActivityOpen((prev) => !prev)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[#191817]"
            >
              <span className="inline-flex items-center gap-2">
                <span>Recent Spark Activity</span>
                <span className="rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#6E6A63]">
                  {recentLedger.length}
                </span>
              </span>
              {activityOpen ? (
                <ChevronUp className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              )}
            </button>

            {activityOpen && (
              <div className="border-t border-[#E2DFD7] py-3 space-y-2">
                {recentLedger.length === 0 ? (
                  <p className="text-xs text-[#6E6A63] py-1">
                    No Spark ledger transactions yet. Grants, holds, settlements, and automatic refunds appear here.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E2DFD7]/80">
                    {recentLedger.map((entry) => {
                      const isPositive =
                        entry.entry_type === 'welcome_grant' ||
                        entry.entry_type === 'pack_purchase' ||
                        entry.entry_type === 'render_release' ||
                        entry.entry_type === 'curator_grant' ||
                        entry.credits_delta > 0;
                      const deltaPrefix = entry.credits_delta > 0 ? '+' : '';
                      const label =
                        LEDGER_ENTRY_LABELS[entry.entry_type] ?? entry.entry_type;

                      return (
                        <li
                          key={entry.id}
                          className="flex items-start justify-between gap-3 py-2.5 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold text-[#191817]">
                              {label}
                            </p>
                            {entry.note ? (
                              <p className="text-[11px] text-[#6E6A63] break-words">
                                {entry.note}
                              </p>
                            ) : null}
                            <p className="text-[10px] tabular-nums text-[#6E6A63]/85">
                              {formatLedgerTimestamp(entry.created_at)}
                            </p>
                          </div>

                          <div className="shrink-0 text-right space-y-0.5 tabular-nums">
                            <p
                              className={`font-semibold ${
                                isPositive ? 'text-[#3B6E5C]' : 'text-[#191817]'
                              }`}
                            >
                              {entry.credits_delta === 0
                                ? '0 ⚡'
                                : `${deltaPrefix}${formatSparkCredits(entry.credits_delta)} ⚡`}
                            </p>
                            <p className="text-[10px] text-[#6E6A63]">
                              Bal {formatSparkCredits(entry.available_after)}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
