import type { MakerLevel, ProfileClass } from '@/lib/constants/classes';
import type {
  AspectRatio,
  CreatorSummary,
  SeriesAspectRatio,
  SeriesFormat,
  VideoProvider,
} from '@/lib/types/database.types';

export type MakerToolkitCategory =
  | 'video_model'
  | 'image_model'
  | 'audio_voice'
  | 'editing_nle'
  | 'lora_checkpoint'
  | 'prompt_preset';

export interface MakerToolkitItem {
  id: string;
  user_id?: string | null;
  creator_id?: string | null;
  tool_name: string;
  category: MakerToolkitCategory;
  tool_slug: string | null;
  external_url: string | null;
  preset_notes: string | null;
  is_pinned: boolean;
  created_at: string;
  source?: 'manual' | 'show_bible' | 'local';
}

export interface MakerToolkitCreatePayload {
  tool_name: string;
  category: MakerToolkitCategory;
  tool_slug?: string | null;
  external_url?: string | null;
  preset_notes?: string | null;
  is_pinned?: boolean;
}

export interface CanonCharacterSeedLock {
  name: string;
  seed: string;
  sref_code?: string;
  style_notes?: string;
}

export type CanonBountyStatus = 'open' | 'judging' | 'closed';

export interface CanonBounty {
  id: string;
  slug: string;
  host_creator_id: string;
  series_id: string | null;
  title: string;
  prompt_brief: string;
  world_rules_markdown: string;
  locked_character_seeds: CanonCharacterSeedLock[];
  required_aspect_ratio: SeriesAspectRatio;
  genre_tag: string;
  target_duration_seconds: number;
  xp_reward: number;
  grants_artisan_badge: boolean;
  status: CanonBountyStatus;
  deadline_at: string | null;
  created_at: string;
}

export interface CanonBountySeriesSummary {
  id: string;
  slug: string;
  title: string;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  cover_poster_url: string | null;
}

export interface CanonBountyWithHost extends CanonBounty {
  hostCreator: CreatorSummary;
  parentSeries: CanonBountySeriesSummary | null;
  submissionCount: number;
  acceptedCount: number;
  isFallbackShowcase?: boolean;
}

export type CanonBountySubmissionStatus =
  | 'submitted'
  | 'shortlisted'
  | 'accepted_canon'
  | 'archived';

export interface CanonBountySubmission {
  id: string;
  bounty_id: string;
  submitter_user_id: string;
  submitter_creator_id: string;
  title: string;
  director_notes: string;
  video_provider: VideoProvider;
  video_external_id: string;
  aspect_ratio: AspectRatio;
  duration_seconds: number;
  tools_used: string[];
  status: CanonBountySubmissionStatus;
  feedback_notes: string | null;
  promoted_episode_id: string | null;
  created_at: string;
  submitterCreator: CreatorSummary;
}

export interface CanonBountyDetailSnapshot {
  bounty: CanonBountyWithHost;
  submissions: CanonBountySubmission[];
  schema0004Applied: boolean;
  canJudge: boolean;
  viewerUserId: string | null;
  viewerSubmission: CanonBountySubmission | null;
}

export interface BountyCreatePayload {
  title: string;
  slug?: string;
  series_id?: string | null;
  prompt_brief: string;
  world_rules_markdown: string;
  locked_character_seeds: CanonCharacterSeedLock[];
  required_aspect_ratio: SeriesAspectRatio;
  genre_tag: string;
  target_duration_seconds: number;
  xp_reward?: number;
  grants_artisan_badge?: boolean;
  deadline_at?: string | null;
}

export interface BountySubmissionPayload {
  title: string;
  video_url: string;
  aspect_ratio: AspectRatio;
  duration_seconds?: number;
  tools_used: string[];
  director_notes?: string;
}

export interface BountyReviewPayload {
  submissionId: string;
  status: CanonBountySubmissionStatus;
  feedback_notes?: string | null;
  appendAsEpisode?: boolean;
}

export interface GuildXpBreakdown {
  episodeXp: number;
  showBibleXp: number;
  uscoXp: number;
  submissionXp: number;
  acceptedCanonXp: number;
  endorsementXp: number;
}

export interface GuildMilestoneItem {
  id: string;
  label: string;
  completed: boolean;
  xpValue: number;
  xpLabel?: string;
  isBonusXp?: boolean;
}

export interface GuildProgressionSnapshot {
  totalXp: number;
  breakdown: GuildXpBreakdown;
  currentLevel: MakerLevel;
  currentTitle: string;
  earnedLevelFromXp: MakerLevel;
  nextLevel: MakerLevel | null;
  nextLevelTitle: string | null;
  currentLevelMinXp: number;
  nextLevelMinXp: number | null;
  progressPercent: number;
  milestones: GuildMilestoneItem[];
  canHostCanonBounties: boolean;
  eligibleForAutoLevelUp: boolean;
  showBibleCount: number;
  uscoVerifiedCount: number;
  missingSecondaryGates: string[];
  isCuratorAppointedOnly: boolean;
}

export interface MakerHubVideoItem {
  id: string;
  title: string;
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  seasonNumber: number;
  episodeNumber: number;
  videoProvider: VideoProvider;
  videoExternalId: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  thumbnailUrl: string | null;
  createdAt: string;
}

export interface MakerHubSeriesItem {
  id: string;
  slug: string;
  title: string;
  logline: string;
  formatType: SeriesFormat;
  primaryAspectRatio: SeriesAspectRatio;
  genreTags: string[];
  coverPosterUrl: string | null;
  episodeCount: number;
  isPublished: boolean;
  uscoVerified: boolean;
  hasShowBible: boolean;
}

export interface MakerHubBountyEntryItem {
  submissionId: string;
  bountySlug: string;
  bountyTitle: string;
  title: string;
  status: CanonBountySubmissionStatus;
  videoProvider: VideoProvider;
  videoExternalId: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  createdAt: string;
}

export interface MakerHubSnapshot {
  isConfigured: boolean;
  isAuthenticated: boolean;
  isCurator: boolean;
  criteriaEnforced: boolean;
  schema0004Applied: boolean;
  userEmail: string | null;
  creatorId: string | null;
  creatorHandle: string | null;
  creatorDisplayName: string | null;
  creatorBio: string | null;
  avatarUrl: string | null;
  xHandle: string | null;
  youtubeChannelUrl: string | null;
  profileClass: ProfileClass;
  makerLevel: MakerLevel;
  makerBadgeActive: boolean;
  makerCriteriaExempt: boolean;
  studioBridgeEligible: boolean;
  creatorTier?: string | null;
  videos: MakerHubVideoItem[];
  seriesList: MakerHubSeriesItem[];
  bountySubmissions: MakerHubBountyEntryItem[];
  toolkitItems: MakerToolkitItem[];
  autoExtractedTools: MakerToolkitItem[];
  progression: GuildProgressionSnapshot;
}
