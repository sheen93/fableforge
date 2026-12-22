'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatSparkCredits } from '@/lib/forge/spark-credit-pricing';
import type {
  SparkCreditWalletSummary,
  SparkLedgerRow,
  SparkPackSlug,
  SparkPaymentProvider,
  SparkWalletApiResponse,
} from '@/lib/types/spark-credits.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export const SPARK_WALLET_UPDATED_EVENT = 'fableforge:spark-wallet-updated';

export type SparkWalletActionTone = 'success' | 'info' | 'error';

export type SparkCheckoutNotice = {
  tone: 'success' | 'neutral';
  message: string;
} | null;

export interface UseSparkWalletOptions {
  enabled?: boolean;
}

export interface ClaimWelcomeSparkResult {
  ok: boolean;
  creditsGranted?: number;
  message?: string;
}

export interface StartPackCheckoutResult {
  ok: boolean;
  configured?: boolean;
  checkoutUrl?: string;
  provider?: SparkPaymentProvider;
  message?: string;
}

export interface UseSparkWalletReturn {
  wallet: SparkCreditWalletSummary | null;
  loading: boolean;
  error: string | null;
  paymentProvider: SparkPaymentProvider;
  isSandboxMode: boolean;
  verifyingSession: boolean;
  checkoutNotice: SparkCheckoutNotice;
  dismissCheckoutNotice: () => void;
  verifyCheckoutSession: (sessionId: string) => Promise<void>;
  refreshWallet: (force?: boolean) => Promise<SparkCreditWalletSummary | null>;
  claimWelcomeSpark: () => Promise<ClaimWelcomeSparkResult>;
  startPackCheckout: (packSlug: SparkPackSlug) => Promise<StartPackCheckoutResult>;
  claimingWelcome: boolean;
  checkoutPackSlug: SparkPackSlug | null;
  actionMessage: string | null;
  actionTone: SparkWalletActionTone | null;
  clearActionFeedback: () => void;
}

interface ClaimWelcomeApiResponse {
  ok?: boolean;
  creditsGranted?: number;
  availableCredits?: number;
  heldCredits?: number;
  welcomeGrantClaimed?: boolean;
  welcomeEligible?: boolean;
  wallet?: Partial<SparkCreditWalletSummary>;
  message?: string;
  error?: string;
}

interface CheckoutApiResponse {
  ok?: boolean;
  configured?: boolean;
  checkoutUrl?: string;
  provider?: SparkPaymentProvider;
  message?: string;
  error?: string;
}

interface VerifySessionApiResponse {
  ok?: boolean;
  status?: string;
  creditsAdded?: number;
  creditsGranted?: number;
  credits?: number;
  wallet?: Partial<SparkCreditWalletSummary>;
  message?: string;
  error?: string;
}

interface SharedWalletSnapshot {
  wallet: SparkCreditWalletSummary | null;
  loading: boolean;
  error: string | null;
  verifyingSession: boolean;
  checkoutNotice: SparkCheckoutNotice;
}

const STRIPE_SESSION_ID_REGEX = /^cs_(?:test|live)_[A-Za-z0-9]+$/;
const processedStripeSessionIds = new Set<string>();
let handledCancelReturn = false;

let sharedWallet: SparkCreditWalletSummary | null = null;
let sharedLoading = false;
let sharedError: string | null = null;
let sharedVerifyingSession = false;
let sharedCheckoutNotice: SparkCheckoutNotice = null;
let hasFetchedOnce = false;
let inFlightFetch: Promise<SparkCreditWalletSummary | null> | null = null;
let globalEventBound = false;
let suppressSelfEventOnce = false;

const snapshotListeners = new Set<(snap: SharedWalletSnapshot) => void>();

function emitSnapshot(): void {
  const snap: SharedWalletSnapshot = {
    wallet: sharedWallet,
    loading: sharedLoading,
    error: sharedError,
    verifyingSession: sharedVerifyingSession,
    checkoutNotice: sharedCheckoutNotice,
  };
  snapshotListeners.forEach((listener) => {
    listener(snap);
  });
}

function setSharedCheckoutNotice(notice: SparkCheckoutNotice): void {
  sharedCheckoutNotice = notice;
  emitSnapshot();
}

function normalizePaymentProvider(
  value: unknown,
  fallback: SparkPaymentProvider = 'none'
): SparkPaymentProvider {
  if (value === 'stripe' || value === 'lemonsqueezy' || value === 'none') {
    return value;
  }
  return fallback;
}

function toFiniteNonNegative(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.round(value));
}

function sanitizeLedgerRows(raw: unknown): SparkLedgerRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: SparkLedgerRow[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const row = item as Partial<SparkLedgerRow>;
    if (typeof row.id !== 'string' || typeof row.entry_type !== 'string') {
      continue;
    }
    rows.push({
      id: row.id,
      entry_type: row.entry_type,
      credits_delta:
        typeof row.credits_delta === 'number' && Number.isFinite(row.credits_delta)
          ? Math.round(row.credits_delta)
          : 0,
      available_after: toFiniteNonNegative(row.available_after),
      held_after: toFiniteNonNegative(row.held_after),
      reference_id: typeof row.reference_id === 'string' ? row.reference_id : null,
      note: typeof row.note === 'string' ? row.note : null,
      created_at:
        typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    });
  }
  return rows.slice(0, 20);
}

function normalizeWalletSummary(
  raw: Partial<SparkWalletApiResponse | SparkCreditWalletSummary>,
  fallback?: SparkCreditWalletSummary | null
): SparkCreditWalletSummary {
  return {
    availableCredits: toFiniteNonNegative(
      raw.availableCredits,
      fallback?.availableCredits ?? 0
    ),
    heldCredits: toFiniteNonNegative(raw.heldCredits, fallback?.heldCredits ?? 0),
    lifetimePurchasedCredits: toFiniteNonNegative(
      raw.lifetimePurchasedCredits,
      fallback?.lifetimePurchasedCredits ?? 0
    ),
    lifetimeSpentCredits: toFiniteNonNegative(
      raw.lifetimeSpentCredits,
      fallback?.lifetimeSpentCredits ?? 0
    ),
    welcomeGrantClaimed:
      typeof raw.welcomeGrantClaimed === 'boolean'
        ? raw.welcomeGrantClaimed
        : (fallback?.welcomeGrantClaimed ?? false),
    welcomeEligible:
      typeof raw.welcomeEligible === 'boolean'
        ? raw.welcomeEligible
        : (fallback?.welcomeEligible ?? false),
    schemaApplied:
      typeof raw.schemaApplied === 'boolean'
        ? raw.schemaApplied
        : (fallback?.schemaApplied ?? false),
    managedGeminiAvailable:
      typeof raw.managedGeminiAvailable === 'boolean'
        ? raw.managedGeminiAvailable
        : (fallback?.managedGeminiAvailable ?? false),
    managedSeedanceAvailable:
      typeof raw.managedSeedanceAvailable === 'boolean'
        ? raw.managedSeedanceAvailable
        : (fallback?.managedSeedanceAvailable ?? false),
    checkoutConfigured:
      typeof raw.checkoutConfigured === 'boolean'
        ? raw.checkoutConfigured
        : (fallback?.checkoutConfigured ?? false),
    paymentProvider: normalizePaymentProvider(
      raw.paymentProvider,
      fallback?.paymentProvider ?? 'none'
    ),
    isSandboxMode:
      typeof raw.isSandboxMode === 'boolean'
        ? raw.isSandboxMode
        : (fallback?.isSandboxMode ?? false),
    ledger: Array.isArray(raw.ledger)
      ? sanitizeLedgerRows(raw.ledger)
      : (fallback?.ledger ?? []),
  };
}

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn('[useSparkWallet] Failed parsing JSON response:', err);
    return null;
  }
}

async function fetchSharedSparkWallet(
  force = false
): Promise<SparkCreditWalletSummary | null> {
  if (!force && hasFetchedOnce && !inFlightFetch) {
    return sharedWallet;
  }
  if (inFlightFetch) {
    return inFlightFetch;
  }

  sharedLoading = true;
  if (force) {
    sharedError = null;
  }
  emitSnapshot();

  const request = (async (): Promise<SparkCreditWalletSummary | null> => {
    try {
      const response = await fetch('/api/maker/spark-wallet', {
        method: 'GET',
        cache: 'no-store',
      });

      if (response.status === 401) {
        hasFetchedOnce = true;
        sharedWallet = null;
        sharedError = null;
        return null;
      }

      const data = await readJsonSafe<Partial<SparkWalletApiResponse>>(response);
      if (!response.ok || !data || data.ok === false) {
        hasFetchedOnce = true;
        sharedError =
          typeof data?.error === 'string' && data.error.trim()
            ? data.error.trim()
            : 'Unable to load your Spark Credits wallet right now.';
        return sharedWallet;
      }

      hasFetchedOnce = true;
      sharedWallet = normalizeWalletSummary(data, sharedWallet);
      sharedError = null;
      return sharedWallet;
    } catch (err) {
      console.warn('[useSparkWallet] Spark wallet fetch error:', err);
      hasFetchedOnce = true;
      sharedError = 'Could not reach the Spark Credits wallet service.';
      return sharedWallet;
    } finally {
      sharedLoading = false;
      inFlightFetch = null;
      emitSnapshot();
    }
  })();

  inFlightFetch = request;
  return request;
}

function handleGlobalWalletUpdated(): void {
  if (suppressSelfEventOnce) {
    suppressSelfEventOnce = false;
    return;
  }
  void fetchSharedSparkWallet(true);
}

function ensureGlobalEventListener(): void {
  if (globalEventBound || typeof window === 'undefined') return;
  globalEventBound = true;
  window.addEventListener(SPARK_WALLET_UPDATED_EVENT, handleGlobalWalletUpdated);
}

export function dispatchSparkWalletUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(SPARK_WALLET_UPDATED_EVENT));
}

export function useSparkWallet(
  options?: UseSparkWalletOptions
): UseSparkWalletReturn {
  const enabled = options?.enabled ?? true;
  const [snapshot, setSnapshot] = useState<SharedWalletSnapshot>(() => ({
    wallet: sharedWallet,
    loading: sharedLoading,
    error: sharedError,
    verifyingSession: sharedVerifyingSession,
    checkoutNotice: sharedCheckoutNotice,
  }));
  const [claimingWelcome, setClaimingWelcome] = useState(false);
  const [checkoutPackSlug, setCheckoutPackSlug] = useState<SparkPackSlug | null>(
    null
  );
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionTone, setActionTone] = useState<SparkWalletActionTone | null>(null);

  useEffect(() => {
    ensureGlobalEventListener();
    const listener = (next: SharedWalletSnapshot) => {
      setSnapshot(next);
    };
    snapshotListeners.add(listener);
    setSnapshot({
      wallet: sharedWallet,
      loading: sharedLoading,
      error: sharedError,
      verifyingSession: sharedVerifyingSession,
      checkoutNotice: sharedCheckoutNotice,
    });
    return () => {
      snapshotListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    if (!hasFetchedOnce || inFlightFetch) {
      void fetchSharedSparkWallet(false);
    }
  }, [enabled]);

  const dismissCheckoutNotice = useCallback(() => {
    setSharedCheckoutNotice(null);
  }, []);

  const verifyCheckoutSession = useCallback(async (sessionId: string): Promise<void> => {
    const cleanSessionId = sessionId.trim();
    if (!STRIPE_SESSION_ID_REGEX.test(cleanSessionId)) {
      return;
    }

    sharedVerifyingSession = true;
    emitSnapshot();

    try {
      const response = await fetch('/api/maker/spark-wallet/verify-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: cleanSessionId }),
      });
      const data = await readJsonSafe<VerifySessionApiResponse>(response);

      if (
        response.ok &&
        data?.ok === true &&
        (data.status === 'credited' || data.status === 'already_credited')
      ) {
        if (inFlightFetch) {
          await inFlightFetch;
        }
        await fetchSharedSparkWallet(true);
        suppressSelfEventOnce = true;
        dispatchSparkWalletUpdated();

        const rawCredits =
          typeof data.creditsAdded === 'number' && Number.isFinite(data.creditsAdded)
            ? data.creditsAdded
            : typeof data.creditsGranted === 'number' && Number.isFinite(data.creditsGranted)
              ? data.creditsGranted
              : typeof data.credits === 'number' && Number.isFinite(data.credits)
                ? data.credits
                : 0;
        const formattedCredits = formatSparkCredits(Math.max(0, Math.round(rawCredits)));

        setSharedCheckoutNotice({
          tone: 'success',
          message:
            data.status === 'credited'
              ? rawCredits > 0
                ? 'Spark Pack confirmed — +' +
                  formattedCredits +
                  ' Spark added to your Bifrost wallet.'
                : 'Spark Pack confirmed — Spark added to your Bifrost wallet.'
              : 'Spark Pack already confirmed — your Bifrost wallet is up to date.',
        });
        return;
      }

      if (data?.status === 'pending_payment') {
        setSharedCheckoutNotice({
          tone: 'neutral',
          message:
            'Payment is still confirming. Your Spark balance will update automatically once settled.',
        });
        return;
      }

      const fallbackError =
        typeof data?.error === 'string' && data.error.trim()
          ? data.error.trim()
          : 'Could not confirm checkout right now. Refresh in a moment to check your updated balance.';
      setSharedCheckoutNotice({
        tone: 'neutral',
        message: fallbackError,
      });
    } catch (err) {
      console.warn('[useSparkWallet] Verify checkout session error:', err);
      setSharedCheckoutNotice({
        tone: 'neutral',
        message:
          'Could not confirm checkout right now. Refresh in a moment to check your updated balance.',
      });
    } finally {
      sharedVerifyingSession = false;
      emitSnapshot();
    }
  }, []);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let url: URL;
    try {
      url = new URL(window.location.href);
    } catch (err) {
      console.warn('[useSparkWallet] Unable to parse current URL:', err);
      return;
    }

    const sparkParam = url.searchParams.get('spark');
    if (sparkParam !== 'success' && sparkParam !== 'canceled') {
      return;
    }

    const sessionId = url.searchParams.get('session_id')?.trim() ?? '';
    url.searchParams.delete('spark');
    url.searchParams.delete('session_id');
    const cleanedSearch = url.searchParams.toString();
    const cleanedUrl = `${url.pathname}${cleanedSearch ? `?${cleanedSearch}` : ''}${url.hash}`;

    const stripCheckoutParams = () => {
      try {
        window.history.replaceState(null, '', cleanedUrl);
      } catch (err) {
        console.warn('[useSparkWallet] Could not clean checkout URL params:', err);
      }
    };

    if (sparkParam === 'success') {
      if (!STRIPE_SESSION_ID_REGEX.test(sessionId)) {
        return;
      }
      stripCheckoutParams();
      if (processedStripeSessionIds.has(sessionId)) {
        return;
      }
      processedStripeSessionIds.add(sessionId);
      void verifyCheckoutSession(sessionId);
      return;
    }

    if (sparkParam === 'canceled') {
      if (handledCancelReturn) {
        return;
      }
      handledCancelReturn = true;
      stripCheckoutParams();
      setSharedCheckoutNotice({
        tone: 'neutral',
        message:
          'Checkout canceled — no charges were made and your Spark balance is unchanged.',
      });
    }
  }, [enabled, verifyCheckoutSession]);

  const refreshWallet = useCallback(async (force = true) => {
    return fetchSharedSparkWallet(force);
  }, []);

  const clearActionFeedback = useCallback(() => {
    setActionMessage(null);
    setActionTone(null);
  }, []);

  const claimWelcomeSpark = useCallback(async (): Promise<ClaimWelcomeSparkResult> => {
    setClaimingWelcome(true);
    setActionMessage(null);
    setActionTone(null);

    try {
      const response = await fetch('/api/maker/spark-wallet/claim-welcome', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await readJsonSafe<ClaimWelcomeApiResponse>(response);

      if (!response.ok || !data?.ok) {
        const message =
          typeof data?.error === 'string' && data.error.trim()
            ? data.error.trim()
            : response.status === 401
              ? 'Please sign in to claim your welcome Spark.'
              : 'Unable to claim welcome Spark right now.';
        setActionTone('error');
        setActionMessage(message);
        return { ok: false, message };
      }

      if (data.wallet) {
        sharedWallet = normalizeWalletSummary(data.wallet, sharedWallet);
      } else {
        sharedWallet = normalizeWalletSummary(
          {
            availableCredits: data.availableCredits,
            heldCredits: data.heldCredits,
            welcomeGrantClaimed:
              typeof data.welcomeGrantClaimed === 'boolean'
                ? data.welcomeGrantClaimed
                : true,
            welcomeEligible:
              typeof data.welcomeEligible === 'boolean'
                ? data.welcomeEligible
                : false,
          },
          sharedWallet
        );
      }
      hasFetchedOnce = true;
      sharedError = null;
      emitSnapshot();

      const granted =
        typeof data.creditsGranted === 'number' && Number.isFinite(data.creditsGranted)
          ? Math.round(data.creditsGranted)
          : 40;
      const message =
        typeof data.message === 'string' && data.message.trim()
          ? data.message.trim()
          : `${granted} free welcome Spark added to your wallet.`;

      setActionTone('success');
      setActionMessage(message);

      // Refresh once so the ledger reflects the welcome grant across all mounted widgets.
      suppressSelfEventOnce = true;
      dispatchSparkWalletUpdated();
      void fetchSharedSparkWallet(true);

      return { ok: true, creditsGranted: granted, message };
    } catch (err) {
      console.warn('[useSparkWallet] Welcome claim error:', err);
      const message = 'Could not reach the server to claim welcome Spark.';
      setActionTone('error');
      setActionMessage(message);
      return { ok: false, message };
    } finally {
      setClaimingWelcome(false);
    }
  }, []);

  const startPackCheckout = useCallback(
    async (packSlug: SparkPackSlug): Promise<StartPackCheckoutResult> => {
      setCheckoutPackSlug(packSlug);
      setActionMessage(null);
      setActionTone(null);

      try {
        const response = await fetch('/api/maker/spark-wallet/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ packSlug }),
        });
        const data = await readJsonSafe<CheckoutApiResponse>(response);

        if (data?.configured === false) {
          const message =
            typeof data.message === 'string' && data.message.trim()
              ? data.message.trim()
              : typeof data.error === 'string' && data.error.trim()
                ? data.error.trim()
                : 'Spark pack checkout is coming online soon. Your own API keys stay free at $0.';
          setActionTone('info');
          setActionMessage(message);
          return { ok: false, configured: false, message };
        }

        if (!response.ok || !data?.ok) {
          const message =
            typeof data?.error === 'string' && data.error.trim()
              ? data.error.trim()
              : response.status === 401
                ? 'Please sign in before purchasing a Spark pack.'
                : 'Unable to start Spark pack checkout right now.';
          setActionTone('error');
          setActionMessage(message);
          return { ok: false, message };
        }

        const targetUrl =
          typeof data.checkoutUrl === 'string' ? data.checkoutUrl.trim() : '';
        const provider = data.provider
          ? normalizePaymentProvider(data.provider)
          : undefined;
        if (data.configured && targetUrl && isSafeExternalHttpUrl(targetUrl)) {
          window.location.assign(targetUrl);
          return {
            ok: true,
            configured: true,
            checkoutUrl: targetUrl,
            ...(provider ? { provider } : {}),
          };
        }

        const fallbackMsg =
          typeof data.message === 'string' && data.message.trim()
            ? data.message.trim()
            : 'Checkout link is unavailable right now. Please try again shortly.';
        setActionTone('info');
        setActionMessage(fallbackMsg);
        return {
          ok: false,
          configured: Boolean(data.configured),
          ...(provider ? { provider } : {}),
          message: fallbackMsg,
        };
      } catch (err) {
        console.warn('[useSparkWallet] Pack checkout error:', err);
        const message = 'Could not reach the checkout service right now.';
        setActionTone('error');
        setActionMessage(message);
        return { ok: false, message };
      } finally {
        setCheckoutPackSlug(null);
      }
    },
    []
  );

  return {
    wallet: snapshot.wallet,
    loading: snapshot.loading,
    error: snapshot.error,
    paymentProvider: snapshot.wallet?.paymentProvider ?? 'none',
    isSandboxMode: snapshot.wallet?.isSandboxMode ?? false,
    verifyingSession: snapshot.verifyingSession,
    checkoutNotice: snapshot.checkoutNotice,
    dismissCheckoutNotice,
    verifyCheckoutSession,
    refreshWallet,
    claimWelcomeSpark,
    startPackCheckout,
    claimingWelcome,
    checkoutPackSlug,
    actionMessage,
    actionTone,
    clearActionFeedback,
  };
}
