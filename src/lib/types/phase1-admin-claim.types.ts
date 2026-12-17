import type {
  AspectRatio,
  CharacterSheetItem,
  CreatorTier,
  GenerationStackItem,
  HumanAuthorshipLog,
  PromptLedgerItem,
  SeriesAspectRatio,
  SeriesFormat,
} from '@/lib/types/database.types';

export interface ApiErrorResponse {
  ok: false;
  error: string;
  code?: string;
}

/* -------------------------------------------------------------------------- */
/* Lane A: Founder Moderation Control Room (/admin)                            */
/* -------------------------------------------------------------------------- */

export interface AdminCreatorRow {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  tier: CreatorTier;
  is_claimed: boolean;
  is_concierge_seeded: boolean;
  usco_verified: boolean;
  x_handle: string | null;
  reddit_handle: string | null;
  youtube_channel_url: string | null;
  created_at: string;
  series_count: number;
  claim_token: string | null;
  claim_expires_at: string | null;
  claim_claimed_at: string | null;
  claim_url: string | null;
}

export interface AdminSeriesRow {
  id: string;
  creator_id: string;
  creator_handle: string;
  creator_display_name: string;
  creator_is_claimed: boolean;
  title: string;
  slug: string;
  logline: string;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[];
  poster_url: string | null;
  episode_count: number;
  is_published: boolean;
  is_featured: boolean;
  usco_verified: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminKpiSummary {
  totalSeries: number;
  publishedSeries: number;
  featuredSeries: number;
  totalCreators: number;
  unclaimedCreators: number;
  claimedCreators: number;
  activeClaimTokens: number;
  totalEpisodes: number;
}

export interface AdminDashboardSnapshot {
  kpis: AdminKpiSummary;
  series: AdminSeriesRow[];
  creators: AdminCreatorRow[];
  canonicalOrigin: string;
  generatedAt: string;
}

export interface AdminSeriesPatchPayload {
  is_published?: boolean;
  is_featured?: boolean;
  usco_verified?: boolean;
}

export interface AdminSeriesPatchResponse {
  ok: true;
  series: {
    id: string;
    is_published: boolean;
    is_featured: boolean;
    usco_verified: boolean;
    updated_at: string;
  };
}

export interface AdminMintTokenPayload {
  creatorId: string;
  expiresInDays?: number;
  rotate?: boolean;
}

export interface AdminMintTokenResult {
  ok: true;
  creatorId: string;
  creatorHandle: string;
  claimToken: string;
  claimUrl: string;
  expiresAt: string;
  claimedAt: string | null;
}

/* -------------------------------------------------------------------------- */
/* Lane B: 3-Minute Concierge Ingestion Studio (/admin/concierge)             */
/* -------------------------------------------------------------------------- */

export interface ConciergeExistingCreatorOption {
  id: string;
  handle: string;
  display_name: string;
  tier: CreatorTier;
  is_claimed: boolean;
  usco_verified: boolean;
  x_handle: string | null;
  reddit_handle: string | null;
  youtube_channel_url: string | null;
  claim_token: string | null;
}

export interface ConciergeCreatorDraft {
  mode: 'new' | 'existing';
  existingCreatorId?: string | null;
  handle: string;
  display_name: string;
  bio?: string;
  avatar_url?: string | null;
  tier: CreatorTier;
  x_handle?: string | null;
  reddit_handle?: string | null;
  youtube_channel_url?: string | null;
  usco_verified?: boolean;
}

export interface ConciergeSeriesDraft {
  title: string;
  slug: string;
  logline: string;
  synopsis?: string;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[];
  poster_url?: string | null;
  is_published: boolean;
  is_featured: boolean;
}

export interface ConciergeEpisodeDraft {
  season_number: number;
  episode_number: number;
  title: string;
  synopsis?: string;
  video_url: string;
  aspect_ratio: AspectRatio;
  duration_seconds?: number | null;
  thumbnail_url?: string | null;
  is_published: boolean;
}

export interface ConciergeShowBibleDraft {
  generation_stack: GenerationStackItem[];
  character_sheets: CharacterSheetItem[];
  prompt_ledger: PromptLedgerItem[];
  human_authorship_log: HumanAuthorshipLog;
}

export interface ConciergeIngestPayload {
  creator: ConciergeCreatorDraft;
  series: ConciergeSeriesDraft;
  episodes: ConciergeEpisodeDraft[];
  showBible: ConciergeShowBibleDraft;
  mintClaimToken: boolean;
  claimExpiresInDays?: number;
}

export interface ConciergeIngestResponse {
  ok: true;
  creatorId: string;
  creatorHandle: string;
  seriesId: string;
  seriesSlug: string;
  seriesUrl: string;
  episodeCount: number;
  showBibleId: string;
  claimToken: string | null;
  claimUrl: string | null;
  claimExpiresAt: string | null;
}

/* -------------------------------------------------------------------------- */
/* Lane C: 1-Click Creator Claim Engine (/claim/[token])                      */
/* -------------------------------------------------------------------------- */

export type ClaimTokenStatus =
  | 'valid'
  | 'expired'
  | 'already_claimed'
  | 'not_found'
  | 'not_configured';

export type ClaimMergeStrategy =
  | 'auto'
  | 'replace_empty_profile'
  | 'transfer_series_to_existing';

export interface ClaimSeriesPreview {
  id: string;
  title: string;
  slug: string;
  logline: string;
  poster_url: string | null;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[];
  episode_count: number;
  is_published: boolean;
}

export interface ClaimCreatorPreview {
  id: string;
  handle: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  tier: CreatorTier;
  is_claimed: boolean;
  usco_verified: boolean;
  x_handle: string | null;
  reddit_handle: string | null;
  youtube_channel_url: string | null;
}

export interface ClaimConflictInfo {
  hasExistingProfile: boolean;
  existingCreatorId: string | null;
  existingHandle: string | null;
  existingDisplayName: string | null;
  existingSeriesCount: number;
  isAlreadyThisCreator: boolean;
}

export interface ClaimPageViewModel {
  status: ClaimTokenStatus;
  token: string;
  expiresAt: string | null;
  claimedAt: string | null;
  targetCreator: ClaimCreatorPreview | null;
  targetSeries: ClaimSeriesPreview[];
  primarySeries: ClaimSeriesPreview | null;
  authenticatedUser: {
    id: string;
    email: string | null;
  } | null;
  conflict: ClaimConflictInfo;
}

export interface ClaimRedeemPayload {
  token: string;
  mergeStrategy?: ClaimMergeStrategy;
  updatedHandle?: string;
  updatedDisplayName?: string;
  updatedBio?: string;
}

export interface ClaimRedeemResponse {
  ok: true;
  strategyApplied:
    | 'direct_claim'
    | 'replace_empty_profile'
    | 'transfer_series_to_existing'
    | 'already_owned';
  creatorId: string;
  creatorHandle: string;
  transferredSeriesCount: number;
  redirectTo: string;
}
