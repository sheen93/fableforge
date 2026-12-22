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

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CHECKOUT_UNAVAILABLE_MESSAGE =
  'Spark pack checkout links are being finalized. You can use your personal API key at $0 right now or check back shortly.';

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedRequest();
  if (!auth.ok) return auth.response;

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

  const baseUrl = getSparkCheckoutUrlForPack(pack.slug);
  if (!baseUrl) {
    return NextResponse.json({
      ok: true,
      configured: false,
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
    checkoutUrl: url.toString(),
    packSlug: pack.slug,
  });
}
