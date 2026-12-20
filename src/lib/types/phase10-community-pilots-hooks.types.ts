import type { MakerLevel, ProfileClass } from '@/lib/constants/classes';
import type {
  AspectRatio,
  SeriesAspectRatio,
  ShowBible,
} from '@/lib/types/database.types';
import type { PlayerSeekCommand } from '@/lib/types/phase7-comfy-xray.types';

export interface VaultShelfItem {
  id: string;
  shelf_id: string;
  user_id: string;
  series_id: string;
  episode_id: string | null;
  curator_note: string;
  sort_order: number;
  created_at: string;
  series_slug?: string;
  series_title?: string;
  series_logline?: string;
  series_poster_url?: string | null;
  series_aspect_ratio?: SeriesAspectRatio;
  series_genre_tags?: string[];
  creator_handle?: string;
  creator_display_name?: string;
}

export interface VaultShelf {
  id: string;
  user_id: string;
  owner_handle: string | null;
  owner_display_name: string;
  owner_class: ProfileClass;
  name: string;
  slug: string | null;
  tagline: string;
  is_public: boolean;
  clone_count: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  items: VaultShelfItem[];
}

export interface PublicTastemakerReelCard {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  ownerHandle: string | null;
  ownerDisplayName: string;
  ownerClass: ProfileClass;
  ownerMakerLevel?: MakerLevel;
  itemCount: number;
  cloneCount: number;
  posterUrls: string[];
  genreTags: string[];
  updatedAt: string;
  source: 'database_0010' | 'fallback';
}

export interface PublicTastemakerReelItem {
  seriesId: string;
  slug: string;
  title: string;
  logline: string;
  posterUrl: string | null;
  primaryAspectRatio: SeriesAspectRatio;
  genreTags: string[];
  creatorHandle: string;
  creatorDisplayName: string;
  curatorNote: string;
  episodeId: string | null;
}

export interface PublicTastemakerReelDetail {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  ownerHandle: string | null;
  ownerDisplayName: string;
  ownerClass: ProfileClass;
  ownerMakerLevel?: MakerLevel;
  cloneCount: number;
  updatedAt: string;
  items: PublicTastemakerReelItem[];
  source: 'database_0010' | 'fallback';
}

export interface SavedStackCloudItem {
  id: string;
  series_id: string;
  show_bible_id: string;
  series_slug: string;
  series_title: string;
  creator_handle: string;
  tool_names: string[];
  created_at: string;
}

export interface LocalVaultHydrationPayload {
  action: 'hydrate_local_vault';
  shelves: Array<{
    name: string;
    tagline?: string;
    items: Array<{
      seriesId: string;
      episodeId?: string | null;
      curatorNote?: string;
    }>;
  }>;
}

export type EndorsementCategory = 'consistency' | 'lore' | 'sound';

export interface SeriesEndorsementState {
  consistency: number;
  lore: number;
  sound: number;
  viewerEndorsedCategories: EndorsementCategory[];
}

export type LoreEntryKind = 'technical_qa' | 'lore_theory' | 'continuity_spot';

export interface SeriesLorePost {
  id: string;
  series_id: string;
  episode_number: number | null;
  author_user_id: string;
  author_display_name: string;
  author_handle: string | null;
  author_class: ProfileClass;
  author_maker_level?: number | null;
  entry_kind: LoreEntryKind;
  shot_timestamp_seconds: number | null;
  headline: string;
  body: string;
  director_reply: string | null;
  director_replied_at: string | null;
  is_canonized: boolean;
  helpful_count: number;
  created_at: string;
}

export interface PlotPollOption {
  id: string;
  label: string;
  description?: string;
}

export interface SeriesPlotPollWithTallies {
  id: string;
  series_id: string;
  episode_number: number;
  question: string;
  options: Array<PlotPollOption & { votes: number; percentage: number }>;
  totalVotes: number;
  viewerVoteOptionId: string | null;
  is_open: boolean;
  closes_at: string | null;
  created_at: string;
}

export interface StoryboardPilotFrame {
  shotNumber: number;
  durationSeconds: number;
  aspectRatio: AspectRatio;
  imageUrl: string | null;
  sceneSlugline: string;
  cameraMotion: string;
  speakerName: string;
  dialogueLine: string;
  sfxNote: string;
  toolSlug: string;
}

export interface PublishStoryboardPilotPayload {
  seriesId: string;
  episodePlanId: string;
  title?: string;
  roomTonePreset?: string;
  keepExistingVideo?: boolean;
}

export type CreatorAffiliateOverridesMap = Record<string, string>;

export interface CreatorWeeklyDigestSummary {
  creatorId: string;
  recipientUserId: string | null;
  recipientEmail: string | null;
  creatorHandle: string;
  creatorDisplayName: string;
  seriesTitle: string | null;
  seriesSlug: string | null;
  periodLabel: string;
  affiliateClicks7d: number;
  endorsements7d: number;
  newSubscribers7d: number;
  lorePosts7d: number;
  pilotGreenlights7d: number;
  unsubscribeToken: string;
}

export interface HookedDigestRunReport {
  ok: boolean;
  dryRun: boolean;
  resendConfigured: boolean;
  schema0010Applied: boolean;
  evaluatedCreators: number;
  queuedOrSentCount: number;
  skippedCount: number;
  previews: Array<{
    creatorHandle: string;
    creatorDisplayName: string;
    subject: string;
    deliveryMode: 'resend_live' | 'dry_run_logged';
    metrics: {
      affiliateClicks7d: number;
      endorsements7d: number;
      newSubscribers7d: number;
      lorePosts7d: number;
      pilotGreenlights7d: number;
    };
  }>;
}

export interface TastemakerReelsDirectoryProps {
  initialReels: PublicTastemakerReelCard[];
  schema0010Applied: boolean;
  isCurator?: boolean;
}

export interface TastemakerReelDetailViewProps {
  reel: PublicTastemakerReelDetail;
  isAuthenticated: boolean;
  schema0010Applied: boolean;
  isCurator?: boolean;
}

export interface StoryboardPilotStageProps {
  episodeId: string;
  seriesId: string;
  seriesSlug: string;
  episodeTitle: string;
  episodeNumber: number;
  frames: StoryboardPilotFrame[];
  roomTonePreset?: string;
  initialGreenlightCount: number;
  initialViewerGreenlit: boolean;
  isAuthenticated: boolean;
  seekCommand?: PlayerSeekCommand | null;
  onPlaybackTimeChange?: (seconds: number, isPlaying: boolean) => void;
  onCompleteEpisode?: () => void;
  onGreenlightChange?: (count: number, greenlit: boolean) => void;
  belowFrameSlot?: React.ReactNode;
}

export interface SeriesLoreCommunityPanelProps {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  activeEpisodeNumber: number;
  initialLorePosts: SeriesLorePost[];
  initialPolls: SeriesPlotPollWithTallies[];
  isAuthenticated: boolean;
  isSeriesOwnerOrCurator: boolean;
  isCurator?: boolean;
  schema0010Applied: boolean;
  onSeekToSeconds?: (seconds: number) => void;
}

export interface CraftEndorsementBarProps {
  seriesId: string;
  seriesSlug: string;
  nextEpisodeNumber: number;
  showBible: ShowBible | null;
  initialEndorsements: SeriesEndorsementState;
  initialStackSaved: boolean;
  initialSubscribed: boolean;
  isAuthenticated: boolean;
  isCurator?: boolean;
  schema0010Applied: boolean;
}

export interface MakerAffiliateOverridesCardProps {
  creatorHandle: string | null;
  canUseMonetization: boolean;
  makerLevel: number;
  isCurator: boolean;
  currentXp?: number;
  showBibleCount?: number;
  initialOverrides?: CreatorAffiliateOverridesMap;
  initialDigestOptIn?: boolean;
}
