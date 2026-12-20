import type { MakerLevel, ProfileClass } from '@/lib/constants/classes';
import type {
  AspectRatio,
  CreatorTier,
  EmbeddedCraftComparison,
  Episode,
  SeriesAspectRatio,
  SeriesFormat,
} from '@/lib/types/database.types';

export type RosterAvailabilityStatus =
  | 'open_for_briefs'
  | 'limited_availability'
  | 'booked'
  | 'hidden';

export type RosterTurnaroundWindow =
  | '48_to_72_hours'
  | '5_to_10_days'
  | '2_to_4_weeks'
  | 'custom_retainer';

export type BriefBudgetBand =
  | '1000_to_2500'
  | '2500_to_5000'
  | '5000_to_15000'
  | '15000_plus'
  | 'retainer_tbd';

export type BriefTimelineWindow =
  | 'rush_72h'
  | '1_week'
  | '2_weeks'
  | '1_month_plus'
  | 'flexible';

export type StudioBriefStatus =
  | 'pending_curator'
  | 'dispatched_to_maker'
  | 'open_guild_board'
  | 'in_discussion'
  | 'awarded'
  | 'declined'
  | 'spam_archived';

export interface StudioRosterProfile {
  id: string;
  creator_id: string;
  headline: string;
  availability_status: RosterAvailabilityStatus;
  day_rate_min_usd: number | null;
  project_min_budget_usd: number;
  turnaround_window: RosterTurnaroundWindow;
  commercial_specialties: string[];
  verified_tool_stack: string[];
  flagship_series_id: string | null;
  reel_episode_id: string | null;
  location_timezone: string;
  deliverable_formats: string[];
  offers_nle_stems: boolean;
  likeness_ip_clean_attested: boolean;
  eu_ai_act_art50_ready: boolean;
  pitch_bio_markdown: string;
  notable_credits: string[];
  is_listed: boolean;
  created_at: string;
  updated_at: string;
}

export interface StudioComplianceSummary {
  uscoVerifiedSeriesCount: number;
  showBibleCount: number;
  craftComparisonCount: number;
  totalLoggedCraftHours: number;
  euArt50Ready: boolean;
  likenessIpCleanAttested: boolean;
  offersNleStems: boolean;
  clearanceScore: number;
}

export interface StudioRosterCardViewModel {
  creatorId: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  tier: CreatorTier;
  profileClass: ProfileClass;
  makerLevel: MakerLevel;
  makerBadgeActive: boolean;
  studioBridgeEligible: boolean;
  headline: string;
  availabilityStatus: RosterAvailabilityStatus;
  dayRateMinUsd: number | null;
  projectMinBudgetUsd: number;
  turnaroundWindow: RosterTurnaroundWindow;
  commercialSpecialties: string[];
  verifiedToolStack: string[];
  deliverableFormats: string[];
  locationTimezone: string;
  flagshipSeriesSlug: string | null;
  flagshipSeriesTitle: string | null;
  flagshipPosterUrl: string | null;
  flagshipAspectRatio: SeriesAspectRatio;
  publishedSeriesCount: number;
  compliance: StudioComplianceSummary;
  profileSource: 'database_0009' | 'synthesized' | 'fallback';
}

export interface PitchSeriesDossierItem {
  seriesId: string;
  slug: string;
  title: string;
  logline: string;
  formatType: SeriesFormat;
  primaryAspectRatio: SeriesAspectRatio;
  coverPosterUrl: string | null;
  uscoVerified: boolean;
  hasShowBible: boolean;
  episodeCount: number;
  craftComparisonCount: number;
  genreTags: string[];
}

export interface CommercialPitchPacketViewModel {
  creatorId: string;
  handle: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  xHandle: string | null;
  youtubeChannelUrl: string | null;
  tier: CreatorTier;
  profileClass: ProfileClass;
  makerLevel: MakerLevel;
  makerBadgeActive: boolean;
  studioBridgeEligible: boolean;
  rosterProfile: StudioRosterProfile | null;
  headline: string;
  availabilityStatus: RosterAvailabilityStatus;
  dayRateMinUsd: number | null;
  projectMinBudgetUsd: number;
  turnaroundWindow: RosterTurnaroundWindow;
  commercialSpecialties: string[];
  verifiedToolStack: string[];
  deliverableFormats: string[];
  locationTimezone: string;
  pitchBioMarkdown: string;
  notableCredits: string[];
  flagshipSeries: PitchSeriesDossierItem | null;
  reelEpisode: Episode | null;
  reelDurationSeconds: number | null;
  reelAspectRatio: AspectRatio | SeriesAspectRatio;
  seriesDossiers: PitchSeriesDossierItem[];
  craftComparisons: EmbeddedCraftComparison[];
  compliance: StudioComplianceSummary;
  schema0009Applied: boolean;
  profileSource: 'database_0009' | 'synthesized' | 'fallback';
}

export interface StudioProjectBrief {
  id: string;
  reference_code: string;
  target_creator_id: string | null;
  target_creator_handle?: string | null;
  target_creator_name?: string | null;
  submitter_user_id: string | null;
  company_name: string;
  contact_name: string;
  work_email: string;
  company_website: string | null;
  project_title: string;
  project_category: string;
  brief_summary: string;
  deliverables_spec: string;
  preferred_tools: string[];
  budget_band: BriefBudgetBand;
  timeline_window: BriefTimelineWindow;
  requires_usco_dossier: boolean;
  requires_eu_art50_manifest: boolean;
  requires_nle_otio_stems: boolean;
  status: StudioBriefStatus;
  curator_triage_notes: string | null;
  maker_response_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface MakerVisibleBrief {
  id: string;
  reference_code: string;
  audience: 'direct' | 'open_guild_board';
  company_name: string;
  contact_name: string;
  contact_email_display: string;
  email_masked: boolean;
  company_website: string | null;
  project_title: string;
  project_category: string;
  brief_summary: string;
  deliverables_spec: string;
  preferred_tools: string[];
  budget_band: BriefBudgetBand;
  timeline_window: BriefTimelineWindow;
  requires_usco_dossier: boolean;
  requires_eu_art50_manifest: boolean;
  requires_nle_otio_stems: boolean;
  status: StudioBriefStatus;
  maker_response_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudioBriefCreatePayload {
  target_creator_id?: string | null;
  company_name: string;
  contact_name: string;
  work_email: string;
  company_website?: string | null;
  project_title: string;
  project_category: string;
  brief_summary: string;
  deliverables_spec?: string;
  preferred_tools?: string[];
  budget_band: BriefBudgetBand;
  timeline_window: BriefTimelineWindow;
  requires_usco_dossier: boolean;
  requires_eu_art50_manifest: boolean;
  requires_nle_otio_stems: boolean;
  website_confirm_hp?: string;
  clientRenderedAtMs?: number;
}

export interface RosterProfileUpsertPayload {
  headline: string;
  availability_status: RosterAvailabilityStatus;
  day_rate_min_usd: number | null;
  project_min_budget_usd: number;
  turnaround_window: RosterTurnaroundWindow;
  commercial_specialties: string[];
  verified_tool_stack: string[];
  flagship_series_id: string | null;
  reel_episode_id: string | null;
  location_timezone: string;
  deliverable_formats: string[];
  offers_nle_stems: boolean;
  likeness_ip_clean_attested: boolean;
  eu_ai_act_art50_ready: boolean;
  pitch_bio_markdown: string;
  notable_credits: string[];
  is_listed: boolean;
}

export interface CuratorBriefTriagePayload {
  id: string;
  status: StudioBriefStatus;
  target_creator_id?: string | null;
  curator_triage_notes?: string | null;
}

export interface StudioRosterDirectoryProps {
  initialCards: StudioRosterCardViewModel[];
  schema0009Applied: boolean;
  isCurator?: boolean;
}

export interface CommercialPitchSheetProps {
  packet: CommercialPitchPacketViewModel;
  isOwnerOrCuratorPreview?: boolean;
  isCurator?: boolean;
}

export interface StudioBriefModalProps {
  open: boolean;
  onClose: () => void;
  isCurator?: boolean;
  targetCreator?: {
    id: string;
    handle: string;
    displayName: string;
    headline?: string;
  } | null;
}

export interface MakerStudioBridgePanelProps {
  creatorId: string | null;
  creatorHandle: string | null;
  creatorDisplayName: string | null;
  isEligible: boolean;
  isCurator: boolean;
  makerLevel: number;
  currentXp?: number;
  uscoVerifiedCount?: number;
  seriesOptions: Array<{ id: string; slug: string; title: string }>;
  episodeOptions: Array<{
    id: string;
    seriesId: string;
    title: string;
    seasonNumber: number;
    episodeNumber: number;
  }>;
}
