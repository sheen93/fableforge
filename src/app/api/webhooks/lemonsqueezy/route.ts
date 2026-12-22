import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isRecord, UUID_RE } from '@/lib/forge/ownership';
import { getSparkCreditPack } from '@/lib/forge/spark-credit-pricing';
import {
  grantSparkCreditsRpc,
  verifyCheckoutCustomToken,
  verifyLemonSqueezySignature,
} from '@/lib/forge/spark-credit-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch (err) {
    console.warn('[api/webhooks/lemonsqueezy] unable to read body:', err);
    return NextResponse.json(
      { ok: false, error: 'Unable to read webhook request body.' },
      { status: 400 }
    );
  }

  const secret = process.env.LEMON_SQUEEZY_WEBHOOK_SECRET?.trim() ?? '';
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: 'Payment webhook service is not configured.' },
      { status: 503 }
    );
  }

  const signature = request.headers.get('x-signature') ?? '';
  if (!verifyLemonSqueezySignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook signature.' },
      { status: 401 }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody) as unknown;
  } catch (err) {
    console.warn('[api/webhooks/lemonsqueezy] invalid JSON payload:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook JSON payload.' },
      { status: 400 }
    );
  }

  if (!isRecord(parsed)) {
    return NextResponse.json(
      { ok: false, error: 'Webhook payload must be a JSON object.' },
      { status: 400 }
    );
  }

  const meta = isRecord(parsed.meta) ? parsed.meta : null;
  if (!meta) {
    return NextResponse.json(
      { ok: false, error: 'Missing webhook metadata.' },
      { status: 400 }
    );
  }

  const isTestMode = Boolean(meta.test_mode);
  if (isTestMode && process.env.LEMON_SQUEEZY_ALLOW_TEST_MODE === 'false') {
    return NextResponse.json(
      { ok: false, error: 'Test mode webhooks are disabled.' },
      { status: 403 }
    );
  }

  const eventName = typeof meta.event_name === 'string' ? meta.event_name.trim() : '';
  const entryType =
    eventName === 'order_created'
      ? 'pack_purchase'
      : eventName === 'order_refunded'
        ? 'pack_refund'
        : null;

  if (!entryType) {
    return NextResponse.json({
      ok: true,
      ignored: true,
      eventName,
    });
  }

  const customData = isRecord(meta.custom_data) ? meta.custom_data : null;
  const userId =
    customData && typeof customData.user_id === 'string'
      ? customData.user_id.trim()
      : '';
  const packSlugRaw =
    customData && typeof customData.pack_slug === 'string'
      ? customData.pack_slug.trim()
      : '';
  const customSig =
    customData && typeof customData.sig === 'string' ? customData.sig.trim() : '';

  const pack = getSparkCreditPack(packSlugRaw);
  if (
    !UUID_RE.test(userId) ||
    !pack ||
    !verifyCheckoutCustomToken(userId, pack.slug, customSig)
  ) {
    return NextResponse.json(
      { ok: false, error: 'Invalid or unverified checkout metadata.' },
      { status: 400 }
    );
  }

  const payloadSha256 = createHash('sha256').update(rawBody, 'utf8').digest('hex');
  const dataRec = isRecord(parsed.data) ? parsed.data : null;
  const dataId =
    dataRec && (typeof dataRec.id === 'string' || typeof dataRec.id === 'number')
      ? String(dataRec.id).trim()
      : '';
  const attrs = dataRec && isRecord(dataRec.attributes) ? dataRec.attributes : {};
  const webhookId =
    typeof meta.webhook_id === 'string' ? meta.webhook_id.trim() : '';

  const eventId = webhookId || `${eventName}:${dataId || payloadSha256.slice(0, 16)}`;
  const rawTotal = attrs.total ?? pack.priceCents;
  const parsedTotal = Number(rawTotal);
  const amountCents = Number.isFinite(parsedTotal)
    ? Math.max(0, Math.round(parsedTotal))
    : pack.priceCents;

  const creditsDelta = entryType === 'pack_refund' ? -pack.credits : pack.credits;

  const grantResult = await grantSparkCreditsRpc({
    userId,
    creditsDelta,
    entryType,
    referenceId: String(dataId || eventId),
    note: `${pack.label} (${eventName})`,
    isPaidPurchase: entryType === 'pack_purchase',
    webhookEventId: eventId,
    webhookEventName: eventName,
    packSlug: pack.slug,
    amountCents,
    isTestMode,
    payloadSha256,
  });

  if (grantResult.schemaMissing) {
    return NextResponse.json(
      {
        ok: false,
        code: 'spark_schema_pending',
        error: 'Spark Credits database tables are not active yet.',
      },
      { status: 503 }
    );
  }

  if (!grantResult.ok) {
    return NextResponse.json(
      { ok: false, error: 'Failed to process payment webhook event.' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    alreadyProcessed: Boolean(grantResult.alreadyProcessed),
    eventId,
    creditsDelta: grantResult.creditsDelta,
  });
}
