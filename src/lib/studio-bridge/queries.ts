import { unstable_cache } from 'next/cache';
import { createClient as createSupabaseJsClient } from '@supabase/supabase-js';
import { CACHE_TAGS } from '@/lib/cache/tags';
import {
  isAlthingEligible,
  normalizeCreatorClassState,
  resolveForgeCapabilities,
} from '@/lib/constants/classes';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  normalizeShowBible,
  type Creator,
  type EmbeddedCraftComparison,
  type Episode,
  type RawShowBibleRow,
  type Series,
  type ShowBible,
} from '@/lib/types/database.types';
import type {
  CommercialPitchPacketViewModel,
  StudioRosterCardViewModel,
  StudioRosterProfile,
} from '@/lib/types/phase9-studio-bridge.types';
import {
  buildRosterCardFromPitchPacket,
  FALLBACK_NEON_AUTEUR_PITCH_PACKET,
  FALLBACK_STUDIO_ROSTER,
  synthesizePitchPacketFromCreatorData,
} from '@/lib/studio-bridge/roster-compiler';

const AUTH_OR_KEY_ERROR_RE = /invalid api key|jwt|401|apikey|unauthorized/i;

function warnIfUnexpectedQueryError(context: string, err: unknown): void {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message ?? '')
        : String(err ?? '');
  if (!AUTH_OR_KEY_ERROR_RE.test(message)) {
    console.warn(context, message);
  }
}

function createPublicAnonClient() {
  return createSupabaseJsClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );
}

const CREATOR_BASE_SELECT =
  'id, auth_user_id, handle, display_name, bio, avatar_url, x_handle, reddit_handle, youtube_channel_url, tier, custom_domain, lemon_squeezy_customer_id, tip_jar_url, affiliate_overrides, is_claimed, created_at, updated_at';

const CREATOR_EXTENDED_SELECT = `${CREATOR_BASE_SELECT}, profile_class, maker_level, maker_badge_active, maker_criteria_exempt, studio_bridge_eligible`;

function isEligibleLegacyOrClassCreator(creator: Creator): boolean {
  const normalized = normalizeCreatorClassState(creator);
  return isAlthingEligible({
    profileClass: normalized.profile_class,
    makerLevel: normalized.maker_level,
    creatorTier: creator.tier,
    studioBridgeEligible: normalized.studio_bridge_eligible,
    isCurator: false,
  });
}

async function fetchPublicStudioRosterUncached(): Promise<{
  cards: StudioRosterCardViewModel[];
  schema0009Applied: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return { cards: FALLBACK_STUDIO_ROSTER, schema0009Applied: false };
  }

  try {
    const supabase = createPublicAnonClient();

    const [rosterRes, creatorsExtRes] = await Promise.all([
      supabase
        .from('studio_roster_profiles')
        .select('*')
        .eq('is_listed', true)
        .neq('availability_status', 'hidden'),
      supabase.from('creators').select(CREATOR_EXTENDED_SELECT),
    ]);

    let schema0009Applied = true;
    let rosterProfiles: StudioRosterProfile[] = [];
    if (rosterRes.error) {
      if (isMissingSchemaError(rosterRes.error)) {
        schema0009Applied = false;
      } else {
        warnIfUnexpectedQueryError(
          '[studio-bridge/queries] roster profiles query warning:',
          rosterRes.error
        );
        return { cards: FALLBACK_STUDIO_ROSTER, schema0009Applied: false };
      }
    } else {
      rosterProfiles = (rosterRes.data ?? []) as StudioRosterProfile[];
    }

    let creatorRows: Creator[] = [];
    if (creatorsExtRes.error) {
      if (isMissingSchemaError(creatorsExtRes.error)) {
        const fallbackCreatorsRes = await supabase
          .from('creators')
          .select(CREATOR_BASE_SELECT);
        if (fallbackCreatorsRes.error) {
          warnIfUnexpectedQueryError(
            '[studio-bridge/queries] creators fallback query warning:',
            fallbackCreatorsRes.error
          );
          return { cards: FALLBACK_STUDIO_ROSTER, schema0009Applied: false };
        }
        creatorRows = (fallbackCreatorsRes.data ?? []) as Creator[];
      } else {
        warnIfUnexpectedQueryError(
          '[studio-bridge/queries] creators query warning:',
          creatorsExtRes.error
        );
        return { cards: FALLBACK_STUDIO_ROSTER, schema0009Applied: false };
      }
    } else {
      creatorRows = (creatorsExtRes.data ?? []) as Creator[];
    }

    const rosterByCreatorId = new Map<string, StudioRosterProfile>();
    for (const rp of rosterProfiles) {
      rosterByCreatorId.set(rp.creator_id, rp);
    }

    const eligibleCreators = creatorRows.filter((creator) => {
      const rp = rosterByCreatorId.get(creator.id);
      if (rp && (!rp.is_listed || rp.availability_status === 'hidden')) {
        return false;
      }
      return isEligibleLegacyOrClassCreator(creator);
    });

    if (eligibleCreators.length === 0) {
      return { cards: FALLBACK_STUDIO_ROSTER, schema0009Applied };
    }

    const creatorIds = eligibleCreators.map((c) => c.id);
    const { data: seriesData, error: seriesErr } = await supabase
      .from('series')
      .select('*')
      .in('creator_id', creatorIds)
      .eq('is_published', true)
      .order('created_at', { ascending: false });

    const seriesRows = seriesErr ? [] : ((seriesData ?? []) as Series[]);
    if (seriesErr) {
      console.warn('[studio-bridge/queries] series query warning:', seriesErr.message);
    }

    const seriesIds = seriesRows.map((s) => s.id);
    const [episodesRes, biblesRes, craftRes] =
      seriesIds.length > 0
        ? await Promise.all([
            supabase
              .from('episodes')
              .select('*')
              .in('series_id', seriesIds)
              .order('season_number', { ascending: true })
              .order('episode_number', { ascending: true }),
            supabase.from('show_bibles').select('*').in('series_id', seriesIds),
            supabase
              .from('series_craft_comparisons')
              .select('*')
              .in('series_id', seriesIds)
              .order('sort_order', { ascending: true }),
          ])
        : [
            { data: [], error: null },
            { data: [], error: null },
            { data: [], error: null },
          ];

    const episodeRows = episodesRes.error ? [] : ((episodesRes.data ?? []) as Episode[]);
    const bibleRows = biblesRes.error
      ? []
      : ((biblesRes.data ?? []) as RawShowBibleRow[]).map((raw) => normalizeShowBible(raw));
    const craftRows =
      craftRes.error && !isMissingSchemaError(craftRes.error)
        ? []
        : ((craftRes.data ?? []) as Array<EmbeddedCraftComparison & { series_id: string }>);

    const seriesByCreator = new Map<string, Series[]>();
    for (const s of seriesRows) {
      const list = seriesByCreator.get(s.creator_id) ?? [];
      list.push(s);
      seriesByCreator.set(s.creator_id, list);
    }

    const cards: StudioRosterCardViewModel[] = eligibleCreators.map((creator) => {
      const cSeries = seriesByCreator.get(creator.id) ?? [];
      const cSeriesIds = new Set(cSeries.map((s) => s.id));
      const cEpisodes = episodeRows.filter((ep) => cSeriesIds.has(ep.series_id));
      const cBibles: ShowBible[] = bibleRows.filter((b) => cSeriesIds.has(b.series_id));
      const cCraft = craftRows.filter((c) => cSeriesIds.has(c.series_id));
      const rp = rosterByCreatorId.get(creator.id) ?? null;

      const packet = synthesizePitchPacketFromCreatorData({
        creator,
        rosterProfile: rp,
        seriesList: cSeries,
        episodes: cEpisodes,
        showBibles: cBibles,
        craftComparisons: cCraft,
        schema0009Applied,
      });

      return buildRosterCardFromPitchPacket(packet);
    });

    cards.sort((a, b) => {
      const aOpen = a.availabilityStatus === 'open_for_briefs' ? 0 : 1;
      const bOpen = b.availabilityStatus === 'open_for_briefs' ? 0 : 1;
      if (aOpen !== bOpen) return aOpen - bOpen;
      if (b.makerLevel !== a.makerLevel) return b.makerLevel - a.makerLevel;
      return b.compliance.clearanceScore - a.compliance.clearanceScore;
    });

    return { cards, schema0009Applied };
  } catch (err) {
    console.warn('[studio-bridge/queries] roster fetch failed, returning fallback:', err);
    return { cards: FALLBACK_STUDIO_ROSTER, schema0009Applied: false };
  }
}

export const getPublicStudioRosterSnapshot = unstable_cache(
  fetchPublicStudioRosterUncached,
  ['ff-studio-roster-v1'],
  {
    revalidate: 45,
    tags: [CACHE_TAGS.ROSTER, CACHE_TAGS.CREATORS, CACHE_TAGS.SERIES],
  }
);

export async function getCommercialPitchPacketByHandle(
  rawHandle: string,
  viewerUserId?: string | null,
  viewerIsCurator = false
): Promise<CommercialPitchPacketViewModel | null> {
  const cleanHandle = rawHandle.trim().replace(/^@+/, '').toLowerCase();
  if (!cleanHandle) return null;

  if (!isSupabaseConfigured()) {
    return cleanHandle === 'neon_auteur' ? FALLBACK_NEON_AUTEUR_PITCH_PACKET : null;
  }

  try {
    const adminClient = viewerIsCurator ? createAdminClient() : null;
    const supabase = adminClient ?? (await createClient());

    let creator: Creator | null = null;
    const extRes = await supabase
      .from('creators')
      .select(CREATOR_EXTENDED_SELECT)
      .eq('handle', cleanHandle)
      .maybeSingle();

    if (extRes.error) {
      if (isMissingSchemaError(extRes.error)) {
        const baseRes = await supabase
          .from('creators')
          .select(CREATOR_BASE_SELECT)
          .eq('handle', cleanHandle)
          .maybeSingle();
        if (baseRes.error) {
          warnIfUnexpectedQueryError('[studio-bridge/queries] pitch creator base error:', baseRes.error);
          return cleanHandle === 'neon_auteur' ? FALLBACK_NEON_AUTEUR_PITCH_PACKET : null;
        }
        creator = (baseRes.data as Creator | null) ?? null;
      } else {
        warnIfUnexpectedQueryError('[studio-bridge/queries] pitch creator error:', extRes.error);
        return cleanHandle === 'neon_auteur' ? FALLBACK_NEON_AUTEUR_PITCH_PACKET : null;
      }
    } else {
      creator = (extRes.data as Creator | null) ?? null;
    }

    if (!creator) {
      return null;
    }

    const isOwner = Boolean(
      viewerUserId && creator.auth_user_id && creator.auth_user_id === viewerUserId
    );
    const caps = resolveForgeCapabilities(creator, false);
    const eligiblePublic =
      caps.isStudioBridgeEligible || isEligibleLegacyOrClassCreator(creator);

    if (!eligiblePublic && !isOwner && !viewerIsCurator) {
      return null;
    }

    const seriesQuery = supabase
      .from('series')
      .select('*')
      .eq('creator_id', creator.id)
      .order('created_at', { ascending: false });

    const [rosterRes, seriesRes] = await Promise.all([
      supabase
        .from('studio_roster_profiles')
        .select('*')
        .eq('creator_id', creator.id)
        .maybeSingle(),
      isOwner || viewerIsCurator ? seriesQuery : seriesQuery.eq('is_published', true),
    ]);

    let schema0009Applied = true;
    let rosterProfile: StudioRosterProfile | null = null;
    if (rosterRes.error) {
      if (isMissingSchemaError(rosterRes.error)) {
        schema0009Applied = false;
      } else {
        console.warn(
          '[studio-bridge/queries] pitch roster profile warning:',
          rosterRes.error.message
        );
      }
    } else {
      rosterProfile = (rosterRes.data as StudioRosterProfile | null) ?? null;
    }

    const seriesList = seriesRes.error ? [] : ((seriesRes.data ?? []) as Series[]);
    const seriesIds = seriesList.map((s) => s.id);

    const [episodesRes, biblesRes, craftRes] =
      seriesIds.length > 0
        ? await Promise.all([
            supabase
              .from('episodes')
              .select('*')
              .in('series_id', seriesIds)
              .order('season_number', { ascending: true })
              .order('episode_number', { ascending: true }),
            supabase.from('show_bibles').select('*').in('series_id', seriesIds),
            supabase
              .from('series_craft_comparisons')
              .select('*')
              .in('series_id', seriesIds)
              .order('sort_order', { ascending: true }),
          ])
        : [
            { data: [], error: null },
            { data: [], error: null },
            { data: [], error: null },
          ];

    const episodes = episodesRes.error ? [] : ((episodesRes.data ?? []) as Episode[]);
    const showBibles = biblesRes.error
      ? []
      : ((biblesRes.data ?? []) as RawShowBibleRow[]).map((raw) => normalizeShowBible(raw));
    const craftComparisons =
      craftRes.error && !isMissingSchemaError(craftRes.error)
        ? []
        : ((craftRes.data ?? []) as EmbeddedCraftComparison[]);

    return synthesizePitchPacketFromCreatorData({
      creator,
      rosterProfile,
      seriesList,
      episodes,
      showBibles,
      craftComparisons,
      schema0009Applied,
    });
  } catch (err) {
    console.warn('[studio-bridge/queries] getCommercialPitchPacketByHandle error:', err);
    return cleanHandle === 'neon_auteur' ? FALLBACK_NEON_AUTEUR_PITCH_PACKET : null;
  }
}
