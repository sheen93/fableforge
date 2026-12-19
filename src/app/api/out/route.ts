import { NextRequest, NextResponse } from 'next/server';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import { buildAffiliateRedirectWithOverride } from '@/lib/community/reels-and-digest-engine';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';

interface CreatorOverrideLookupRow {
  id: string;
  tier: string;
  profile_class?: string | null;
  maker_level?: number | null;
  maker_badge_active?: boolean | null;
  affiliate_overrides?: Record<string, unknown> | null;
}

const TOOL_SLUG_ALIAS_FALLBACK: Record<string, string> = {
  'kling-1-6': 'kling',
  'veo-3': 'veo',
  curious_refuge: 'curious-refuge',
};

function resolveOverrideForTool(
  overrides: Record<string, unknown> | null | undefined,
  toolSlug: string
): string | null {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return null;
  }
  if (
    Object.prototype.hasOwnProperty.call(overrides, toolSlug) &&
    typeof overrides[toolSlug] === 'string' &&
    overrides[toolSlug].trim().length > 0
  ) {
    return overrides[toolSlug] as string;
  }
  const baseAlias = TOOL_SLUG_ALIAS_FALLBACK[toolSlug];
  if (
    baseAlias &&
    Object.prototype.hasOwnProperty.call(overrides, baseAlias) &&
    typeof overrides[baseAlias] === 'string' &&
    overrides[baseAlias].trim().length > 0
  ) {
    return overrides[baseAlias] as string;
  }
  return null;
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const toolSlug = (searchParams.get('tool') ?? '').toLowerCase().trim();
  const seriesSlug = (searchParams.get('series') ?? '').toLowerCase().trim();
  const creatorHandle = (searchParams.get('creator') ?? '').toLowerCase().trim();

  if (!Object.prototype.hasOwnProperty.call(AFFILIATE_TOOLS, toolSlug)) {
    return NextResponse.json({ error: 'Unsupported tool identifier.' }, { status: 400 });
  }

  let seriesId: string | null = null;
  let seriesCreatorId: string | null = null;
  let creatorId: string | null = null;
  let rawOverride: string | null = null;
  let canUseOverride = false;
  let supabaseClient:
    | NonNullable<ReturnType<typeof createAdminClient>>
    | Awaited<ReturnType<typeof createClient>>
    | null = null;

  if (isSupabaseConfigured()) {
    try {
      supabaseClient = createAdminClient() ?? (await createClient());

      if (seriesSlug) {
        const { data: seriesData } = await supabaseClient
          .from('series')
          .select('id, creator_id')
          .eq('slug', seriesSlug)
          .maybeSingle();

        if (seriesData) {
          const typed = seriesData as { id: string; creator_id: string | null };
          seriesId = typed.id;
          seriesCreatorId = typed.creator_id;
        }
      }

      const lookupCreator = async (
        filterColumn: 'handle' | 'id',
        filterValue: string
      ): Promise<CreatorOverrideLookupRow | null> => {
        const fullRes = await supabaseClient!
          .from('creators')
          .select('id, tier, profile_class, maker_level, maker_badge_active, affiliate_overrides')
          .eq(filterColumn, filterValue)
          .maybeSingle();

        if (!fullRes.error) {
          return (fullRes.data as CreatorOverrideLookupRow | null) ?? null;
        }

        if (isMissingSchemaError(fullRes.error)) {
          const fallbackRes = await supabaseClient!
            .from('creators')
            .select('id, tier, affiliate_overrides')
            .eq(filterColumn, filterValue)
            .maybeSingle();
          return (fallbackRes.data as CreatorOverrideLookupRow | null) ?? null;
        }

        return null;
      };

      const creatorRow = creatorHandle
        ? await lookupCreator('handle', creatorHandle)
        : seriesCreatorId
          ? await lookupCreator('id', seriesCreatorId)
          : null;

      if (creatorRow) {
        creatorId = creatorRow.id;
        const makerLevel = Number(creatorRow.maker_level ?? 0);
        const makerBadgeActive = Boolean(creatorRow.maker_badge_active);
        canUseOverride =
          (makerLevel >= 3 && makerBadgeActive) ||
          creatorRow.tier === 'founding_15' ||
          creatorRow.tier === 'pro_auteur' ||
          creatorRow.tier === 'studio';

        rawOverride = resolveOverrideForTool(creatorRow.affiliate_overrides, toolSlug);
      }
    } catch (err) {
      console.error('[api/out] non-fatal lookup error:', err);
    }
  }

  const { url: destination, attributionSource } = buildAffiliateRedirectWithOverride(
    toolSlug,
    rawOverride,
    canUseOverride
  );

  if (!destination) {
    return NextResponse.json({ error: 'Unable to build destination URL.' }, { status: 400 });
  }

  if (supabaseClient) {
    try {
      const baseInsert = {
        series_id: seriesId,
        creator_id: creatorId,
        tool_slug: toolSlug,
        referrer_path: request.headers.get('referer') ?? null,
      };

      const { error: insertError } = await supabaseClient.from('affiliate_clicks').insert({
        ...baseInsert,
        attribution_source: attributionSource,
      });

      if (insertError) {
        if (isMissingSchemaError(insertError)) {
          const { error: retryError } = await supabaseClient
            .from('affiliate_clicks')
            .insert(baseInsert);
          if (retryError) {
            console.error('[affiliate_clicks] fallback telemetry insert failed:', retryError.message);
          }
        } else {
          console.error('[affiliate_clicks] telemetry insert failed:', insertError.message);
        }
      }
    } catch (err) {
      console.error('[api/out] telemetry insert exception:', err);
    }
  }

  return NextResponse.redirect(destination, 302);
}
