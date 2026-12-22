import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBodyObject,
  requireAuthenticatedRequest,
} from '@/lib/forge/ownership';
import { getSparkCreditPack } from '@/lib/forge/spark-credit-pricing';
import {
  getSparkCheckoutUrlForPack,
  signCheckoutCustomToken,
} from '@/lib/forge/spark-credit-server';
import {
  createStripeSparkCheckoutSession,
  normalizeSafeStripeCheckoutOrigin,
  resolveStripeSparkConfig,
} from '@/lib/forge/spark-stripe-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX_REQUESTS = 10;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_PRUNE_THRESHOLD = 500;

const checkoutRateLimitStore = new Map<string, number[]>();

const CHECKOUT_UNAVAILABLE_MESSAGE =
  'Automated Spark checkout is not yet enabled. Ask a Curator for a manual Spark grant or use your own API key (BYOK).';

function checkCheckoutRateLimit(userId: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  if (checkoutRateLimitStore.size > RATE_LIMIT_PRUNE_THRESHOLD) {
    for (const [key, timestamps] of checkoutRateLimitStore.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        checkoutRateLimitStore.delete(key);
      } else {
        checkoutRateLimitStore.set(key, fresh);
      }
    }
    if (checkoutRateLimitStore.size > RATE_LIMIT_PRUNE_THRESHOLD) {
      const oldestKey = checkoutRateLimitStore.keys().next().value;
      if (typeof oldestKey === 'string') {
        checkoutRateLimitStore.delete(oldestKey);
      }
    }
  }

  const existing = checkoutRateLimitStore.get(userId) ?? [];
  const active = existing.filter((ts) => ts > cutoff);
  if (active.length >= RATE_LIMIT_MAX_REQUESTS) {
    checkoutRateLimitStore.set(userId, active);
    return false;
  }

  active.push(now);
  checkoutRateLimitStore.set(userId, active);
  return true;
}

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedRequest();
  if (!auth.ok) return auth.response;

  if (!checkCheckoutRateLimit(auth.user.id)) {
    return NextResponse.json(
      {
        ok: false,
        code: 'rate_limited',
        error: 'Too many checkout attempts. Please try again in a few minutes.',
      },
      { status: 429 }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const pack = getSparkCreditPack(body.packSlug ?? body.pack_slug);
  if (!pack) {
    return NextResponse.json(
      { ok: false, error: 'A valid Spark credit pack is required.' },
      { status: 400 }
    );
  }

  const origin =
    normalizeSafeStripeCheckoutOrigin(process.env.NEXT_PUBLIC_SITE_URL ?? '') ??
    normalizeSafeStripeCheckoutOrigin(request.nextUrl.origin);

  // Prefer native Stripe Checkout whenever secret key and pack price are configured
  const stripeConfig = resolveStripeSparkConfig();
  if (stripeConfig.secretKey && stripeConfig.priceIds[pack.slug]) {
    if (!origin) {
      return NextResponse.json(
        { ok: false, error: 'Could not determine a valid checkout return URL.' },
        { status: 400 }
      );
    }

    const res = await createStripeSparkCheckoutSession({
      userId: auth.user.id,
      userEmail: auth.user.email,
      packSlug: pack.slug,
      origin,
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: res.error },
        { status: res.statusCode }
      );
    }

    return NextResponse.json({
      ok: true,
      configured: true,
      provider: 'stripe',
      checkoutUrl: res.checkoutUrl,
      sessionId: res.sessionId,
      packSlug: pack.slug,
    });
  }

  // Fallback to Lemon Squeezy if Stripe is unconfigured
  const baseUrl = getSparkCheckoutUrlForPack(pack.slug);
  if (!baseUrl) {
    return NextResponse.json({
      ok: true,
      configured: false,
      provider: 'none',
      message: CHECKOUT_UNAVAILABLE_MESSAGE,
    });
  }

  let signatureToken = '';
  try {
    signatureToken = signCheckoutCustomToken(auth.user.id, pack.slug);
  } catch (err) {
    console.warn('[api/maker/spark-wallet/checkout] signing unavailable:', err);
    return NextResponse.json({
      ok: true,
      configured: false,
      provider: 'none',
      message: CHECKOUT_UNAVAILABLE_MESSAGE,
    });
  }

  const url = new URL(baseUrl);
  if (auth.user.email) {
    url.searchParams.set('checkout[email]', auth.user.email);
  }
  url.searchParams.set('checkout[custom][user_id]', auth.user.id);
  url.searchParams.set('checkout[custom][pack_slug]', pack.slug);
  url.searchParams.set('checkout[custom][sig]', signatureToken);

  return NextResponse.json({
    ok: true,
    configured: true,
    provider: 'lemonsqueezy',
    checkoutUrl: url.toString(),
    packSlug: pack.slug,
  });
}
