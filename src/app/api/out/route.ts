import { NextRequest, NextResponse } from 'next/server';
import { AFFILIATE_TOOLS, buildAffiliateRedirectUrl } from '@/lib/affiliate-config';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const toolSlug = (searchParams.get('tool') ?? '').toLowerCase().trim();
  const seriesSlug = (searchParams.get('series') ?? '').toLowerCase().trim();
  const creatorHandle = (searchParams.get('creator') ?? '').toLowerCase().trim();

  if (!Object.prototype.hasOwnProperty.call(AFFILIATE_TOOLS, toolSlug)) {
    return NextResponse.json({ error: 'Unsupported tool identifier.' }, { status: 400 });
  }

  let seriesId: string | null = null;
  let creatorId: string | null = null;
  let creatorReferralOverride: string | undefined;

  if (isSupabaseConfigured()) {
    try {
      const supabase = createAdminClient() ?? (await createClient());

      const [seriesRes, creatorRes] = await Promise.all([
        seriesSlug
          ? supabase.from('series').select('id').eq('slug', seriesSlug).maybeSingle()
          : Promise.resolve({ data: null }),
        creatorHandle
          ? supabase
              .from('creators')
              .select('id, tier, affiliate_overrides')
              .eq('handle', creatorHandle)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      if (seriesRes.data?.id) {
        seriesId = seriesRes.data.id;
      }

      if (creatorRes.data) {
        creatorId = creatorRes.data.id;
        const isPro =
          creatorRes.data.tier === 'pro_auteur' || creatorRes.data.tier === 'studio';
        const overrides = creatorRes.data.affiliate_overrides as Record<string, unknown> | null;

        if (
          isPro &&
          overrides &&
          Object.prototype.hasOwnProperty.call(overrides, toolSlug) &&
          typeof overrides[toolSlug] === 'string'
        ) {
          creatorReferralOverride = overrides[toolSlug] as string;
        }
      }

      const { error: insertError } = await supabase.from('affiliate_clicks').insert({
        series_id: seriesId,
        creator_id: creatorId,
        tool_slug: toolSlug,
        referrer_path: request.headers.get('referer') ?? null,
      });

      if (insertError) {
        console.error('[affiliate_clicks] telemetry insert failed:', insertError.message);
      }
    } catch (err) {
      console.error('[api/out] non-fatal lookup error:', err);
    }
  }

  const destination = buildAffiliateRedirectUrl(toolSlug, creatorReferralOverride);
  if (!destination) {
    return NextResponse.json({ error: 'Unable to build destination URL.' }, { status: 400 });
  }

  return NextResponse.redirect(destination, 302);
}
