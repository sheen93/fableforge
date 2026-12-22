/**
 * Server-only zero-dependency Stripe Checkout Sessions & Managed Payments engine
 * for Bifrost Spark Credits. Uses native fetch + Node built-in crypto ONLY.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import { getSparkCreditPack } from '@/lib/forge/spark-credit-pricing';
import type { SparkPackSlug } from '@/lib/types/spark-credits.types';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/spark-stripe-server.ts is server-only and must never be imported into client components.'
  );
}

const STRIPE_API_BASE = 'https://api.stripe.com/v1';
const STRIPE_REQUEST_TIMEOUT_MS = 12_000;
const HEX_64_RE = /^[0-9a-f]{64}$/i;
const DIGITS_ONLY_RE = /^\d+$/;
const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const STRIPE_PRICE_ID_RE = /^price_[A-Za-z0-9]+$/;
export const STRIPE_SESSION_ID_RE = /^cs_(?:test|live)_[A-Za-z0-9]+$/;
export const STRIPE_PAYMENT_INTENT_ID_RE = /^pi_[A-Za-z0-9]+$/;

export interface StripeSparkConfig {
  secretKey: string;
  webhookSecret: string;
  priceIds: Record<SparkPackSlug, string | null>;
  isLiveKey: boolean;
  isSandboxMode: boolean;
  checkoutConfigured: boolean;
  webhookConfigured: boolean;
}

export interface StripeTestEventPolicyOptions {
  secretKey?: string;
  allowTestModeOverride?: string;
}

export interface StripeSignatureVerificationResult {
  valid: boolean;
  reason?: string;
  timestamp?: number;
}

export interface StripeCheckoutSessionSummary {
  id: string;
  url: string | null;
  paymentStatus: string;
  status: string;
  amountTotal: number;
  livemode: boolean;
  paymentIntent: string | null;
  clientReferenceId: string | null;
  metadata: Record<string, string>;
}

function readValidPriceId(rawValue: string | undefined): string | null {
  const clean = (rawValue ?? '').trim();
  if (!clean) return null;
  return STRIPE_PRICE_ID_RE.test(clean) ? clean : null;
}

export function resolveStripeSparkConfig(): StripeSparkConfig {
  const secretKey = (process.env.STRIPE_SECRET_KEY ?? '').trim();
  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
  const priceIds: Record<SparkPackSlug, string | null> = {
    spark_starter_10: readValidPriceId(process.env.STRIPE_SPARK_10_PRICE_ID),
    spark_director_25: readValidPriceId(process.env.STRIPE_SPARK_25_PRICE_ID),
    spark_showrunner_50: readValidPriceId(process.env.STRIPE_SPARK_50_PRICE_ID),
  };

  const isLiveKey = secretKey.startsWith('sk_live_') || secretKey.startsWith('rk_live_');
  const isSandboxMode =
    secretKey.startsWith('sk_test_') || secretKey.startsWith('rk_test_');
  const checkoutConfigured = Boolean(
    secretKey.length > 0 &&
      priceIds.spark_starter_10 &&
      priceIds.spark_director_25 &&
      priceIds.spark_showrunner_50
  );
  const webhookConfigured = webhookSecret.length >= 8;

  return {
    secretKey,
    webhookSecret,
    priceIds,
    isLiveKey,
    isSandboxMode,
    checkoutConfigured,
    webhookConfigured,
  };
}

export function getStripePriceIdForPack(packSlug: SparkPackSlug): string | null {
  return resolveStripeSparkConfig().priceIds[packSlug] ?? null;
}

export function getSparkCheckoutSigningSecret(): string | null {
  const stripeWebhookSecret = (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
  if (stripeWebhookSecret.length >= 8) {
    return stripeWebhookSecret;
  }
  const lemonWebhookSecret = (process.env.LEMON_SQUEEZY_WEBHOOK_SECRET ?? '').trim();
  if (lemonWebhookSecret.length >= 8) {
    return lemonWebhookSecret;
  }
  const serviceRole = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (serviceRole.length >= 16) {
    return serviceRole;
  }
  return null;
}

export function computeSparkCheckoutToken(
  userId: string,
  packSlug: string,
  secret: string
): string {
  return createHmac('sha256', secret)
    .update(`fableforge-spark-checkout-v1:${userId.trim()}:${packSlug.trim()}`, 'utf8')
    .digest('hex');
}

export function isStripeTestEventAllowed(
  livemode: boolean,
  options?: StripeTestEventPolicyOptions
): boolean {
  if (livemode === true) {
    return true;
  }
  const secretKey = (options?.secretKey ?? process.env.STRIPE_SECRET_KEY ?? '').trim();
  const override = (
    options?.allowTestModeOverride ??
    process.env.STRIPE_ALLOW_TEST_MODE ??
    ''
  )
    .trim()
    .toLowerCase();
  const isLiveKey = secretKey.startsWith('sk_live_') || secretKey.startsWith('rk_live_');
  if (isLiveKey) {
    return override === 'true';
  }
  return override !== 'false';
}

export function verifyStripeWebhookSignature(
  rawBody: string,
  stripeSignatureHeader: string,
  webhookSecret: string,
  toleranceSeconds = 300,
  nowUnixSec?: number
): StripeSignatureVerificationResult {
  if (
    typeof rawBody !== 'string' ||
    typeof stripeSignatureHeader !== 'string' ||
    typeof webhookSecret !== 'string'
  ) {
    return { valid: false, reason: 'invalid_inputs' };
  }

  const secret = webhookSecret.trim();
  const header = stripeSignatureHeader.trim();
  if (!secret || !header) {
    return { valid: false, reason: 'missing_signature_or_secret' };
  }

  let timestampStr = '';
  const v1Candidates: string[] = [];

  for (const part of header.split(',')) {
    const trimmed = part.trim();
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (!value) continue;
    if (key === 't' && !timestampStr) {
      timestampStr = value;
    } else if (key === 'v1') {
      v1Candidates.push(value);
    }
  }

  if (!timestampStr || !DIGITS_ONLY_RE.test(timestampStr)) {
    return { valid: false, reason: 'invalid_timestamp' };
  }
  if (v1Candidates.length === 0) {
    return { valid: false, reason: 'missing_v1_signature' };
  }

  const parsedTimestamp = Number.parseInt(timestampStr, 10);
  if (!Number.isSafeInteger(parsedTimestamp) || parsedTimestamp <= 0) {
    return { valid: false, reason: 'invalid_timestamp_range' };
  }

  const currentSec =
    typeof nowUnixSec === 'number' && Number.isFinite(nowUnixSec)
      ? Math.floor(nowUnixSec)
      : Math.floor(Date.now() / 1000);
  const safeTolerance =
    Number.isFinite(toleranceSeconds) && toleranceSeconds >= 0 ? toleranceSeconds : 300;
  if (Math.abs(currentSec - parsedTimestamp) > safeTolerance) {
    return { valid: false, reason: 'timestamp_out_of_tolerance', timestamp: parsedTimestamp };
  }

  const signedPayload = `${parsedTimestamp}.${rawBody}`;
  const expectedBuf = createHmac('sha256', secret)
    .update(signedPayload, 'utf8')
    .digest();

  let matched = false;
  for (const candidate of v1Candidates) {
    if (!HEX_64_RE.test(candidate)) {
      continue;
    }
    const candidateBuf = Buffer.from(candidate, 'hex');
    if (candidateBuf.byteLength !== expectedBuf.byteLength) {
      continue;
    }
    if (timingSafeEqual(expectedBuf, candidateBuf)) {
      matched = true;
    }
  }

  if (!matched) {
    return { valid: false, reason: 'signature_mismatch', timestamp: parsedTimestamp };
  }

  return { valid: true, timestamp: parsedTimestamp };
}

export function normalizeSafeStripeCheckoutOrigin(rawOrigin: string): string | null {
  if (typeof rawOrigin !== 'string') return null;
  const trimmed = rawOrigin.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }
  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) return null;

  if (parsed.protocol === 'https:') {
    return parsed.origin;
  }
  if (parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1')) {
    return parsed.origin;
  }

  return null;
}

export function isSafeStripeCheckoutOrigin(rawOrigin: string): boolean {
  return normalizeSafeStripeCheckoutOrigin(rawOrigin) !== null;
}

export function isAllowedStripeCheckoutUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port && parsed.port !== '443') return false;

  const host = parsed.hostname.toLowerCase();
  return host === 'checkout.stripe.com' || host.endsWith('.stripe.com');
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function extractStringMetadata(raw: unknown): Record<string, string> {
  const rec = asRecord(raw);
  if (!rec) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === 'string') {
      result[k] = v;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      result[k] = String(v);
    }
  }
  return result;
}

function extractStripeErrorMessage(
  payload: unknown,
  fallback: string,
  secretKey: string
): string {
  const rec = asRecord(payload);
  const errObj = asRecord(rec?.error);
  const rawMsg =
    typeof errObj?.message === 'string' && errObj.message.trim()
      ? errObj.message.trim()
      : fallback;
  return redactSecrets(rawMsg, [secretKey]).slice(0, 240);
}

function parseStripeSessionSummary(raw: unknown): StripeCheckoutSessionSummary | null {
  const rec = asRecord(raw);
  if (!rec || typeof rec.id !== 'string' || !STRIPE_SESSION_ID_RE.test(rec.id)) {
    return null;
  }

  let paymentIntent: string | null = null;
  if (typeof rec.payment_intent === 'string' && rec.payment_intent.trim()) {
    paymentIntent = rec.payment_intent.trim();
  } else {
    const piObj = asRecord(rec.payment_intent);
    if (piObj && typeof piObj.id === 'string' && piObj.id.trim()) {
      paymentIntent = piObj.id.trim();
    }
  }

  const amountTotal =
    typeof rec.amount_total === 'number' && Number.isFinite(rec.amount_total)
      ? Math.max(0, Math.round(rec.amount_total))
      : 0;

  return {
    id: rec.id,
    url: typeof rec.url === 'string' ? rec.url : null,
    paymentStatus: typeof rec.payment_status === 'string' ? rec.payment_status : '',
    status: typeof rec.status === 'string' ? rec.status : '',
    amountTotal,
    livemode: rec.livemode === true,
    paymentIntent,
    clientReferenceId:
      typeof rec.client_reference_id === 'string' ? rec.client_reference_id : null,
    metadata: extractStringMetadata(rec.metadata),
  };
}

export async function createStripeSparkCheckoutSession(params: {
  userId: string;
  userEmail?: string | null;
  packSlug: SparkPackSlug;
  origin: string;
}): Promise<
  | { ok: true; sessionId: string; checkoutUrl: string }
  | { ok: false; error: string; statusCode: number }
> {
  const pack = getSparkCreditPack(params.packSlug);
  if (!pack) {
    return { ok: false, error: 'Unknown Spark Credit pack.', statusCode: 400 };
  }

  const safeOrigin = normalizeSafeStripeCheckoutOrigin(params.origin);
  if (!safeOrigin) {
    return { ok: false, error: 'Invalid checkout origin.', statusCode: 400 };
  }

  const config = resolveStripeSparkConfig();
  const priceId = config.priceIds[pack.slug];
  if (!config.secretKey || !priceId) {
    return {
      ok: false,
      error: 'Payment checkout is currently unavailable for this pack.',
      statusCode: 503,
    };
  }

  const signingSecret = getSparkCheckoutSigningSecret();
  if (!signingSecret) {
    return {
      ok: false,
      error: 'Checkout session signing is temporarily unavailable.',
      statusCode: 503,
    };
  }

  const cleanUserId = params.userId.trim();
  const sig = computeSparkCheckoutToken(cleanUserId, pack.slug, signingSecret);
  const creditsStr = String(pack.credits);

  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('line_items[0][price]', priceId);
  form.set('line_items[0][quantity]', '1');
  form.set(
    'success_url',
    `${safeOrigin}/forge?mode=bifrost&spark=success&session_id={CHECKOUT_SESSION_ID}`
  );
  form.set('cancel_url', `${safeOrigin}/forge?mode=bifrost&spark=canceled`);
  form.set('client_reference_id', cleanUserId);

  const email = typeof params.userEmail === 'string' ? params.userEmail.trim() : '';
  if (email && email.length <= 254 && BASIC_EMAIL_RE.test(email)) {
    form.set('customer_email', email);
  }

  form.set('metadata[user_id]', cleanUserId);
  form.set('metadata[pack_slug]', pack.slug);
  form.set('metadata[credits]', creditsStr);
  form.set('metadata[sig]', sig);

  form.set('payment_intent_data[metadata][user_id]', cleanUserId);
  form.set('payment_intent_data[metadata][pack_slug]', pack.slug);
  form.set('payment_intent_data[metadata][credits]', creditsStr);
  form.set('payment_intent_data[metadata][sig]', sig);

  let response: Response;
  try {
    response = await fetch(`${STRIPE_API_BASE}/checkout/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(STRIPE_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const detail = err instanceof Error ? redactSecrets(err.message, [config.secretKey]) : 'network_error';
    console.warn('[spark-stripe-server] Checkout session request failed:', detail);
    return {
      ok: false,
      error: 'Could not reach the payment processor. Please try again.',
      statusCode: 502,
    };
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch (err) {
    console.warn('[spark-stripe-server] Checkout response JSON parse failed:', err);
    return {
      ok: false,
      error: 'Received an unexpected response from the payment processor.',
      statusCode: 502,
    };
  }

  if (!response.ok) {
    const message = extractStripeErrorMessage(
      payload,
      'Payment session creation failed.',
      config.secretKey
    );
    console.warn('[spark-stripe-server] Checkout creation error:', response.status, message);
    return {
      ok: false,
      error: 'Could not initialize payment session. Please try again.',
      statusCode: response.status >= 400 && response.status < 500 ? 400 : 502,
    };
  }

  const session = parseStripeSessionSummary(payload);
  if (!session || !session.url || !isAllowedStripeCheckoutUrl(session.url)) {
    return {
      ok: false,
      error: 'Payment processor returned an invalid checkout URL.',
      statusCode: 502,
    };
  }

  return {
    ok: true,
    sessionId: session.id,
    checkoutUrl: session.url,
  };
}

export async function fetchStripeCheckoutSession(sessionId: string): Promise<
  | { ok: true; session: StripeCheckoutSessionSummary }
  | { ok: false; error: string; statusCode: number }
> {
  const cleanId = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!cleanId || !STRIPE_SESSION_ID_RE.test(cleanId)) {
    return { ok: false, error: 'Invalid checkout session identifier.', statusCode: 400 };
  }

  const config = resolveStripeSparkConfig();
  if (!config.secretKey) {
    return {
      ok: false,
      error: 'Payment verification is currently unavailable.',
      statusCode: 503,
    };
  }

  let response: Response;
  try {
    response = await fetch(`${STRIPE_API_BASE}/checkout/sessions/${cleanId}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${config.secretKey}`,
      },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(STRIPE_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    const detail = err instanceof Error ? redactSecrets(err.message, [config.secretKey]) : 'network_error';
    console.warn('[spark-stripe-server] Fetch session request failed:', detail);
    return {
      ok: false,
      error: 'Could not verify checkout session right now.',
      statusCode: 502,
    };
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch (err) {
    console.warn('[spark-stripe-server] Session response JSON parse failed:', err);
    return {
      ok: false,
      error: 'Received an unexpected verification response.',
      statusCode: 502,
    };
  }

  if (!response.ok) {
    const message = extractStripeErrorMessage(
      payload,
      'Session lookup failed.',
      config.secretKey
    );
    console.warn('[spark-stripe-server] Fetch session error:', response.status, message);
    return {
      ok: false,
      error:
        response.status === 404
          ? 'Checkout session not found.'
          : 'Could not verify checkout session.',
      statusCode: response.status === 404 ? 404 : 502,
    };
  }

  const session = parseStripeSessionSummary(payload);
  if (!session) {
    return {
      ok: false,
      error: 'Invalid checkout session payload returned by payment processor.',
      statusCode: 502,
    };
  }

  return { ok: true, session };
}

export async function lookupStripeSessionByPaymentIntent(
  paymentIntentId: string
): Promise<
  | { ok: true; session: StripeCheckoutSessionSummary | null }
  | { ok: false; error: string; statusCode: number }
> {
  const cleanPi = typeof paymentIntentId === 'string' ? paymentIntentId.trim() : '';
  if (!cleanPi || !STRIPE_PAYMENT_INTENT_ID_RE.test(cleanPi)) {
    return { ok: false, error: 'Invalid payment intent identifier.', statusCode: 400 };
  }

  const config = resolveStripeSparkConfig();
  if (!config.secretKey) {
    return {
      ok: false,
      error: 'Payment lookup is currently unavailable.',
      statusCode: 503,
    };
  }

  let response: Response;
  try {
    response = await fetch(
      `${STRIPE_API_BASE}/checkout/sessions?payment_intent=${encodeURIComponent(cleanPi)}&limit=1`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${config.secretKey}`,
        },
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(STRIPE_REQUEST_TIMEOUT_MS),
      }
    );
  } catch (err) {
    const detail = err instanceof Error ? redactSecrets(err.message, [config.secretKey]) : 'network_error';
    console.warn('[spark-stripe-server] PaymentIntent session lookup failed:', detail);
    return {
      ok: false,
      error: 'Could not look up payment session.',
      statusCode: 502,
    };
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch (err) {
    console.warn('[spark-stripe-server] PaymentIntent lookup JSON parse failed:', err);
    return {
      ok: false,
      error: 'Unexpected response from payment processor.',
      statusCode: 502,
    };
  }

  if (!response.ok) {
    const message = extractStripeErrorMessage(
      payload,
      'PaymentIntent lookup failed.',
      config.secretKey
    );
    console.warn('[spark-stripe-server] PaymentIntent lookup error:', response.status, message);
    return { ok: false, error: 'Could not look up payment session.', statusCode: 502 };
  }

  const rec = asRecord(payload);
  const items = Array.isArray(rec?.data) ? rec.data : [];
  if (items.length === 0) {
    return { ok: true, session: null };
  }

  const first = parseStripeSessionSummary(items[0]);
  return { ok: true, session: first };
}
