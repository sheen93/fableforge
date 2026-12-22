import { NextRequest, NextResponse } from 'next/server';
import { requireAuthenticatedRequest } from '@/lib/forge/ownership';
import { WELCOME_SPARK_GRANT } from '@/lib/forge/spark-credit-pricing';
import {
  grantSparkCreditsRpc,
  hashClientIpSubnet,
} from '@/lib/forge/spark-credit-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX_REQUESTS = 5;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_PRUNE_THRESHOLD = 500;

const claimRateLimitStore = new Map<string, number[]>();

function checkWelcomeClaimRateLimit(userId: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  if (claimRateLimitStore.size > RATE_LIMIT_PRUNE_THRESHOLD) {
    for (const [key, timestamps] of claimRateLimitStore.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        claimRateLimitStore.delete(key);
      } else {
        claimRateLimitStore.set(key, fresh);
      }
    }
    if (claimRateLimitStore.size > RATE_LIMIT_PRUNE_THRESHOLD) {
      const oldestKey = claimRateLimitStore.keys().next().value;
      if (typeof oldestKey === 'string') {
        claimRateLimitStore.delete(oldestKey);
      }
    }
  }

  const existing = claimRateLimitStore.get(userId) ?? [];
  const active = existing.filter((ts) => ts > cutoff);
  if (active.length >= RATE_LIMIT_MAX_REQUESTS) {
    claimRateLimitStore.set(userId, active);
    return false;
  }

  active.push(now);
  claimRateLimitStore.set(userId, active);
  return true;
}

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedRequest();
  if (!auth.ok) return auth.response;

  if (!checkWelcomeClaimRateLimit(auth.user.id)) {
    return NextResponse.json(
      {
        ok: false,
        code: 'rate_limited',
        error: 'Too many welcome claim attempts. Please try again in a few minutes.',
      },
      { status: 429 }
    );
  }

  const welcomeEligible =
    auth.user.app_metadata?.provider === 'google' ||
    Boolean(auth.user.identities?.some((identity) => identity.provider === 'google'));

  if (!welcomeEligible) {
    return NextResponse.json(
      {
        ok: false,
        code: 'google_oauth_required',
        error: 'Free welcome Spark Credits are available for accounts signed in with Google.',
      },
      { status: 403 }
    );
  }

  const rawIp =
    request.headers.get('x-forwarded-for') ?? request.headers.get('x-real-ip');
  const ipSubnet = hashClientIpSubnet(rawIp);

  const parsedDailyCap = Number(process.env.BIFROST_DAILY_FREE_SPARK_CAP);
  const dailyCap =
    Number.isFinite(parsedDailyCap) && parsedDailyCap > 0
      ? Math.trunc(parsedDailyCap)
      : 2000;

  const grantResult = await grantSparkCreditsRpc({
    userId: auth.user.id,
    creditsDelta: WELCOME_SPARK_GRANT,
    entryType: 'welcome_grant',
    referenceId: 'welcome_oauth',
    note: 'Google OAuth Welcome Spark Grant',
    ipSubnet,
    dailyFreeCap: dailyCap,
  });

  if (grantResult.schemaMissing) {
    return NextResponse.json(
      {
        ok: false,
        code: 'spark_schema_pending',
        error: 'Spark Credits database tables are not active yet. Please try again shortly.',
      },
      { status: 503 }
    );
  }

  if (!grantResult.ok) {
    switch (grantResult.errorCode) {
      case 'welcome_already_claimed':
        return NextResponse.json(
          {
            ok: false,
            code: 'welcome_already_claimed',
            error: 'Your free welcome Spark Credits have already been claimed.',
          },
          { status: 409 }
        );
      case 'welcome_subnet_limit':
        return NextResponse.json(
          {
            ok: false,
            code: 'welcome_subnet_limit',
            error:
              'Too many welcome claims from this network today. Please try again tomorrow or top up a pack.',
          },
          { status: 429 }
        );
      case 'welcome_daily_cap_reached':
        return NextResponse.json(
          {
            ok: false,
            code: 'welcome_daily_cap_reached',
            error:
              'Today’s free welcome Spark pool is full. Please try again tomorrow or top up a pack.',
          },
          { status: 429 }
        );
      default:
        return NextResponse.json(
          {
            ok: false,
            code: 'claim_failed',
            error: 'Unable to claim welcome Spark Credits right now. Please try again shortly.',
          },
          { status: 500 }
        );
    }
  }

  return NextResponse.json({
    ok: true,
    availableCredits: grantResult.availableCredits,
    heldCredits: grantResult.heldCredits,
    creditsGranted: WELCOME_SPARK_GRANT,
  });
}
