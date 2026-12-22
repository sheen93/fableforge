import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isRecord, UUID_RE } from '@/lib/forge/ownership';
import {
  getSparkCreditPack,
  SPARK_CREDIT_PACKS,
} from '@/lib/forge/spark-credit-pricing';
import {
  grantSparkCreditsRpc,
  verifyCheckoutCustomToken,
} from '@/lib/forge/spark-credit-server';
import {
  isStripeTestEventAllowed,
  lookupStripeSessionByPaymentIntent,
  STRIPE_PAYMENT_INTENT_ID_RE,
  STRIPE_SESSION_ID_RE,
  verifyStripeWebhookSignature,
} from '@/lib/forge/spark-stripe-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STRIPE_CHARGE_ID_RE = /^(?:ch|py)_[A-Za-z0-9]+$/;

function extractPaymentIntentId(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (isRecord(raw) && typeof raw.id === 'string') return raw.id.trim();
  return '';
}

export async function POST(request: NextRequest) {
  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch (err) {
    console.warn('[api/webhooks/stripe] unable to read body:', err);
    return NextResponse.json(
      { ok: false, error: 'Unable to read webhook request body.' },
      { status: 400 }
    );
  }

  const webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
  if (webhookSecret.length < 8) {
    return NextResponse.json(
      { ok: false, error: 'Webhook verification is not configured.' },
      { status: 503 }
    );
  }

  const sigHeader = request.headers.get('stripe-signature') ?? '';
  const verification = verifyStripeWebhookSignature(
    rawBody,
    sigHeader,
    webhookSecret,
    300
  );
  if (!verification.valid) {
    return NextResponse.json(
      { ok: false, error: 'Invalid webhook signature.' },
      { status: 401 }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody) as unknown;
  } catch (err) {
    console.warn('[api/webhooks/stripe] invalid JSON payload:', err);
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

  const event = parsed;
  const payloadSha256 = createHash('sha256').update(rawBody, 'utf8').digest('hex');
  const eventLivemode = event.livemode === true;

  if (!isStripeTestEventAllowed(eventLivemode)) {
    return NextResponse.json(
      { ok: false, error: 'Test-mode event rejected.' },
      { status: 403 }
    );
  }

  const eventType = typeof event.type === 'string' ? event.type.trim() : '';
  const dataWrap = isRecord(event.data) ? event.data : null;
  const dataObject = dataWrap && isRecord(dataWrap.object) ? dataWrap.object : null;

  switch (eventType) {
    case 'checkout.session.completed': {
      if (!dataObject) {
        return NextResponse.json(
          { ok: false, error: 'Missing event payload object.' },
          { status: 400 }
        );
      }

      const paymentStatus =
        typeof dataObject.payment_status === 'string'
          ? dataObject.payment_status.trim()
          : '';
      if (paymentStatus !== 'paid') {
        return NextResponse.json({ received: true, ignored: 'unpaid' });
      }

      const sessionId = typeof dataObject.id === 'string' ? dataObject.id.trim() : '';
      if (!STRIPE_SESSION_ID_RE.test(sessionId)) {
        return NextResponse.json(
          { ok: false, error: 'Invalid checkout session identifier.' },
          { status: 400 }
        );
      }

      const metadata = isRecord(dataObject.metadata) ? dataObject.metadata : null;
      const userId =
        metadata && typeof metadata.user_id === 'string'
          ? metadata.user_id.trim()
          : '';
      const packSlugRaw =
        metadata && typeof metadata.pack_slug === 'string'
          ? metadata.pack_slug.trim()
          : '';
      const sig =
        metadata && typeof metadata.sig === 'string' ? metadata.sig.trim() : '';

      const pack = getSparkCreditPack(packSlugRaw);
      if (
        !UUID_RE.test(userId) ||
        !pack ||
        !verifyCheckoutCustomToken(userId, pack.slug, sig)
      ) {
        return NextResponse.json(
          { ok: false, error: 'Invalid or unverified checkout metadata.' },
          { status: 400 }
        );
      }

      const paymentIntentId = extractPaymentIntentId(dataObject.payment_intent);
      const rawAmountTotal = Number(dataObject.amount_total);
      const amountCents =
        Number.isFinite(rawAmountTotal) && rawAmountTotal > 0
          ? Math.round(rawAmountTotal)
          : pack.priceCents;

      const grantRes = await grantSparkCreditsRpc({
        userId,
        creditsDelta: pack.credits,
        entryType: 'pack_purchase',
        referenceId: String(paymentIntentId || sessionId),
        note: `Stripe ${pack.label}`,
        isPaidPurchase: true,
        webhookEventId: `stripe_checkout:${sessionId}`,
        webhookEventName: 'checkout.session.completed',
        packSlug: pack.slug,
        amountCents,
        isTestMode: !eventLivemode,
        payloadSha256,
      });

      if (grantRes.schemaMissing) {
        return NextResponse.json(
          { ok: false, error: 'Spark wallet schema is pending deployment.' },
          { status: 503 }
        );
      }

      if (!grantRes.ok) {
        return NextResponse.json(
          { ok: false, error: 'Failed to process payment webhook event.' },
          { status: 500 }
        );
      }

      return NextResponse.json({
        received: true,
        credited: !grantRes.alreadyProcessed,
        alreadyProcessed: Boolean(grantRes.alreadyProcessed),
      });
    }

    case 'charge.refunded': {
      if (!dataObject) {
        return NextResponse.json(
          { ok: false, error: 'Missing event payload object.' },
          { status: 400 }
        );
      }

      const chargeId = typeof dataObject.id === 'string' ? dataObject.id.trim() : '';
      if (!STRIPE_CHARGE_ID_RE.test(chargeId)) {
        return NextResponse.json(
          { ok: false, error: 'Invalid charge identifier.' },
          { status: 400 }
        );
      }

      const paymentIntentId = extractPaymentIntentId(dataObject.payment_intent);
      const rawAmount = Number(dataObject.amount);
      const rawAmountRefunded = Number(dataObject.amount_refunded);
      if (
        !Number.isFinite(rawAmount) ||
        rawAmount <= 0 ||
        !Number.isFinite(rawAmountRefunded) ||
        rawAmountRefunded <= 0
      ) {
        return NextResponse.json({ received: true, ignored: 'invalid_refund_amount' });
      }

      let resolvedUserId = '';
      let resolvedPackSlug: string | null = null;
      let resolvedPackCredits = 0;

      // Primary source: signed charge metadata copied via payment_intent_data
      const chargeMeta = isRecord(dataObject.metadata) ? dataObject.metadata : null;
      const metaUserId =
        chargeMeta && typeof chargeMeta.user_id === 'string'
          ? chargeMeta.user_id.trim()
          : '';
      const metaPackSlug =
        chargeMeta && typeof chargeMeta.pack_slug === 'string'
          ? chargeMeta.pack_slug.trim()
          : '';
      const metaSig =
        chargeMeta && typeof chargeMeta.sig === 'string'
          ? chargeMeta.sig.trim()
          : '';
      const metaPack = getSparkCreditPack(metaPackSlug);

      if (
        UUID_RE.test(metaUserId) &&
        metaPack &&
        verifyCheckoutCustomToken(metaUserId, metaPack.slug, metaSig)
      ) {
        resolvedUserId = metaUserId;
        resolvedPackSlug = metaPack.slug;
        resolvedPackCredits = metaPack.credits;
      }

      const admin = createAdminClient();

      // Fallback 1: look up the recorded purchase directly in spark_credit_ledger
      if (!resolvedUserId && paymentIntentId && admin) {
        const { data: purchaseRow, error: purchaseErr } = await admin
          .from('spark_credit_ledger')
          .select('user_id, credits_delta')
          .eq('entry_type', 'pack_purchase')
          .eq('reference_id', paymentIntentId)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (purchaseErr && isMissingSchemaError(purchaseErr)) {
          return NextResponse.json(
            { ok: false, error: 'Spark wallet schema is pending deployment.' },
            { status: 503 }
          );
        }
        if (purchaseErr) {
          console.warn(
            '[api/webhooks/stripe] ledger purchase lookup error:',
            purchaseErr.message
          );
          return NextResponse.json(
            { ok: false, error: 'Failed to look up original purchase.' },
            { status: 500 }
          );
        }

        if (isRecord(purchaseRow)) {
          const dbUserId =
            typeof purchaseRow.user_id === 'string'
              ? purchaseRow.user_id.trim()
              : '';
          const dbCredits = Number(purchaseRow.credits_delta);
          if (UUID_RE.test(dbUserId) && Number.isFinite(dbCredits) && dbCredits > 0) {
            resolvedUserId = dbUserId;
            resolvedPackCredits = Math.round(dbCredits);
            const matchedPack = SPARK_CREDIT_PACKS.find(
              (candidate) => candidate.credits === resolvedPackCredits
            );
            resolvedPackSlug = matchedPack ? matchedPack.slug : null;
          }
        }
      }

      // Fallback 2: resolve the Checkout Session via payment_intent lookup
      if (!resolvedUserId && STRIPE_PAYMENT_INTENT_ID_RE.test(paymentIntentId)) {
        const lookupRes = await lookupStripeSessionByPaymentIntent(paymentIntentId);
        if (!lookupRes.ok) {
          if (lookupRes.statusCode >= 500) {
            return NextResponse.json(
              { ok: false, error: 'Could not resolve payment session for refund.' },
              { status: 500 }
            );
          }
        } else if (lookupRes.session) {
          const sMeta = lookupRes.session.metadata;
          const sUserId = (sMeta.user_id ?? '').trim();
          const sPack = getSparkCreditPack(sMeta.pack_slug);
          const sSig = (sMeta.sig ?? '').trim();
          if (
            UUID_RE.test(sUserId) &&
            sPack &&
            verifyCheckoutCustomToken(sUserId, sPack.slug, sSig)
          ) {
            resolvedUserId = sUserId;
            resolvedPackSlug = sPack.slug;
            resolvedPackCredits = sPack.credits;
          }
        }
      }

      if (!resolvedUserId || resolvedPackCredits <= 0) {
        return NextResponse.json({ received: true, ignored: 'unresolved_purchase' });
      }

      if (!admin) {
        return NextResponse.json(
          { ok: false, error: 'Database service unavailable.' },
          { status: 503 }
        );
      }

      const totalRefundableCredits = Math.min(
        resolvedPackCredits,
        Math.round(resolvedPackCredits * Math.min(1, rawAmountRefunded / rawAmount))
      );

      const refundRefs =
        paymentIntentId && paymentIntentId !== chargeId
          ? [paymentIntentId, chargeId]
          : [chargeId];

      const { data: priorRefundRows, error: refundLookupErr } = await admin
        .from('spark_credit_ledger')
        .select('credits_delta')
        .eq('user_id', resolvedUserId)
        .eq('entry_type', 'pack_refund')
        .in('reference_id', refundRefs);

      if (refundLookupErr && isMissingSchemaError(refundLookupErr)) {
        return NextResponse.json(
          { ok: false, error: 'Spark wallet schema is pending deployment.' },
          { status: 503 }
        );
      }
      if (refundLookupErr) {
        console.warn(
          '[api/webhooks/stripe] prior refund lookup error:',
          refundLookupErr.message
        );
        return NextResponse.json(
          { ok: false, error: 'Failed to inspect prior refunds.' },
          { status: 500 }
        );
      }

      let alreadyRefundedCredits = 0;
      if (Array.isArray(priorRefundRows)) {
        for (const row of priorRefundRows) {
          if (isRecord(row)) {
            const delta = Number(row.credits_delta);
            if (Number.isFinite(delta)) {
              alreadyRefundedCredits += Math.abs(Math.trunc(delta));
            }
          }
        }
      }

      const incrementalRefund = Math.max(
        0,
        totalRefundableCredits - alreadyRefundedCredits
      );
      if (incrementalRefund <= 0) {
        return NextResponse.json({ received: true, ignored: 'already_refunded' });
      }

      const roundedAmountRefunded = Math.round(rawAmountRefunded);
      const refundRes = await grantSparkCreditsRpc(
        {
          userId: resolvedUserId,
          creditsDelta: -incrementalRefund,
          entryType: 'pack_refund',
          referenceId: paymentIntentId || chargeId,
          note: 'Stripe refund',
          isPaidPurchase: false,
          webhookEventId: `stripe_refund:${chargeId}:${String(roundedAmountRefunded)}`,
          webhookEventName: 'charge.refunded',
          packSlug: resolvedPackSlug,
          amountCents: roundedAmountRefunded,
          isTestMode: !eventLivemode,
          payloadSha256,
        },
        admin
      );

      if (refundRes.schemaMissing) {
        return NextResponse.json(
          { ok: false, error: 'Spark wallet schema is pending deployment.' },
          { status: 503 }
        );
      }

      if (!refundRes.ok) {
        return NextResponse.json(
          { ok: false, error: 'Failed to process refund webhook event.' },
          { status: 500 }
        );
      }

      return NextResponse.json({
        received: true,
        refundedCredits: refundRes.alreadyProcessed ? 0 : incrementalRefund,
      });
    }

    default:
      return NextResponse.json({ received: true, ignored: true });
  }
}
