export type AspectRatio = '16:9' | '2.35:1' | '4:3' | '9:16' | '1:1';
export type SeriesAspectRatio = AspectRatio | 'mixed';
export type VideoProvider = 'youtube' | 'bunny_stream' | 'vimeo';
export type CreatorTier = 'free' | 'founding_15' | 'pro_auteur' | 'studio';
export type SeriesFormat = 'serialized' | 'anthology' | 'character_hub';
export type ProfileClass = 'collector' | 'patron' | 'maker';
export type MakerLevel = 1 | 2 | 3 | 4 | 5;

export interface GenerationStackItem {
  category: string;
  tool_slug: string;
  tool_name: string;
  notes?: string;
}

export interface CharacterSheetItem {
  name: string;
  seed: string;
  sref_code?: string;
  lora_url?: string;
  turnaround_img?: string;
}

export interface PromptLedgerItem {
  shot_timestamp: string;
  positive_prompt: string;
  negative_prompt?: string;
  sampler?: string;
  cfg?: number;
  episode_number?: number;
  shot_number?: number;
  start_seconds?: number;
  end_seconds?: number;
  tool_slug?: string;
  model_label?: string;
  shot_type?: string;
  camera_motion?: string;
  character_names?: string[];
  human_craft_note?: string;
  seed_lock?: string;
  scene_slugline?: string;
}

export interface EmbeddedCraftComparison {
  id: string;
  episode_number: number;
  shot_number: number | null;
  title: string;
  raw_gen_image_url: string;
  crafted_final_image_url: string;
  craft_categories: string[];
  human_delta_note: string;
  manual_minutes_logged: number;
  model_used: string;
}

export interface HumanAuthorshipLog {
  script_author?: string;
  manual_inpainting_hours?: number;
  nle_editor?: string;
  compositing_notes?: string;
  voice_provenance?: string;
  craft_comparisons?: EmbeddedCraftComparison[];
  finishing_look_summary?: string;
}

export interface Creator {
  id: string;
  auth_user_id: string | null;
  handle: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  x_handle: string | null;
  reddit_handle: string | null;
  youtube_channel_url: string | null;
  tier: CreatorTier;
  custom_domain: string | null;
  tip_jar_url: string | null;
  affiliate_overrides: Record<string, string>;
  is_claimed: boolean;
  created_at: string;
  updated_at?: string;
  profile_class?: ProfileClass;
  maker_level?: MakerLevel;
  maker_badge_active?: boolean;
  maker_criteria_exempt?: boolean;
  studio_bridge_eligible?: boolean;
  curator_notes?: string | null;
  last_maker_activity_at?: string | null;
  digest_opt_in?: boolean;
}

export interface CreatorSummary {
  id: string;
  handle: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  x_handle?: string | null;
  youtube_channel_url?: string | null;
  tier?: CreatorTier;
  is_claimed?: boolean;
  profile_class?: ProfileClass;
  maker_level?: MakerLevel;
  maker_badge_active?: boolean;
  studio_bridge_eligible?: boolean;
}

export interface Series {
  id: string;
  creator_id: string;
  slug: string;
  title: string;
  logline: string;
  synopsis: string | null;
  format_type: SeriesFormat;
  genre_tags: string[];
  primary_aspect_ratio: SeriesAspectRatio;
  cover_poster_url: string | null;
  hero_banner_url: string | null;
  usco_human_authorship_verified: boolean;
  total_views: number;
  endorsement_consistency: number;
  endorsement_lore: number;
  endorsement_sound: number;
  is_featured: boolean;
  is_published: boolean;
  created_at: string;
}

export interface Episode {
  id: string;
  series_id: string;
  episode_number: number;
  season_number: number;
  title: string;
  summary: string | null;
  video_provider: VideoProvider;
  video_external_id: string;
  aspect_ratio: AspectRatio;
  duration_seconds: number;
  thumbnail_url: string | null;
  ai_disclosure_label: boolean;
  views_count: number;
  created_at: string;
  is_storyboard_pilot?: boolean;
  storyboard_pilot_frames?: Array<{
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
  }>;
  pilot_room_tone?: string;
  pilot_greenlight_count?: number;
}

export interface RawShowBibleRow {
  id: string;
  series_id: string;
  episode_id: string | null;
  generation_stack: unknown;
  character_sheets: unknown;
  prompt_ledger: unknown;
  world_lore_markdown: string | null;
  timeline_rules_markdown: string | null;
  human_authorship_log: unknown;
  updated_at: string;
}

export interface ShowBible {
  id: string;
  series_id: string;
  episode_id: string | null;
  generation_stack: GenerationStackItem[];
  character_sheets: CharacterSheetItem[];
  prompt_ledger: PromptLedgerItem[];
  world_lore_markdown: string | null;
  timeline_rules_markdown: string | null;
  human_authorship_log: HumanAuthorshipLog;
  updated_at: string;
}

export interface WorkflowPack {
  id: string;
  series_id: string;
  creator_id: string;
  title: string;
  description: string;
  price_cents: number;
  lemon_squeezy_variant_id: string;
  lemon_squeezy_checkout_url: string;
  sales_count: number;
  is_active: boolean;
}

export interface UserLibraryItem {
  id: string;
  user_id: string;
  series_id: string | null;
  followed_creator_id: string | null;
  created_at: string;
}

export interface WatchProgress {
  user_id: string;
  series_id: string;
  episode_id: string;
  last_position_seconds: number;
  updated_at: string;
}

export interface SeriesRating {
  id: string;
  user_id: string;
  series_id: string;
  rating: number;
  created_at: string;
}

export interface SeriesRatingSummary {
  average: number | null;
  count: number;
  userRating: number | null;
}

export interface FeedSeriesItem {
  series: Series;
  creator: CreatorSummary;
  episodes: Episode[];
  leadEpisode: Episode | null;
  showBible: ShowBible | null;
  ratingSummary: SeriesRatingSummary;
  isBookmarked: boolean;
}

export interface LocalWatchProgressEntry {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  seriesPosterUrl: string | null;
  creatorHandle: string;
  episodeId: string;
  episodeNumber: number;
  seasonNumber: number;
  episodeTitle: string;
  videoProvider: VideoProvider;
  videoExternalId: string;
  aspectRatio: AspectRatio;
  thumbnailUrl: string | null;
  lastPositionSeconds: number;
  durationSeconds?: number;
  updatedAt: string;
}

export interface LibraryVaultData {
  continueWatching: LocalWatchProgressEntry[];
  savedSeries: Array<{
    series: Series;
    creator: CreatorSummary;
    episodesCount: number;
    leadEpisode: Episode | null;
    showBible: ShowBible | null;
    ratingSummary: SeriesRatingSummary;
    savedAt: string;
  }>;
  followedCreators: Array<{
    creator: CreatorSummary;
    seriesCount: number;
    followedAt: string;
  }>;
  ratedShows: Array<{
    series: Series;
    creator: CreatorSummary;
    episodesCount: number;
    leadEpisode: Episode | null;
    userRating: number;
    ratingSummary: SeriesRatingSummary;
    ratedAt: string;
  }>;
  migration0002Missing: boolean;
  error: string | null;
}

export interface CreatorChannelData {
  creator: Creator;
  bannerImageUrl: string | null;
  seriesList: Array<{
    series: Series;
    episodes: Episode[];
    ratingSummary: SeriesRatingSummary;
    showBible: ShowBible | null;
  }>;
  allEpisodes: Array<{
    episode: Episode;
    seriesSlug: string;
    seriesTitle: string;
    seriesRatingAverage: number | null;
  }>;
  blueprints: Array<{
    series: Series;
    showBible: ShowBible;
    leadEpisode: Episode | null;
  }>;
  aggregatedTools: Array<{
    tool_slug: string;
    tool_name: string;
    category: string;
    seriesSlug: string;
    seriesTitle: string;
  }>;
  uscoVerifiedCount: number;
  isFollowing: boolean;
  followerCount: number | null;
  migration0002Missing: boolean;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export function normalizeShowBible(row: RawShowBibleRow): ShowBible {
  const generation_stack: GenerationStackItem[] = Array.isArray(row.generation_stack)
    ? row.generation_stack.filter(isRecord).map((item) => ({
        category: String(item.category ?? 'Tool'),
        tool_slug: String(item.tool_slug ?? ''),
        tool_name: String(item.tool_name ?? 'Unknown Tool'),
        notes: typeof item.notes === 'string' ? item.notes : undefined,
      }))
    : [];

  const character_sheets: CharacterSheetItem[] = Array.isArray(row.character_sheets)
    ? row.character_sheets.filter(isRecord).map((item) => ({
        name: String(item.name ?? 'Unnamed Character'),
        seed: String(item.seed ?? ''),
        sref_code: typeof item.sref_code === 'string' ? item.sref_code : undefined,
        lora_url: typeof item.lora_url === 'string' ? item.lora_url : undefined,
        turnaround_img: typeof item.turnaround_img === 'string' ? item.turnaround_img : undefined,
      }))
    : [];

  const prompt_ledger: PromptLedgerItem[] = Array.isArray(row.prompt_ledger)
    ? row.prompt_ledger.filter(isRecord).map((item) => ({
        shot_timestamp: String(item.shot_timestamp ?? '00:00'),
        positive_prompt: String(item.positive_prompt ?? ''),
        negative_prompt: typeof item.negative_prompt === 'string' ? item.negative_prompt : undefined,
        sampler: typeof item.sampler === 'string' ? item.sampler : undefined,
        cfg: typeof item.cfg === 'number' ? item.cfg : undefined,
        episode_number:
          typeof item.episode_number === 'number' && Number.isFinite(item.episode_number)
            ? item.episode_number
            : undefined,
        shot_number:
          typeof item.shot_number === 'number' && Number.isFinite(item.shot_number)
            ? item.shot_number
            : undefined,
        start_seconds:
          typeof item.start_seconds === 'number' && Number.isFinite(item.start_seconds)
            ? item.start_seconds
            : undefined,
        end_seconds:
          typeof item.end_seconds === 'number' && Number.isFinite(item.end_seconds)
            ? item.end_seconds
            : undefined,
        tool_slug: typeof item.tool_slug === 'string' ? item.tool_slug : undefined,
        model_label: typeof item.model_label === 'string' ? item.model_label : undefined,
        shot_type: typeof item.shot_type === 'string' ? item.shot_type : undefined,
        camera_motion: typeof item.camera_motion === 'string' ? item.camera_motion : undefined,
        character_names: Array.isArray(item.character_names)
          ? item.character_names.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          : undefined,
        human_craft_note:
          typeof item.human_craft_note === 'string' ? item.human_craft_note : undefined,
        seed_lock: typeof item.seed_lock === 'string' ? item.seed_lock : undefined,
        scene_slugline: typeof item.scene_slugline === 'string' ? item.scene_slugline : undefined,
      }))
    : [];

  const logRaw = isRecord(row.human_authorship_log) ? row.human_authorship_log : {};
  const craft_comparisons: EmbeddedCraftComparison[] | undefined = Array.isArray(
    logRaw.craft_comparisons
  )
    ? logRaw.craft_comparisons.filter(isRecord).map((item, idx) => ({
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id
            : `embedded-craft-${idx + 1}`,
        episode_number:
          typeof item.episode_number === 'number' &&
          Number.isFinite(item.episode_number) &&
          item.episode_number > 0
            ? Math.round(item.episode_number)
            : 1,
        shot_number:
          typeof item.shot_number === 'number' &&
          Number.isFinite(item.shot_number) &&
          item.shot_number > 0
            ? Math.round(item.shot_number)
            : null,
        title: typeof item.title === 'string' ? item.title : 'Craft Comparison',
        raw_gen_image_url:
          typeof item.raw_gen_image_url === 'string' ? item.raw_gen_image_url : '',
        crafted_final_image_url:
          typeof item.crafted_final_image_url === 'string'
            ? item.crafted_final_image_url
            : '',
        craft_categories: Array.isArray(item.craft_categories)
          ? item.craft_categories.filter(
              (cat): cat is string => typeof cat === 'string' && cat.trim().length > 0
            )
          : [],
        human_delta_note:
          typeof item.human_delta_note === 'string' ? item.human_delta_note : '',
        manual_minutes_logged:
          typeof item.manual_minutes_logged === 'number' &&
          Number.isFinite(item.manual_minutes_logged) &&
          item.manual_minutes_logged >= 1
            ? Math.round(item.manual_minutes_logged)
            : 15,
        model_used:
          typeof item.model_used === 'string' && item.model_used.trim()
            ? item.model_used
            : 'Multi-Model Pipeline',
      }))
    : undefined;

  const human_authorship_log: HumanAuthorshipLog = {
    script_author: typeof logRaw.script_author === 'string' ? logRaw.script_author : undefined,
    manual_inpainting_hours:
      typeof logRaw.manual_inpainting_hours === 'number' ? logRaw.manual_inpainting_hours : undefined,
    nle_editor: typeof logRaw.nle_editor === 'string' ? logRaw.nle_editor : undefined,
    compositing_notes: typeof logRaw.compositing_notes === 'string' ? logRaw.compositing_notes : undefined,
    voice_provenance: typeof logRaw.voice_provenance === 'string' ? logRaw.voice_provenance : undefined,
    craft_comparisons:
      craft_comparisons && craft_comparisons.length > 0 ? craft_comparisons : undefined,
    finishing_look_summary:
      typeof logRaw.finishing_look_summary === 'string'
        ? logRaw.finishing_look_summary
        : undefined,
  };

  return {
    id: row.id,
    series_id: row.series_id,
    episode_id: row.episode_id,
    generation_stack,
    character_sheets,
    prompt_ledger,
    world_lore_markdown: row.world_lore_markdown,
    timeline_rules_markdown: row.timeline_rules_markdown,
    human_authorship_log,
    updated_at: row.updated_at,
  };
}

export interface StaffRoleAssignmentDbRow {
  id: string;
  user_id: string | null;
  email_normalized: string;
  role:
    | 'super_curator'
    | 'guild_curator'
    | 'althing_producer'
    | 'trust_moderator'
    | 'infra_finops'
    | 'support_agent';
  is_active: boolean;
  expires_at: string | null;
  note: string | null;
  granted_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffAuditLogDbRow {
  id: string;
  actor_user_id: string | null;
  actor_email: string;
  actor_roles: string[];
  capability_used: string;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

export interface SparkCreditWalletRow {
  user_id: string;
  available_credits: number;
  held_credits: number;
  lifetime_purchased_credits: number;
  lifetime_spent_credits: number;
  welcome_grant_claimed: boolean;
  welcome_claim_ip_subnet: string | null;
  updated_at: string;
}

export interface SparkCreditHoldRow {
  id: string;
  user_id: string;
  series_id: string | null;
  shot_card_id: string | null;
  shot_take_id: string | null;
  idempotency_key: string;
  engine_slug: string;
  model_variant: string;
  resolution: string;
  duration_seconds: number;
  credits_held: number;
  estimated_wholesale_usd: number;
  status: 'held' | 'settled' | 'released';
  release_reason: string | null;
  expires_at: string;
  created_at: string;
  resolved_at: string | null;
}

export interface SparkCreditLedgerRow {
  id: string;
  user_id: string;
  entry_type:
    | 'welcome_grant'
    | 'pack_purchase'
    | 'pack_refund'
    | 'render_hold'
    | 'render_settle'
    | 'render_release'
    | 'curator_grant';
  credits_delta: number;
  available_after: number;
  held_after: number;
  reference_id: string | null;
  note: string | null;
  created_at: string;
}

export interface PaymentWebhookEventRow {
  event_id: string;
  provider: string;
  event_name: string;
  user_id: string | null;
  pack_slug: string | null;
  credits_delta: number;
  amount_cents: number;
  is_test_mode: boolean;
  payload_sha256: string;
  processed_at: string;
}
