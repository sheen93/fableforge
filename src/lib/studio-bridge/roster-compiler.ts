import { normalizeCreatorClassState } from '@/lib/constants/classes';
import type {
  Creator,
  EmbeddedCraftComparison,
  Episode,
  Series,
  ShowBible,
} from '@/lib/types/database.types';
import type {
  BriefBudgetBand,
  BriefTimelineWindow,
  CommercialPitchPacketViewModel,
  PitchSeriesDossierItem,
  RosterAvailabilityStatus,
  RosterTurnaroundWindow,
  StudioBriefStatus,
  StudioComplianceSummary,
  StudioRosterCardViewModel,
  StudioRosterProfile,
} from '@/lib/types/phase9-studio-bridge.types';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';

export const AVAILABILITY_LABELS: Record<
  RosterAvailabilityStatus,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  open_for_briefs: {
    label: 'Open for Commissions',
    shortLabel: 'Available',
    badgeClass: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
  },
  limited_availability: {
    label: 'Limited Availability',
    shortLabel: 'Limited',
    badgeClass: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]',
  },
  booked: {
    label: 'Currently Booked',
    shortLabel: 'Booked',
    badgeClass: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]',
  },
  hidden: {
    label: 'Hidden from Althing',
    shortLabel: 'Hidden',
    badgeClass: 'border-[#E2DFD7] bg-[#F1EFEA] text-[#57534E]',
  },
};

export const TURNAROUND_LABELS: Record<RosterTurnaroundWindow, string> = {
  '48_to_72_hours': '48–72 Hours',
  '5_to_10_days': '5–10 Days',
  '2_to_4_weeks': '2–4 Weeks',
  custom_retainer: 'Custom Retainer',
};

export const BUDGET_BAND_LABELS: Record<BriefBudgetBand, string> = {
  '1000_to_2500': '$1,000 – $2,500',
  '2500_to_5000': '$2,500 – $5,000',
  '5000_to_15000': '$5,000 – $15,000',
  '15000_plus': '$15,000+',
  retainer_tbd: 'Retainer / TBD',
};

export const TIMELINE_WINDOW_LABELS: Record<BriefTimelineWindow, string> = {
  rush_72h: 'Rush (72 Hours)',
  '1_week': '1 Week',
  '2_weeks': '2 Weeks',
  '1_month_plus': '1 Month+',
  flexible: 'Flexible',
};

export const BRIEF_STATUS_LABELS: Record<
  StudioBriefStatus,
  { label: string; badgeClass: string }
> = {
  pending_curator: {
    label: 'Pending Review',
    badgeClass: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]',
  },
  dispatched_to_maker: {
    label: 'Direct Oathring',
    badgeClass: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
  },
  open_guild_board: {
    label: 'Open Althing',
    badgeClass: 'border-[#191817]/20 bg-[#ECE9E1] text-[#191817]',
  },
  in_discussion: {
    label: 'Active Oathring',
    badgeClass: 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]',
  },
  awarded: {
    label: 'Oathring Awarded',
    badgeClass: 'border-[#191817] bg-[#191817] text-[#FAF9F6]',
  },
  declined: {
    label: 'Declined',
    badgeClass: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]',
  },
  spam_archived: {
    label: 'Archived / Spam',
    badgeClass: 'border-[#E2DFD7] bg-[#F1EFEA] text-[#57534E]',
  },
};

export const COMMERCIAL_SPECIALTY_OPTIONS: readonly string[] = [
  'Spec Ad & Commercial',
  'Documentary',
  'Architecture & Design',
  'Science & Tech',
  'Educational & Explainer',
  'Music Video',
  'Sci-Fi',
  'Cyberpunk',
  'Neo-Noir',
  'Drama',
  'Thriller',
  'History',
];

export const VERIFIED_TOOL_OPTIONS: readonly string[] = [
  'Kling',
  'Higgsfield',
  'Veo / Flow',
  'Runway',
  'Luma',
  'ComfyUI',
  'ElevenLabs',
  'DaVinci Resolve',
  'Midjourney',
];

export const DELIVERABLE_FORMAT_OPTIONS: readonly string[] = [
  '16:9',
  '9:16',
  '2.35:1',
  '4:3',
  '1:1',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidWorkEmail(email: string): boolean {
  const clean = email.trim();
  if (clean.length < 5 || clean.length > 180) return false;
  return EMAIL_RE.test(clean);
}

export function maskWorkEmail(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return '***@***';
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  const prefix = local.length >= 2 ? local.slice(0, 2) : local.slice(0, 1);
  return `${prefix}***@${domain}`;
}

export function generateBriefReferenceCode(
  now: Date = new Date(),
  randomHex?: string
): string {
  const year = now.getUTCFullYear();
  let suffix = '';
  if (typeof randomHex === 'string' && /^[0-9a-fA-F]{4,}$/.test(randomHex.trim())) {
    suffix = randomHex.trim().slice(0, 4).toUpperCase();
  } else if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const bytes = new Uint8Array(2);
    globalThis.crypto.getRandomValues(bytes);
    suffix = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  } else {
    suffix = Math.floor(Math.random() * 0xffff)
      .toString(16)
      .padStart(4, '0')
      .toUpperCase();
  }
  return `FF-BRIEF-${year}-${suffix}`;
}

export function formatUsdAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `$${safe.toLocaleString('en-US')}`;
}

export function compileDirectorComplianceSummary(params: {
  seriesList: Array<Pick<Series, 'usco_human_authorship_verified'>>;
  showBibles: ShowBible[];
  craftComparisons: EmbeddedCraftComparison[];
  rosterProfile: StudioRosterProfile | null;
}): StudioComplianceSummary {
  const uscoVerifiedSeriesCount = params.seriesList.filter((s) =>
    Boolean(s.usco_human_authorship_verified)
  ).length;
  const showBibleCount = params.showBibles.length;

  let craftHoursFromBibles = 0;
  const seenComparisonIds = new Set<string>();
  let combinedComparisonCount = 0;
  let comparisonMinutes = 0;

  for (const bible of params.showBibles) {
    const log = bible.human_authorship_log;
    if (typeof log?.manual_inpainting_hours === 'number' && Number.isFinite(log.manual_inpainting_hours)) {
      craftHoursFromBibles += Math.max(0, log.manual_inpainting_hours);
    }
    if (Array.isArray(log?.craft_comparisons)) {
      for (const comp of log.craft_comparisons) {
        if (!comp?.id || seenComparisonIds.has(comp.id)) continue;
        seenComparisonIds.add(comp.id);
        combinedComparisonCount += 1;
        if (typeof comp.manual_minutes_logged === 'number' && Number.isFinite(comp.manual_minutes_logged)) {
          comparisonMinutes += Math.max(0, comp.manual_minutes_logged);
        }
      }
    }
  }

  for (const comp of params.craftComparisons) {
    if (!comp?.id || seenComparisonIds.has(comp.id)) continue;
    seenComparisonIds.add(comp.id);
    combinedComparisonCount += 1;
    if (typeof comp.manual_minutes_logged === 'number' && Number.isFinite(comp.manual_minutes_logged)) {
      comparisonMinutes += Math.max(0, comp.manual_minutes_logged);
    }
  }

  const totalLoggedCraftHours = Number(
    (craftHoursFromBibles + comparisonMinutes / 60).toFixed(1)
  );

  const euArt50Ready = params.rosterProfile ? params.rosterProfile.eu_ai_act_art50_ready : true;
  const likenessIpCleanAttested = params.rosterProfile
    ? params.rosterProfile.likeness_ip_clean_attested
    : true;
  const offersNleStems = params.rosterProfile ? params.rosterProfile.offers_nle_stems : true;

  let score = 20;
  if (uscoVerifiedSeriesCount > 0) {
    score += Math.min(25, uscoVerifiedSeriesCount * 15);
  }
  if (showBibleCount > 0) {
    score += Math.min(20, showBibleCount * 12);
  }
  if (combinedComparisonCount > 0) {
    score += Math.min(15, combinedComparisonCount * 5);
  }
  if (totalLoggedCraftHours > 0) {
    score += Math.min(8, Math.round(totalLoggedCraftHours));
  }
  if (euArt50Ready) score += 4;
  if (likenessIpCleanAttested) score += 4;
  if (offersNleStems) score += 4;

  const clearanceScore = Math.min(100, Math.max(0, Math.round(score)));

  return {
    uscoVerifiedSeriesCount,
    showBibleCount,
    craftComparisonCount: combinedComparisonCount,
    totalLoggedCraftHours,
    euArt50Ready,
    likenessIpCleanAttested,
    offersNleStems,
    clearanceScore,
  };
}

function collectVerifiedToolStack(params: {
  showBibles: ShowBible[];
  rosterProfile: StudioRosterProfile | null;
}): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  if (params.rosterProfile) {
    for (const tool of params.rosterProfile.verified_tool_stack) {
      pushUnique(tool);
    }
  }

  for (const bible of params.showBibles) {
    for (const item of bible.generation_stack) {
      if (item.tool_name) pushUnique(item.tool_name);
    }
  }

  if (result.length === 0) {
    pushUnique('Kling');
    pushUnique('Veo / Flow');
    pushUnique('DaVinci Resolve');
  }

  return result.slice(0, 12);
}

function collectSpecialties(params: {
  seriesList: Series[];
  rosterProfile: StudioRosterProfile | null;
}): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const pushUnique = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  if (params.rosterProfile && params.rosterProfile.commercial_specialties.length > 0) {
    for (const item of params.rosterProfile.commercial_specialties) {
      pushUnique(item);
    }
  }

  for (const s of params.seriesList) {
    for (const tag of s.genre_tags ?? []) {
      pushUnique(tag);
    }
  }

  if (result.length === 0) {
    pushUnique('Spec Ad & Commercial');
  }

  return result.slice(0, 8);
}

export function synthesizePitchPacketFromCreatorData(params: {
  creator: Creator;
  rosterProfile: StudioRosterProfile | null;
  seriesList: Series[];
  episodes: Episode[];
  showBibles: ShowBible[];
  craftComparisons: EmbeddedCraftComparison[];
  schema0009Applied: boolean;
}): CommercialPitchPacketViewModel {
  const { creator, rosterProfile, seriesList, episodes, showBibles, craftComparisons } = params;
  const normalizedClass = normalizeCreatorClassState(creator);

  // Merge DB craft comparisons with embedded Show Bible comparisons deduplicated by id
  const mergedComparisons: EmbeddedCraftComparison[] = [];
  const seenCompIds = new Set<string>();
  for (const comp of craftComparisons) {
    if (!comp?.id || seenCompIds.has(comp.id)) continue;
    seenCompIds.add(comp.id);
    mergedComparisons.push(comp);
  }
  for (const bible of showBibles) {
    for (const comp of bible.human_authorship_log?.craft_comparisons ?? []) {
      if (!comp?.id || seenCompIds.has(comp.id)) continue;
      seenCompIds.add(comp.id);
      mergedComparisons.push(comp);
    }
  }

  const episodesBySeries = new Map<string, Episode[]>();
  for (const ep of episodes) {
    const list = episodesBySeries.get(ep.series_id) ?? [];
    list.push(ep);
    episodesBySeries.set(ep.series_id, list);
  }
  for (const list of episodesBySeries.values()) {
    list.sort((a, b) =>
      a.season_number !== b.season_number
        ? a.season_number - b.season_number
        : a.episode_number - b.episode_number
    );
  }

  const biblesBySeries = new Map<string, ShowBible[]>();
  for (const bible of showBibles) {
    const list = biblesBySeries.get(bible.series_id) ?? [];
    list.push(bible);
    biblesBySeries.set(bible.series_id, list);
  }

  const seriesDossiers: PitchSeriesDossierItem[] = seriesList.map((series) => {
    const sEps = episodesBySeries.get(series.id) ?? [];
    const sBibles = biblesBySeries.get(series.id) ?? [];
    const firstEp = sEps[0] ?? null;
    const posterUrl =
      series.cover_poster_url ??
      (firstEp
        ? getEpisodeThumbnailUrl({
            thumbnail_url: firstEp.thumbnail_url,
            video_provider: firstEp.video_provider,
            video_external_id: firstEp.video_external_id,
          })
        : null);
    const embeddedComps = sBibles.reduce(
      (sum, b) => sum + (b.human_authorship_log?.craft_comparisons?.length ?? 0),
      0
    );
    return {
      seriesId: series.id,
      slug: series.slug,
      title: series.title,
      logline: series.logline,
      formatType: series.format_type,
      primaryAspectRatio: series.primary_aspect_ratio,
      coverPosterUrl: posterUrl,
      uscoVerified: Boolean(series.usco_human_authorship_verified),
      hasShowBible: sBibles.length > 0,
      episodeCount: sEps.length,
      craftComparisonCount: embeddedComps,
      genreTags: Array.isArray(series.genre_tags) ? series.genre_tags : [],
    };
  });

  const flagshipSeries =
    (rosterProfile?.flagship_series_id
      ? seriesDossiers.find((d) => d.seriesId === rosterProfile.flagship_series_id)
      : null) ??
    seriesDossiers.find((d) => d.uscoVerified) ??
    seriesDossiers[0] ??
    null;

  const flagshipEpisodes = flagshipSeries
    ? episodesBySeries.get(flagshipSeries.seriesId) ?? []
    : [];

  const reelEpisode =
    (rosterProfile?.reel_episode_id
      ? episodes.find((e) => e.id === rosterProfile.reel_episode_id)
      : null) ??
    flagshipEpisodes[0] ??
    episodes[0] ??
    null;

  const compliance = compileDirectorComplianceSummary({
    seriesList,
    showBibles,
    craftComparisons: mergedComparisons,
    rosterProfile,
  });

  const verifiedToolStack = collectVerifiedToolStack({ showBibles, rosterProfile });
  const commercialSpecialties = collectSpecialties({ seriesList, rosterProfile });

  const defaultHeadline =
    flagshipSeries
      ? `${commercialSpecialties[0] ?? 'AI Cinema'} Director · ${flagshipSeries.title}`
      : 'Clearance-Verified Synthetic Cinema Director';

  return {
    creatorId: creator.id,
    handle: creator.handle,
    displayName: creator.display_name,
    bio: creator.bio ?? null,
    avatarUrl: creator.avatar_url ?? null,
    xHandle: creator.x_handle ?? null,
    youtubeChannelUrl: creator.youtube_channel_url ?? null,
    tier: creator.tier,
    profileClass: normalizedClass.profile_class,
    makerLevel: normalizedClass.maker_level,
    makerBadgeActive: normalizedClass.maker_badge_active,
    studioBridgeEligible:
      normalizedClass.studio_bridge_eligible ||
      creator.tier === 'studio' ||
      creator.tier === 'pro_auteur' ||
      creator.tier === 'founding_15',
    rosterProfile,
    headline: rosterProfile?.headline?.trim() || defaultHeadline,
    availabilityStatus: rosterProfile?.availability_status ?? 'open_for_briefs',
    dayRateMinUsd: rosterProfile?.day_rate_min_usd ?? null,
    projectMinBudgetUsd: rosterProfile?.project_min_budget_usd ?? 2500,
    turnaroundWindow: rosterProfile?.turnaround_window ?? '5_to_10_days',
    commercialSpecialties,
    verifiedToolStack,
    deliverableFormats:
      rosterProfile && rosterProfile.deliverable_formats.length > 0
        ? rosterProfile.deliverable_formats
        : ['16:9', '9:16', '2.35:1'],
    locationTimezone: rosterProfile?.location_timezone?.trim() || 'Remote · Global',
    pitchBioMarkdown:
      rosterProfile?.pitch_bio_markdown?.trim() ||
      creator.bio?.trim() ||
      'Clearance-first director crafting serialized narrative films, brand spec spots, and documented Show Bibles with cryptographic SHA-256 authorship dossiers.',
    notableCredits:
      rosterProfile && rosterProfile.notable_credits.length > 0
        ? rosterProfile.notable_credits
        : seriesDossiers.slice(0, 3).map((d) => d.title),
    flagshipSeries,
    reelEpisode,
    reelDurationSeconds: reelEpisode?.duration_seconds ?? null,
    reelAspectRatio: reelEpisode?.aspect_ratio ?? flagshipSeries?.primaryAspectRatio ?? '16:9',
    seriesDossiers,
    craftComparisons: mergedComparisons,
    compliance,
    schema0009Applied: params.schema0009Applied,
    profileSource: rosterProfile ? 'database_0009' : 'synthesized',
  };
}

export function buildRosterCardFromPitchPacket(
  packet: CommercialPitchPacketViewModel
): StudioRosterCardViewModel {
  return {
    creatorId: packet.creatorId,
    handle: packet.handle,
    displayName: packet.displayName,
    avatarUrl: packet.avatarUrl,
    tier: packet.tier,
    profileClass: packet.profileClass,
    makerLevel: packet.makerLevel,
    makerBadgeActive: packet.makerBadgeActive,
    studioBridgeEligible: packet.studioBridgeEligible,
    headline: packet.headline,
    availabilityStatus: packet.availabilityStatus,
    dayRateMinUsd: packet.dayRateMinUsd,
    projectMinBudgetUsd: packet.projectMinBudgetUsd,
    turnaroundWindow: packet.turnaroundWindow,
    commercialSpecialties: packet.commercialSpecialties,
    verifiedToolStack: packet.verifiedToolStack,
    deliverableFormats: packet.deliverableFormats,
    locationTimezone: packet.locationTimezone,
    flagshipSeriesSlug: packet.flagshipSeries?.slug ?? null,
    flagshipSeriesTitle: packet.flagshipSeries?.title ?? null,
    flagshipPosterUrl: packet.flagshipSeries?.coverPosterUrl ?? null,
    flagshipAspectRatio: packet.flagshipSeries?.primaryAspectRatio ?? '16:9',
    publishedSeriesCount: packet.seriesDossiers.length,
    compliance: packet.compliance,
    profileSource: packet.profileSource,
  };
}

export const FALLBACK_NEON_AUTEUR_PITCH_PACKET: CommercialPitchPacketViewModel = {
  creatorId: '00000000-0000-0000-0000-000000000901',
  handle: 'neon_auteur',
  displayName: 'Kaelen Voss',
  bio: 'Director specializing in neo-noir speculative worlds, commercial spec spots, and continuity-locked Show Bibles.',
  avatarUrl: null,
  xHandle: 'neon_auteur',
  youtubeChannelUrl: null,
  tier: 'founding_15',
  profileClass: 'maker',
  makerLevel: 4,
  makerBadgeActive: true,
  studioBridgeEligible: true,
  rosterProfile: null,
  headline: 'Commercial Neo-Noir & Spec Brand Films · USCO Dossiers & Resolve Stems',
  availabilityStatus: 'open_for_briefs',
  dayRateMinUsd: 1400,
  projectMinBudgetUsd: 4500,
  turnaroundWindow: '5_to_10_days',
  commercialSpecialties: ['Spec Ad & Commercial', 'Sci-Fi', 'Cyberpunk', 'Documentary'],
  verifiedToolStack: ['Kling', 'Veo / Flow', 'Runway', 'ComfyUI', 'ElevenLabs', 'DaVinci Resolve'],
  deliverableFormats: ['16:9', '9:16', '2.35:1'],
  locationTimezone: 'Remote · EST / Global',
  pitchBioMarkdown:
    'Independent director specializing in continuity-locked narrative spec spots, architectural world films, and broadcast-ready AI/live-action hybrids. Every commercial delivery ships with a SHA-256 Show Bible dossier, EU AI Act Article 50 disclosure manifest, and OpenTimelineIO / DaVinci Resolve edit stems.',
  notableCredits: ['Chronicles of Synthetica (S1 Flagship)', 'FableForge Founding Auteur Showcase'],
  flagshipSeries: {
    seriesId: '00000000-0000-0000-0000-000000000902',
    slug: 'chronicles-of-synthetica',
    title: 'Chronicles of Synthetica',
    logline: 'In a rain-drenched orbital sprawl, an archivist reconstructs erased memories frame by frame.',
    formatType: 'serialized',
    primaryAspectRatio: '2.35:1',
    coverPosterUrl: null,
    uscoVerified: true,
    hasShowBible: true,
    episodeCount: 2,
    craftComparisonCount: 0,
    genreTags: ['Cyberpunk', 'Sci-Fi', 'Neo-Noir'],
  },
  reelEpisode: null,
  reelDurationSeconds: 134,
  reelAspectRatio: '2.35:1',
  seriesDossiers: [
    {
      seriesId: '00000000-0000-0000-0000-000000000902',
      slug: 'chronicles-of-synthetica',
      title: 'Chronicles of Synthetica',
      logline: 'In a rain-drenched orbital sprawl, an archivist reconstructs erased memories frame by frame.',
      formatType: 'serialized',
      primaryAspectRatio: '2.35:1',
      coverPosterUrl: null,
      uscoVerified: true,
      hasShowBible: true,
      episodeCount: 2,
      craftComparisonCount: 0,
      genreTags: ['Cyberpunk', 'Sci-Fi', 'Neo-Noir'],
    },
  ],
  craftComparisons: [],
  compliance: {
    uscoVerifiedSeriesCount: 1,
    showBibleCount: 1,
    craftComparisonCount: 0,
    totalLoggedCraftHours: 14.5,
    euArt50Ready: true,
    likenessIpCleanAttested: true,
    offersNleStems: true,
    clearanceScore: 67,
  },
  schema0009Applied: false,
  profileSource: 'fallback',
};

export const FALLBACK_STUDIO_ROSTER: StudioRosterCardViewModel[] = [
  buildRosterCardFromPitchPacket(FALLBACK_NEON_AUTEUR_PITCH_PACKET),
];

export const MIGRATION_0009_SQL = `-- 0009_studio_bridge_and_briefs.sql
-- Additive, idempotent migration for Phase 9:
-- The "Clearance-First" Studio Bridge — Verified AI Director Hiring Roster & Agency Project Briefs.
-- Safe: preserves migrations 0001 through 0008 untouched.

CREATE TABLE IF NOT EXISTS public.studio_roster_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL UNIQUE REFERENCES public.creators(id) ON DELETE CASCADE,
  headline TEXT NOT NULL DEFAULT '',
  availability_status TEXT NOT NULL DEFAULT 'open_for_briefs'
    CHECK (availability_status IN ('open_for_briefs', 'limited_availability', 'booked', 'hidden')),
  day_rate_min_usd INT
    CHECK (day_rate_min_usd IS NULL OR (day_rate_min_usd >= 100 AND day_rate_min_usd <= 50000)),
  project_min_budget_usd INT NOT NULL DEFAULT 1500
    CHECK (project_min_budget_usd >= 250 AND project_min_budget_usd <= 500000),
  turnaround_window TEXT NOT NULL DEFAULT '5_to_10_days'
    CHECK (turnaround_window IN ('48_to_72_hours', '5_to_10_days', '2_to_4_weeks', 'custom_retainer')),
  commercial_specialties TEXT[] NOT NULL DEFAULT '{}',
  verified_tool_stack TEXT[] NOT NULL DEFAULT '{}',
  flagship_series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  reel_episode_id UUID REFERENCES public.episodes(id) ON DELETE SET NULL,
  location_timezone TEXT NOT NULL DEFAULT 'Remote · Global',
  deliverable_formats TEXT[] NOT NULL DEFAULT ARRAY['16:9', '9:16', '2.35:1'],
  offers_nle_stems BOOLEAN NOT NULL DEFAULT TRUE,
  likeness_ip_clean_attested BOOLEAN NOT NULL DEFAULT TRUE,
  eu_ai_act_art50_ready BOOLEAN NOT NULL DEFAULT TRUE,
  pitch_bio_markdown TEXT NOT NULL DEFAULT '',
  notable_credits TEXT[] NOT NULL DEFAULT '{}',
  is_listed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_studio_roster_listed_avail
  ON public.studio_roster_profiles (is_listed, availability_status, project_min_budget_usd);

ALTER TABLE public.studio_roster_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read listed eligible studio roster profiles" ON public.studio_roster_profiles;
CREATE POLICY "Public read listed eligible studio roster profiles"
  ON public.studio_roster_profiles
  FOR SELECT
  USING (
    is_listed = true
    AND availability_status <> 'hidden'
    AND EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_roster_profiles.creator_id
        AND (
          c.studio_bridge_eligible = true
          OR (c.profile_class = 'maker' AND c.maker_badge_active = true AND c.maker_level >= 4)
        )
    )
  );

DROP POLICY IF EXISTS "Eligible owners manage own studio roster profile" ON public.studio_roster_profiles;
CREATE POLICY "Eligible owners manage own studio roster profile"
  ON public.studio_roster_profiles
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_roster_profiles.creator_id
        AND c.auth_user_id = auth.uid()
        AND (
          c.studio_bridge_eligible = true
          OR (c.profile_class = 'maker' AND c.maker_badge_active = true AND c.maker_level >= 4)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_roster_profiles.creator_id
        AND c.auth_user_id = auth.uid()
        AND (
          c.studio_bridge_eligible = true
          OR (c.profile_class = 'maker' AND c.maker_badge_active = true AND c.maker_level >= 4)
        )
    )
  );

CREATE TABLE IF NOT EXISTS public.studio_project_briefs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  target_creator_id UUID REFERENCES public.creators(id) ON DELETE SET NULL,
  submitter_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  company_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  work_email TEXT NOT NULL,
  company_website TEXT,
  project_title TEXT NOT NULL,
  project_category TEXT NOT NULL DEFAULT 'spec-ad-commercial',
  brief_summary TEXT NOT NULL,
  deliverables_spec TEXT NOT NULL DEFAULT '',
  preferred_tools TEXT[] NOT NULL DEFAULT '{}',
  budget_band TEXT NOT NULL DEFAULT '2500_to_5000'
    CHECK (budget_band IN ('1000_to_2500', '2500_to_5000', '5000_to_15000', '15000_plus', 'retainer_tbd')),
  timeline_window TEXT NOT NULL DEFAULT '2_weeks'
    CHECK (timeline_window IN ('rush_72h', '1_week', '2_weeks', '1_month_plus', 'flexible')),
  requires_usco_dossier BOOLEAN NOT NULL DEFAULT TRUE,
  requires_eu_art50_manifest BOOLEAN NOT NULL DEFAULT TRUE,
  requires_nle_otio_stems BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending_curator'
    CHECK (status IN ('pending_curator', 'dispatched_to_maker', 'open_guild_board', 'in_discussion', 'awarded', 'declined', 'spam_archived')),
  curator_triage_notes TEXT,
  maker_response_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_studio_briefs_status_created
  ON public.studio_project_briefs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_studio_briefs_target_status_created
  ON public.studio_project_briefs (target_creator_id, status, created_at DESC);

ALTER TABLE public.studio_project_briefs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Submitters and dispatched makers read own briefs" ON public.studio_project_briefs;
CREATE POLICY "Submitters and dispatched makers read own briefs"
  ON public.studio_project_briefs
  FOR SELECT
  TO authenticated
  USING (
    submitter_user_id = auth.uid()
    OR (
      status IN ('dispatched_to_maker', 'in_discussion', 'awarded')
      AND EXISTS (
        SELECT 1
        FROM public.creators c
        WHERE c.id = studio_project_briefs.target_creator_id
          AND c.auth_user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Dispatched makers respond to assigned briefs" ON public.studio_project_briefs;
CREATE POLICY "Dispatched makers respond to assigned briefs"
  ON public.studio_project_briefs
  FOR UPDATE
  TO authenticated
  USING (
    status IN ('dispatched_to_maker', 'in_discussion')
    AND EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_project_briefs.target_creator_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    status IN ('dispatched_to_maker', 'in_discussion')
    AND EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_project_briefs.target_creator_id
        AND c.auth_user_id = auth.uid()
    )
  );

UPDATE public.creators
SET studio_bridge_eligible = TRUE
WHERE handle = 'neon_auteur';

INSERT INTO public.studio_roster_profiles (
  creator_id,
  headline,
  availability_status,
  day_rate_min_usd,
  project_min_budget_usd,
  turnaround_window,
  commercial_specialties,
  verified_tool_stack,
  flagship_series_id,
  reel_episode_id,
  location_timezone,
  deliverable_formats,
  offers_nle_stems,
  likeness_ip_clean_attested,
  eu_ai_act_art50_ready,
  pitch_bio_markdown,
  notable_credits,
  is_listed
)
SELECT
  c.id,
  'Commercial Neo-Noir & Spec Brand Films · USCO Dossiers & Resolve Stems',
  'open_for_briefs',
  1400,
  4500,
  '5_to_10_days',
  ARRAY['Spec Ad & Commercial', 'Sci-Fi', 'Cyberpunk', 'Documentary'],
  ARRAY['Kling', 'Veo / Flow', 'Runway', 'ComfyUI', 'ElevenLabs', 'DaVinci Resolve'],
  s.id,
  e.id,
  'Remote · EST / Global',
  ARRAY['16:9', '9:16', '2.35:1'],
  TRUE,
  TRUE,
  TRUE,
  'Independent director specializing in continuity-locked narrative spec spots, architectural world films, and broadcast-ready AI/live-action hybrids. Every commercial delivery ships with a SHA-256 Show Bible dossier, EU AI Act Article 50 disclosure manifest, and OpenTimelineIO / DaVinci Resolve edit stems.',
  ARRAY['Chronicles of Synthetica (S1 Flagship)', 'FableForge Founding Auteur Showcase'],
  TRUE
FROM public.creators c
LEFT JOIN LATERAL (
  SELECT id
  FROM public.series
  WHERE creator_id = c.id AND slug = 'chronicles-of-synthetica'
  LIMIT 1
) s ON TRUE
LEFT JOIN LATERAL (
  SELECT id
  FROM public.episodes
  WHERE series_id = s.id
  ORDER BY season_number ASC, episode_number ASC
  LIMIT 1
) e ON TRUE
WHERE c.handle = 'neon_auteur'
ON CONFLICT (creator_id) DO NOTHING;`;
