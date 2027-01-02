/**
 * Pure isomorphic Phase 22 module:
 * Global Eye of Odin App Operations Registry, Route & Operational Knowledge Base,
 * Byte-Identical `MIGRATION_0020_SQL`, `<3ms` Role-Firewalled Deterministic
 * Wayfinder Retriever, Contextual Starter Prompts, and Platform KB Atlas Gate-1 Validator.
 * ZERO `node:*` or server-only imports.
 */
import { MAKER_LEVELS } from '@/lib/constants/classes';
import { GENRE_GROUPS, SELECTABLE_GENRES } from '@/lib/constants/genres';
import { BUILTIN_ARMORY_STYLE_GALLERY } from '@/lib/forge/armory-style-gallery';
import {
  BIFROST_ENGINE_CATALOG,
  BIFROST_PROVIDER_CATALOG,
} from '@/lib/forge/bifrost-engines';
import { FINISHING_LOOK_PRESETS } from '@/lib/forge/finishing-look-engine';
import {
  BUILTIN_ODIN_MOTION_RIGS,
  CODE_CANVAS_TEMPLATES,
  NIDAVELLIR_STUDIO_PASSES,
} from '@/lib/forge/nidavellir-contract';
import {
  ODIN_LYRIA_CLIP_SPARK_COST,
  ODIN_OST_PRESETS,
  ODIN_PREBUILT_VOICES,
  ODIN_TTS_SPARK_COST,
} from '@/lib/forge/odin-audio-studio';
import { quarantineAndSanitizeUntrustedText } from '@/lib/forge/odin-directory-guardrails';
import { BUILTIN_ODIN_MOTION_BLUEPRINTS } from '@/lib/forge/odin-motion-blueprints';
import {
  ODIN_COUNSEL_DEEP_SPARK_COST,
  ODIN_COUNSEL_FAST_SPARK_COST,
  ODIN_COUNSEL_FREE_DAILY_TURNS,
  WELCOME_SPARK_GRANT,
} from '@/lib/forge/spark-credit-pricing';
import {
  FIELD_GUIDE_DESTINATIONS,
  isValidGuideCueId,
  type GuideCueId,
} from '@/lib/guide/field-guide-schema';
import type {
  OdinAudienceScope,
  OdinLensMode,
  OdinPlatformKbAtlasPack,
  OdinPlatformKbChunkRecord,
  OdinUserSessionSummary,
  OdinWayfinderAction,
} from '@/lib/types/phase21-odin-counsel.types';

export {
  FORGE_ODIN_OPEN_EVENT,
  GLOBAL_ODIN_TOGGLE_EVENT,
} from '@/lib/odin/odin-events';
export const ODIN_PLATFORM_KB_SCHEMA_VERSION = 'odin.platform.kb.v1' as const;
export const ODIN_MAX_PLATFORM_KB_CHUNKS = 200;

export const MIGRATION_0020_SQL = `-- 0020_odin_global_kb_and_project_vaults.sql
-- Additive, idempotent migration for Phase 22:
--   Global Eye of Odin App Operations Knowledge Base (pgvector 768-dim hybrid),
--   Per-Project Isolated Knowledge Vault Docs, and Thread Scope Columns.
-- Safe & idempotent: preserves migrations 0001 through 0019 untouched.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.odin_platform_kb_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_slug TEXT NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  doc_title TEXT NOT NULL,
  section_title TEXT NOT NULL,
  audience_scope TEXT NOT NULL DEFAULT 'public' CHECK (
    audience_scope IN ('public', 'maker', 'staff_ops')
  ),
  route_patterns TEXT[] NOT NULL DEFAULT '{}',
  cue_anchors TEXT[] NOT NULL DEFAULT '{}',
  content_markdown TEXT NOT NULL,
  app_version_tag TEXT NOT NULL DEFAULT 'v22',
  sha256_hash TEXT NOT NULL,
  embedding vector(768),
  search_tsv tsvector GENERATED ALWAYS AS (
    to_tsvector(
      'english',
      coalesce(doc_title, '') || ' ' || coalesce(section_title, '') || ' ' || coalesce(content_markdown, '')
    )
  ) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (doc_slug, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_odin_platform_kb_scope_slug
  ON public.odin_platform_kb_chunks (audience_scope, doc_slug);

CREATE INDEX IF NOT EXISTS idx_odin_platform_kb_tsv
  ON public.odin_platform_kb_chunks
  USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_odin_platform_kb_embedding_hnsw
  ON public.odin_platform_kb_chunks
  USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_odin_platform_kb(
  query_embedding vector(768),
  query_text TEXT,
  allowed_scopes TEXT[],
  match_limit INT DEFAULT 5
)
RETURNS TABLE (
  id UUID,
  doc_slug TEXT,
  chunk_index INTEGER,
  doc_title TEXT,
  section_title TEXT,
  audience_scope TEXT,
  route_patterns TEXT[],
  cue_anchors TEXT[],
  content_markdown TEXT,
  app_version_tag TEXT,
  sha256_hash TEXT,
  updated_at TIMESTAMPTZ,
  score DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    c.id,
    c.doc_slug,
    c.chunk_index,
    c.doc_title,
    c.section_title,
    c.audience_scope,
    c.route_patterns,
    c.cue_anchors,
    c.content_markdown,
    c.app_version_tag,
    c.sha256_hash,
    c.updated_at,
    (
      CASE
        WHEN query_embedding IS NOT NULL AND c.embedding IS NOT NULL
          THEN (1.0 - (c.embedding <=> query_embedding)) * 0.70
        ELSE 0.0
      END
      + CASE
          WHEN length(btrim(coalesce(query_text, ''))) > 0
            THEN ts_rank_cd(c.search_tsv, websearch_to_tsquery('english', query_text)) * 0.30
          ELSE 0.0
        END
    ) AS score
  FROM public.odin_platform_kb_chunks AS c
  WHERE c.audience_scope = ANY(coalesce(allowed_scopes, ARRAY['public']::TEXT[]))
  ORDER BY score DESC, c.updated_at DESC
  LIMIT GREATEST(1, LEAST(coalesce(match_limit, 5), 16));
$$;

ALTER TABLE public.odin_platform_kb_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_platform_kb_public_maker_select" ON public.odin_platform_kb_chunks;
CREATE POLICY "odin_platform_kb_public_maker_select"
  ON public.odin_platform_kb_chunks
  FOR SELECT
  TO anon, authenticated
  USING (audience_scope IN ('public', 'maker'));

-- staff_ops chunks hidden from client keys; zero client INSERT/UPDATE/DELETE policies.

CREATE TABLE IF NOT EXISTS public.odin_project_knowledge_docs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  doc_kind TEXT NOT NULL DEFAULT 'lore_bible' CHECK (
    doc_kind IN ('lore_bible', 'style_mandate', 'episode_outline', 'client_oathring_rules', 'production_notes')
  ),
  title TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  is_pinned BOOLEAN NOT NULL DEFAULT TRUE,
  sha256_hash TEXT NOT NULL,
  embedding vector(768),
  search_tsv tsvector GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content_markdown, ''))
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (series_id, sha256_hash)
);

CREATE INDEX IF NOT EXISTS idx_odin_project_docs_user_series_pinned
  ON public.odin_project_knowledge_docs (user_id, series_id, is_pinned);

CREATE INDEX IF NOT EXISTS idx_odin_project_docs_tsv
  ON public.odin_project_knowledge_docs
  USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_odin_project_docs_embedding_hnsw
  ON public.odin_project_knowledge_docs
  USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_odin_project_knowledge(
  p_user_id UUID,
  p_series_id UUID,
  query_embedding vector(768),
  query_text TEXT,
  match_limit INT DEFAULT 4
)
RETURNS TABLE (
  id UUID,
  series_id UUID,
  user_id UUID,
  doc_kind TEXT,
  title TEXT,
  content_markdown TEXT,
  is_pinned BOOLEAN,
  sha256_hash TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  score DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    d.id,
    d.series_id,
    d.user_id,
    d.doc_kind,
    d.title,
    d.content_markdown,
    d.is_pinned,
    d.sha256_hash,
    d.created_at,
    d.updated_at,
    (
      CASE
        WHEN query_embedding IS NOT NULL AND d.embedding IS NOT NULL
          THEN (1.0 - (d.embedding <=> query_embedding)) * 0.68
        ELSE 0.0
      END
      + CASE
          WHEN length(btrim(coalesce(query_text, ''))) > 0
            THEN ts_rank_cd(d.search_tsv, websearch_to_tsquery('english', query_text)) * 0.24
          ELSE 0.0
        END
      + CASE WHEN d.is_pinned THEN 0.08 ELSE 0.0 END
    ) AS score
  FROM public.odin_project_knowledge_docs AS d
  WHERE d.user_id = p_user_id
    AND d.series_id = p_series_id
  ORDER BY score DESC, d.is_pinned DESC, d.updated_at DESC
  LIMIT GREATEST(1, LEAST(coalesce(match_limit, 4), 16));
$$;

ALTER TABLE public.odin_project_knowledge_docs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_project_docs_owner_select" ON public.odin_project_knowledge_docs;
CREATE POLICY "odin_project_docs_owner_select"
  ON public.odin_project_knowledge_docs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Zero client INSERT/UPDATE/DELETE policies; mutations run strictly via server service_role.

ALTER TABLE public.odin_chat_threads
  ADD COLUMN IF NOT EXISTS thread_scope TEXT NOT NULL DEFAULT 'project_focused' CHECK (
    thread_scope IN ('platform_global', 'project_focused')
  );

ALTER TABLE public.odin_chat_threads
  ADD COLUMN IF NOT EXISTS last_route_pathname TEXT;

UPDATE public.odin_chat_threads
SET thread_scope = 'platform_global'
WHERE series_id IS NULL
  AND thread_scope <> 'platform_global';

CREATE INDEX IF NOT EXISTS idx_odin_chat_threads_user_scope_series
  ON public.odin_chat_threads (user_id, thread_scope, series_id, last_message_at DESC);

DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  IF to_regclass('public.forge_shot_cards') IS NOT NULL THEN
    FOR v_constraint IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.forge_shot_cards'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%shot_type%'
    LOOP
      EXECUTE format('ALTER TABLE public.forge_shot_cards DROP CONSTRAINT IF EXISTS %I', v_constraint.conname);
    END LOOP;

    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_shot_type_check
      CHECK (
        shot_type IN (
          'establishing',
          'wide',
          'medium',
          'two_shot',
          'medium_close_up',
          'close_up',
          'extreme_close_up',
          'insert',
          'over_shoulder',
          'pov'
        )
      );
  END IF;
END $$;
`;

export const ODIN_ROUTE_REDIRECT_ALIASES: Readonly<Record<string, string>> = {
  '/vault': '/library',
  '/studio': '/forge',
  '/admin': '/curator',
  '/admin/concierge': '/curator/concierge',
};

export interface OdinRouteOperationDoc {
  routePattern: string;
  title: string;
  audienceScope: OdinAudienceScope;
  summary: string;
  requiresAuth: boolean;
  minMakerLevel?: number;
  mobileSteps: string[];
  desktopSteps: string[];
  troubleshootingTips: string[];
  keywords: string[];
  wayfinderActions: OdinWayfinderAction[];
}

export interface OdinOperationalTopicDoc {
  topicId: string;
  title: string;
  audienceScope: OdinAudienceScope;
  summary: string;
  routePatterns: string[];
  cueAnchors: GuideCueId[];
  mobileSteps: string[];
  desktopSteps: string[];
  troubleshootingTips: string[];
  keywords: string[];
  wayfinderActions: OdinWayfinderAction[];
  requiresAuth?: boolean;
  minMakerLevel?: number;
}

const LIVE_COUNTS = {
  genres: SELECTABLE_GENRES.length,
  genreGroups: GENRE_GROUPS.length,
  armoryStyles: BUILTIN_ARMORY_STYLE_GALLERY.length,
  finishingLuts: FINISHING_LOOK_PRESETS.length,
  ttsVoices: ODIN_PREBUILT_VOICES.length,
  lyriaPresets: ODIN_OST_PRESETS.length,
  bifrostEngines: BIFROST_ENGINE_CATALOG.length,
  bifrostProviders: BIFROST_PROVIDER_CATALOG.length,
  motionBlueprints: BUILTIN_ODIN_MOTION_BLUEPRINTS.length,
  nidavellirPasses: NIDAVELLIR_STUDIO_PASSES.length,
  codeCanvasTemplates: CODE_CANVAS_TEMPLATES.length,
  motionRigs: BUILTIN_ODIN_MOTION_RIGS.length,
} as const;

export const ODIN_APP_ROUTE_OPERATIONS: Readonly<Record<string, OdinRouteOperationDoc>> = {
  '/': {
    routePattern: '/',
    title: 'Showcase Home & Screening Feed',
    audienceScope: 'public',
    summary:
      'Gallery-grade front page spotlighting flagship serialized AI cinema, curated genre rows, and instant launch into the Live X-Ray Theater.',
    requiresAuth: false,
    mobileSteps: [
      'Scroll horizontally across showcase shelves and tap any poster to enter the Screening Theater.',
      'Use the bottom navigation bar to jump between Showcase, Explore, Vault, and Forge.',
    ],
    desktopSteps: [
      'Use the top navigation bar to switch between Showcase, Explore, Bounties, Althing, and Maker Hub.',
      'Open any flagship card to inspect episodes, Live Shot X-Ray, and the compiled Show Bible.',
    ],
    troubleshootingTips: [
      'External YouTube/Vimeo embeds load directly at $0 storage — click play inside the theater frame if autoplay is muted.',
    ],
    keywords: ['home', 'showcase', 'front page', 'flagship', 'feed', 'watch', 'start'],
    wayfinderActions: [
      { actionId: 'wf-home-theater', label: 'Watch Theater ↗', targetHref: '/series/chronicles-of-synthetica?cue=theater', cueAnchor: 'theater', badge: 'X-Ray' },
      { actionId: 'wf-home-guide', label: 'Quick Field Guide', targetHref: '/?guide=1', openFieldGuide: true, badge: '4 Cards' },
    ],
  },
  '/explore': {
    routePattern: '/explore',
    title: 'Explore Catalog & 22-Genre Archive',
    audienceScope: 'public',
    summary: `Filter published AI cinema series across ${LIVE_COUNTS.genres} genres in ${LIVE_COUNTS.genreGroups} curated groups (Fiction & Cinema and Non-Fiction & Craft), aspect ratios, and provenance verification.`,
    requiresAuth: false,
    mobileSteps: [
      'Tap genre filter pills horizontally and scroll results with 44px touch-friendly cards.',
      'Tap any anthology pill to jump straight to that theme wall.',
    ],
    desktopSteps: [
      'Combine genre group filters, search keywords, and aspect ratios in the top filter ribbon.',
      'Middle-click or open anthology links to compare series tone and tool stacks side by side.',
    ],
    troubleshootingTips: [
      'If results look empty, reset the genre pill to All to clear narrow stacked filters.',
    ],
    keywords: ['explore', 'browse', 'search', 'genres', 'filter', 'catalog', 'discover', 'non-fiction', 'anime'],
    wayfinderActions: [
      { actionId: 'wf-explore-open', label: 'Open Explore ↗', targetHref: '/explore', badge: `${LIVE_COUNTS.genres} Genres` },
      { actionId: 'wf-explore-reels', label: 'Tastemaker Reels ↗', targetHref: '/reels', badge: 'Curated' },
    ],
  },
  '/anthology/[theme]': {
    routePattern: '/anthology/[theme]',
    title: 'Themed Anthology Collection',
    audienceScope: 'public',
    summary:
      'Dedicated gallery wall collecting serialized shows and pilots sharing a single genre or non-fiction craft discipline (such as Cyberpunk, Anime & 2D Animation, or Documentary).',
    requiresAuth: false,
    mobileSteps: [
      'Swipe through anthology cards and tap Back to Explore to switch genres.',
    ],
    desktopSteps: [
      'Bookmark the anthology URL to share a focused genre showcase with collaborators or clients.',
    ],
    troubleshootingTips: [
      'Theme slugs use lowercase hyphenated names (e.g., /anthology/anime-2d-animation or /anthology/sci-fi).',
    ],
    keywords: ['anthology', 'theme', 'collection', 'genre wall', 'sci-fi', 'cyberpunk', 'horror'],
    wayfinderActions: [
      { actionId: 'wf-anth-explore', label: 'All Genres ↗', targetHref: '/explore', badge: `${LIVE_COUNTS.genres}` },
    ],
  },
  '/bounties': {
    routePattern: '/bounties',
    title: 'Open-Canon Bounties',
    audienceScope: 'public',
    summary:
      'Open world-kit challenges where Lv. 1 Apprentices direct short vignettes using locked character seeds to earn Guild XP, canon credit, and unlock Lv. 2 Artisan tools.',
    requiresAuth: false,
    mobileSteps: [
      'Tap the filter pills to browse Open briefs, then open a card to copy locked character seeds.',
      'Submit your finished external YouTube/Vimeo link directly from the brief detail page.',
    ],
    desktopSteps: [
      'Filter Open-Canon briefs by status, genre, and aspect ratio to pick a world kit matching your engine stack.',
      'Review locked prompts and canon rules before shooting in Forge Room 3.',
    ],
    troubleshootingTips: [
      'You can browse briefs logged out, but submitting a vignette requires signing in and hosting video on YouTube or Vimeo.',
    ],
    keywords: ['bounties', 'open-canon', 'challenge', 'xp', 'unlock', 'artisan', 'lv 2', 'seeds', 'vignette'],
    wayfinderActions: [
      { actionId: 'wf-bounties-open', label: 'Open Bounties ↗', targetHref: '/bounties?cue=bounties', cueAnchor: 'bounties', badge: 'Guild XP' },
      { actionId: 'wf-bounties-guild', label: 'Guild Ranks ↗', targetHref: '/maker?tab=guild&cue=guild', cueAnchor: 'guild', badge: 'Lv. 1–5' },
    ],
  },
  '/bounties/[slug]': {
    routePattern: '/bounties/[slug]',
    title: 'Bounty Brief & Seed Submission',
    audienceScope: 'public',
    summary:
      'Single Open-Canon brief showing locked character/location seeds, aspect ratio rules, deadline window, accepted submissions, and the external link submission form.',
    requiresAuth: false,
    mobileSteps: [
      'Copy seed snippets with one tap, paste your external YouTube/Vimeo URL into the submission form, and verify aspect ratio.',
    ],
    desktopSteps: [
      'Keep the locked seed panel open beside Forge or your external studio app to maintain strict canon continuity.',
    ],
    troubleshootingTips: [
      'Do not attempt to upload raw .mp4 files — FableForge uses $0 external embeds (YouTube, Vimeo, Bunny Stream).',
    ],
    keywords: ['bounty detail', 'submit bounty', 'canon kit', 'locked seeds', 'deadline'],
    wayfinderActions: [
      { actionId: 'wf-bounty-list', label: 'All Bounties ↗', targetHref: '/bounties?cue=bounties', cueAnchor: 'bounties' },
    ],
  },
  '/roster': {
    routePattern: '/roster',
    title: 'Althing · Verified Director Hiring Roster',
    audienceScope: 'public',
    summary:
      'Commercial studio bridge connecting brands, agencies, and patrons with vetted Lv. 4–5 Auteur & Master directors for commissioned AI cinema and Oathring briefs.',
    requiresAuth: false,
    mobileSteps: [
      'Filter directors by turnaround, budget range, and verified pipeline, then tap a card to view their Pitch Sheet.',
    ],
    desktopSteps: [
      'Compare verified directors side by side, inspect provenance dossiers, and dispatch an Oathring commercial brief.',
    ],
    troubleshootingTips: [
      'Althing eligibility opens at Lv. 4 Auteur (or Curator approval) with published work and verified provenance.',
    ],
    keywords: ['althing', 'roster', 'hire', 'director', 'commercial', 'agency', 'oathring', 'brief', 'patron'],
    wayfinderActions: [
      { actionId: 'wf-roster-open', label: 'Open Althing ↗', targetHref: '/roster?cue=althing', cueAnchor: 'althing', badge: 'Hiring' },
      { actionId: 'wf-roster-guild', label: 'Lv. 4 Requirement ↗', targetHref: '/maker?tab=guild&cue=guild', cueAnchor: 'guild', badge: 'Auteur' },
    ],
  },
  '/creator/[handle]': {
    routePattern: '/creator/[handle]',
    title: 'Creator Passport & Filmography',
    audienceScope: 'public',
    summary:
      'Public maker profile displaying class tier (Collector, Patron, or Maker Lv. 1–5), verified authorship badge, published series, Tastemaker Reels, and link to their 1-page Pitch Sheet.',
    requiresAuth: false,
    mobileSteps: [
      'Tap series thumbnails to enter the Theater or open the Pitch Sheet link for commercial specs.',
    ],
    desktopSteps: [
      'Review a maker’s full tool stack, Show Bible count, and Oathring availability from one passport view.',
    ],
    troubleshootingTips: [
      'Unclaimed concierge creator handles can be claimed via their unique /claim/[token] invite link.',
    ],
    keywords: ['creator', 'profile', 'handle', 'passport', 'maker badge', 'filmography', 'bio'],
    wayfinderActions: [
      { actionId: 'wf-creator-roster', label: 'Althing Roster ↗', targetHref: '/roster?cue=althing', cueAnchor: 'althing' },
    ],
  },
  '/creator/[handle]/pitch': {
    routePattern: '/creator/[handle]/pitch',
    title: '1-Page Director Pitch Sheet',
    audienceScope: 'public',
    summary:
      'Print-ready commercial one-pager highlighting a director’s verified AI pipeline, turnaround windows, starting budget, flagship stills, and Oathring brief trigger.',
    requiresAuth: false,
    mobileSteps: [
      'Scroll the condensed spec sheet and tap Send Brief or Share Link.',
    ],
    desktopSteps: [
      'Use browser Print / Save PDF to attach the clean warm-gallery one-pager directly to agency decks.',
    ],
    troubleshootingTips: [
      'Only eligible creators surface active commercial inquiry actions; others stay view-only.',
    ],
    keywords: ['pitch', 'pitch sheet', 'one-pager', 'pdf', 'deck', 'rate card', 'hire'],
    wayfinderActions: [
      { actionId: 'wf-pitch-roster', label: 'Althing Roster ↗', targetHref: '/roster?cue=althing', cueAnchor: 'althing' },
    ],
  },
  '/series/[slug]': {
    routePattern: '/series/[slug]',
    title: 'Screening Theater, Live X-Ray & Show Bible',
    audienceScope: 'public',
    summary:
      'Primary screening room combining external zero-storage playback, Live Shot X-Ray metadata bar, episode strip, Community Lore, and the 5-module Behind the Shot Show Bible.',
    requiresAuth: false,
    mobileSteps: [
      'Tap the screening stage to play, then swipe the X-Ray bar and Show Bible tabs directly below.',
      'Tap Save to Vault to bookmark the series to your personal shelves.',
    ],
    desktopSteps: [
      'Toggle Live Shot X-Ray beneath the stage frame to track shots, cast locks, and tool stacks synced to playback.',
      'Scroll down to inspect character seeds, raw-vs-crafted authorship sliders, and the provenance certificate link.',
    ],
    troubleshootingTips: [
      'If an embed appears blank, verify ad/tracker blockers allow YouTube/Vimeo/Bunny iframes.',
    ],
    keywords: ['series', 'theater', 'watch', 'x-ray', 'xray', 'show bible', 'episode', 'player', 'lore'],
    wayfinderActions: [
      { actionId: 'wf-series-theater', label: 'Live X-Ray Guide ↗', targetHref: '/series/chronicles-of-synthetica?cue=theater', cueAnchor: 'theater', badge: 'Stage' },
      { actionId: 'wf-series-bible', label: 'Show Bible Cue ↗', targetHref: '/series/chronicles-of-synthetica?cue=bible', cueAnchor: 'bible', badge: 'SHA-256' },
    ],
  },
  '/series/[slug]/certificate': {
    routePattern: '/series/[slug]/certificate',
    title: 'USCO & EU AI Act Art. 50 Provenance Certificate',
    audienceScope: 'public',
    summary:
      'Immutable SHA-256 authorship dossier and printable provenance certificate summarizing human craft steps, model disclosures, and EU AI Act Art. 50 transparency metadata.',
    requiresAuth: false,
    mobileSteps: [
      'Review the SHA-256 digest and craft delta summary, then use Share or Save PDF from your mobile menu.',
    ],
    desktopSteps: [
      'Print to PDF for festival submissions, rights clearance, or client Oathring deliverables.',
    ],
    troubleshootingTips: [
      'Update human craft proof sliders in Forge Room 5 (Publish) before printing your final certificate.',
    ],
    keywords: ['certificate', 'usco', 'eu ai act', 'art 50', 'sha-256', 'provenance', 'copyright', 'clearance'],
    wayfinderActions: [
      { actionId: 'wf-cert-bible', label: 'Show Bible Cue ↗', targetHref: '/series/chronicles-of-synthetica?cue=bible', cueAnchor: 'bible', badge: 'Proof' },
    ],
  },
  '/reels': {
    routePattern: '/reels',
    title: 'Community Tastemaker Reels',
    audienceScope: 'public',
    summary:
      'Public curated playlists built by Collectors, Patrons, and Makers from their Vault shelves to showcase themes, craft benchmarks, or genre moods.',
    requiresAuth: false,
    mobileSteps: [
      'Browse reel cards and tap any reel to open its ordered screening lineup.',
    ],
    desktopSteps: [
      'Open /library to flip any personal Vault shelf public and publish your own Tastemaker Reel.',
    ],
    troubleshootingTips: [
      'Private Vault shelves stay hidden until you explicitly toggle them public inside /library.',
    ],
    keywords: ['reels', 'playlists', 'tastemaker', 'curated', 'shelves', 'lists'],
    wayfinderActions: [
      { actionId: 'wf-reels-open', label: 'Browse Reels ↗', targetHref: '/reels', badge: 'Public' },
      { actionId: 'wf-reels-vault', label: 'My Vault ↗', targetHref: '/library?cue=vault', cueAnchor: 'vault', badge: 'Shelves' },
    ],
  },
  '/reels/[slug]': {
    routePattern: '/reels/[slug]',
    title: 'Curated Reel Screening List',
    audienceScope: 'public',
    summary:
      'Public permalink view for a single Tastemaker Reel displaying curator notes and its ordered list of serialized shows.',
    requiresAuth: false,
    mobileSteps: [
      'Tap any listed show to jump straight into its Screening Theater.',
    ],
    desktopSteps: [
      'Copy the URL to share themed screening programs with teams or film clubs.',
    ],
    troubleshootingTips: [
      'If a reel returns 404, the owner may have toggled that shelf back to private.',
    ],
    keywords: ['reel detail', 'playlist link', 'shared shelf'],
    wayfinderActions: [
      { actionId: 'wf-reel-all', label: 'All Reels ↗', targetHref: '/reels' },
    ],
  },
  '/library': {
    routePattern: '/library',
    title: 'Personal Viewing Vault & Shelves',
    audienceScope: 'maker',
    summary:
      'Personal viewing library storing saved series, continue-watching markers, and custom shelves (which can toggle public as Tastemaker Reels). Distinct from Forge Room 2 World Vault.',
    requiresAuth: true,
    mobileSteps: [
      'Tap Vault in the bottom bar to inspect saved shows and create or reorder custom shelves.',
    ],
    desktopSteps: [
      'Search bookmarks, manage public Tastemaker Reel toggles, and jump back into unfinished episodes.',
    ],
    troubleshootingTips: [
      'Looking for character seeds and location locks? Those live inside Forge Room 2 (World Vault), not /library.',
      'Old /vault links redirect automatically to /library.',
    ],
    keywords: ['library', 'vault', 'bookmarks', 'saved', 'shelves', 'continue watching', 'watch later'],
    wayfinderActions: [
      { actionId: 'wf-lib-vault', label: 'Open Vault ↗', targetHref: '/library?cue=vault', cueAnchor: 'vault', badge: 'Personal' },
      { actionId: 'wf-lib-world', label: 'World Vault (Forge) ↗', targetHref: '/forge?mode=desk&room=world&cue=forge', cueAnchor: 'forge', badge: 'Cast Locks' },
    ],
  },
  '/forge': {
    routePattern: '/forge',
    title: 'Studio Forge (5-Room Desk, Armory & Bifrost)',
    audienceScope: 'maker',
    summary: `End-to-end production workspace uniting the 5-Room Desk (Arc, World with 10 ⚡ 3-panel 2D @Element Stylizer, Shots with 5-mode Sequence Topology Compiler incl. magi2_omni_edl, 5-Tier Economy Waterfall, ${LIVE_COUNTS.codeCanvasTemplates} $0 Code-Canvas templates, Keyframe Vector & RGBA Mask Canvas, webcam/stunt acting drives & ${LIVE_COUNTS.motionRigs} motion rigs, ${LIVE_COUNTS.nidavellirPasses} Modal Nidavellir Studio Passes, Finish with Sequence Master Spine & Graphic Soundstage, Publish with USCO proof), Armory (${LIVE_COUNTS.armoryStyles} styles), ${LIVE_COUNTS.finishingLuts} optical LUT grades, ${LIVE_COUNTS.ttsVoices} TTS voices, ${LIVE_COUNTS.lyriaPresets} Lyria OST presets, ${LIVE_COUNTS.motionBlueprints} Motion Blueprints, and The Bifrost (${LIVE_COUNTS.bifrostEngines} engines, Runware Wholesale, Vertex Veo 3.1 Lite silent HD, and free Groq/OpenRouter text failover).`,
    requiresAuth: true,
    mobileSteps: [
      'Use the top Forge switcher to toggle Desk, Armory, and Bifrost; scroll the 5 room pills horizontally.',
      'Tap the floating Odin medallion for Project-Focused Counsel, shot audits, Economy Waterfall routing, and 1-tap staged edits.',
    ],
    desktopSteps: [
      'Work left to right across Arc -> World -> Shots -> Finish -> Publish for unbroken continuity.',
      'Use the Economy Waterfall badge in Room 3 to cut episode render costs, then run Code-Canvas plates, Vector/Mask Canvas, acting drives, or Nidavellir passes directly.',
    ],
    troubleshootingTips: [
      'Draft timing in browser Animatic at 360p and <= 8s dual-frame first before spending Spark or BYOK credits.',
      'Old /studio links redirect automatically to /forge.',
    ],
    keywords: ['forge', 'studio', 'desk', 'arc', 'world', 'shots', 'finish', 'publish', 'armory', 'bifrost', 'animatic', 'lut', 'tts', 'lyria', 'ost', 'stylizer', 'sequence topology', 'magi2_omni_edl', 'master spine', 'silence drop', 'impact flash', 'spot foley', 'paper texture', 'r2 vault', 'sync takes to r2', 'replace video', 'pin take', 'auto-prune', 'economy waterfall', 'code canvas', 'vector canvas', 'mask repair', 'acting drive', 'webcam', 'nidavellir', 'runware', 'vertex veo'],
    wayfinderActions: [
      { actionId: 'wf-forge-desk', label: 'Open Forge Desk ↗', targetHref: '/forge?mode=desk&cue=forge', cueAnchor: 'forge', badge: '5 Rooms' },
      { actionId: 'wf-forge-armory', label: 'Armory ↗', targetHref: '/forge?mode=armory&cue=armory', cueAnchor: 'armory', badge: `${LIVE_COUNTS.armoryStyles} Styles` },
      { actionId: 'wf-forge-bifrost', label: 'The Bifrost ↗', targetHref: '/forge?mode=bifrost&cue=bifrost', cueAnchor: 'bifrost', badge: `${LIVE_COUNTS.bifrostEngines} Engines` },
    ],
  },
  '/maker': {
    routePattern: '/maker',
    title: 'Maker Hub · Shows, Guild Ladder & Althing',
    audienceScope: 'maker',
    summary:
      'Creator command center tracking published series, Guild XP milestones from Lv. 1 Apprentice to Lv. 5 Master, Open-Canon Bounty submissions, and Althing hiring readiness.',
    requiresAuth: true,
    mobileSteps: [
      'Switch tabs between Shows, Guild, Bounties, and Althing using the scrollable tab strip.',
    ],
    desktopSteps: [
      'Inspect exact XP/criteria gates for Lv. 2 Show Bible & .otio export, Lv. 3 monetization, Lv. 4 Local GPU & Althing, and Lv. 5 Canon hosting.',
    ],
    troubleshootingTips: [
      'If a Lv. 2 feature is locked, open the Guild tab to check missing criteria or complete an Open-Canon Bounty.',
    ],
    keywords: ['maker', 'maker hub', 'guild', 'xp', 'level', 'rank', 'apprentice', 'artisan', 'director', 'auteur', 'master', 'dashboard'],
    wayfinderActions: [
      { actionId: 'wf-maker-guild', label: 'Open Guild Tab ↗', targetHref: '/maker?tab=guild&cue=guild', cueAnchor: 'guild', badge: 'Lv. 1–5' },
      { actionId: 'wf-maker-bounties', label: 'Earn XP via Bounties ↗', targetHref: '/bounties?cue=bounties', cueAnchor: 'bounties' },
    ],
  },
  '/claim/[token]': {
    routePattern: '/claim/[token]',
    title: 'Claim Concierge Creator Profile',
    audienceScope: 'public',
    summary:
      'One-time tokenized handoff page letting an invited filmmaker claim a pre-staged creator passport and published series created via Curator Concierge.',
    requiresAuth: false,
    mobileSteps: [
      'Open your private invite link, verify your creator handle preview, and sign in to finish ownership claim.',
    ],
    desktopSteps: [
      'Confirm the staged series metadata matches your work before completing the authenticated claim button.',
    ],
    troubleshootingTips: [
      'If a token reports expired or already claimed, request a fresh invite token from your Curator contact.',
    ],
    keywords: ['claim', 'invite', 'token', 'concierge', 'handoff', 'ownership'],
    wayfinderActions: [
      { actionId: 'wf-claim-login', label: 'Sign In ↗', targetHref: '/login', badge: 'Auth' },
    ],
  },
  '/login': {
    routePattern: '/login',
    title: 'Sign In & Account Onboarding',
    audienceScope: 'public',
    summary:
      'Email magic-link and OAuth sign-in gateway unlocking Forge workspaces, Spark starter credits, Personal Vault shelves, Guild progress, and synced Odin Counsel memory.',
    requiresAuth: false,
    mobileSteps: [
      'Enter your email for a magic link or tap Google Sign-In; return links restore your previous route automatically.',
    ],
    desktopSteps: [
      'Sign in once to unlock persistent threads, encrypted cloud BYOK storage, and Muninn cross-device preferences.',
    ],
    troubleshootingTips: [
      'Check spam/promotions if a magic link takes more than 30 seconds, and verify cookies are enabled.',
    ],
    keywords: ['login', 'sign in', 'auth', 'account', 'magic link', 'google', 'password', 'register', 'signup'],
    wayfinderActions: [
      { actionId: 'wf-login-open', label: 'Go to Sign In ↗', targetHref: '/login', badge: 'Auth' },
    ],
  },
  '/privacy': {
    routePattern: '/privacy',
    title: 'Privacy Policy & Data Controls',
    audienceScope: 'public',
    summary:
      'Plain-language disclosures covering encrypted BYOK storage, consent-gated Muninn memory, zero video file hosting, and deletion controls.',
    requiresAuth: false,
    mobileSteps: ['Scroll headings for BYOK encryption, analytics, and data deletion instructions.'],
    desktopSteps: ['Review data retention and Muninn memory isolation commitments before connecting keys.'],
    troubleshootingTips: ['You can set Odin Muninn memory to Off or Ask First at any time.'],
    keywords: ['privacy', 'policy', 'gdpr', 'data', 'encryption', 'security', 'delete account'],
    wayfinderActions: [
      { actionId: 'wf-privacy-open', label: 'Privacy Policy ↗', targetHref: '/privacy' },
    ],
  },
  '/terms': {
    routePattern: '/terms',
    title: 'Terms of Service & Provenance Standards',
    audienceScope: 'public',
    summary:
      'Platform terms covering external video embed rules, authorship attestation, Open-Canon bounty licensing, and Spark Credit refund terms.',
    requiresAuth: false,
    mobileSteps: ['Scroll key sections for Spark Credits, embeds, and Open-Canon licensing.'],
    desktopSteps: ['Review EU AI Act Art. 50 disclosure expectations before publishing commercial reels.'],
    troubleshootingTips: ['Failed Spark renders auto-refund to your balance; contact Curators for billing disputes.'],
    keywords: ['terms', 'tos', 'legal', 'refunds', 'licensing', 'rules'],
    wayfinderActions: [
      { actionId: 'wf-terms-open', label: 'Terms of Service ↗', targetHref: '/terms' },
    ],
  },
  '/launch': {
    routePattern: '/launch',
    title: 'PWA Launch Splash Route',
    audienceScope: 'public',
    summary:
      'Lightweight static launch entry point used when installing and opening FableForge as a Progressive Web App on mobile or desktop.',
    requiresAuth: false,
    mobileSteps: ['Add FableForge to your home screen from Safari/Chrome share menu for full-screen launch.'],
    desktopSteps: ['Install via your browser address bar icon to launch FableForge in a standalone window.'],
    troubleshootingTips: ['Use / or /explore for regular web browsing; /launch routes straight into the app splash.'],
    keywords: ['launch', 'pwa', 'install', 'app', 'home screen', 'splash'],
    wayfinderActions: [
      { actionId: 'wf-launch-home', label: 'Go to Showcase ↗', targetHref: '/' },
    ],
  },
  '/curator': {
    routePattern: '/curator',
    title: 'Curator Ops Command Hub',
    audienceScope: 'staff_ops',
    summary:
      'Role-gated staff operations triage hub summarizing Guild queues, Althing briefs, Safety moderation, System FinOps, Team RBAC, Concierge, and Odin Foundry.',
    requiresAuth: true,
    mobileSteps: ['Use the Ops desk cards to jump directly to Guild, Althing, Safety, System, Team, or Odin Foundry.'],
    desktopSteps: ['Review live triage counts and navigate desks authorized for your StaffRole capabilities.'],
    troubleshootingTips: ['Legacy /admin routes redirect to /curator.'],
    keywords: ['curator', 'ops', 'staff', 'admin', 'triage', 'moderation', 'command'],
    wayfinderActions: [
      { actionId: 'wf-curator-open', label: 'Curator Hub ↗', targetHref: '/curator', badge: 'Staff' },
    ],
  },
  '/curator/guild': {
    routePattern: '/curator/guild',
    title: 'Curator Guild Desk',
    audienceScope: 'staff_ops',
    summary:
      'Staff desk for featuring series, verifying USCO human authorship badges, promoting Maker Lv. 1–5 tiers, and managing Open-Canon Bounties.',
    requiresAuth: true,
    mobileSteps: ['Filter creators or series rows and apply promotions with audit logging.'],
    desktopSteps: ['Verify dossiers, grant Maker exemptions, and monitor unclaimed concierge profiles.'],
    troubleshootingTips: ['Requires guild:* RBAC capabilities; every mutation appends to staff_audit_logs.'],
    keywords: ['curator guild', 'promote maker', 'verify usco', 'feature series', 'manage bounties'],
    wayfinderActions: [
      { actionId: 'wf-cguild-open', label: 'Guild Desk ↗', targetHref: '/curator/guild', badge: 'Staff' },
    ],
  },
  '/curator/althing': {
    routePattern: '/curator/althing',
    title: 'Curator Althing Desk',
    audienceScope: 'staff_ops',
    summary:
      'Staff desk for triaging incoming Oathring commercial briefs, toggling director Althing eligibility, and coordinating studio placements.',
    requiresAuth: true,
    mobileSteps: ['Inspect pending briefs and toggle director eligibility rows directly.'],
    desktopSteps: ['Match studio briefs with Lv. 4–5 vetted directors and verify migration 0009 status.'],
    troubleshootingTips: ['Requires althing:* staff RBAC capabilities.'],
    keywords: ['curator althing', 'triage briefs', 'oathrings', 'director eligibility'],
    wayfinderActions: [
      { actionId: 'wf-calthing-open', label: 'Althing Desk ↗', targetHref: '/curator/althing', badge: 'Staff' },
    ],
  },
  '/curator/safety': {
    routePattern: '/curator/safety',
    title: 'Curator Trust & Safety Desk',
    audienceScope: 'staff_ops',
    summary:
      'Staff moderation desk for publishing/unpublishing series, moderating community lore posts, and quarantining unsafe media.',
    requiresAuth: true,
    mobileSteps: ['Review flagged lore items and toggle publish/quarantine controls.'],
    desktopSteps: ['Audit recent community lore posts and enforce content provenance policies.'],
    troubleshootingTips: ['Requires safety:* RBAC capabilities and migration 0010 for full lore controls.'],
    keywords: ['curator safety', 'trust', 'moderation', 'unpublish', 'quarantine', 'lore'],
    wayfinderActions: [
      { actionId: 'wf-csafety-open', label: 'Safety Desk ↗', targetHref: '/curator/safety', badge: 'Staff' },
    ],
  },
  '/curator/system': {
    routePattern: '/curator/system',
    title: 'Curator System, Migrations & FinOps Desk',
    audienceScope: 'staff_ops',
    summary:
      'Staff infrastructure console tracking migration health (0003–0023), Compute Rail Readiness (Runware Hub, Vertex Veo Lite, Free LLM Rail, Modal GPU Pod, R2 Shot Vault), Sovereign R2 Shot Vault status and orphan outbox count, Spark FinOps ledger, affiliate telemetry, hooked digests, and Platform KB atlas sync.',
    requiresAuth: true,
    mobileSteps: ['Inspect Compute Rail Readiness pills, migration badges, R2 Shot Vault status, Spark hold/settle totals, and copy additive SQL notices if needed.'],
    desktopSteps: ['Audit Compute Rail Readiness, migration health (0003–0023), R2 delete-outbox hygiene, affiliate click telemetry, and Odin Runes/KB sync status.'],
    troubleshootingTips: ['Requires system:* capabilities; verify migrations 0019–0023 show green after SQL deploy and Modal GPU Pod reads Ready after deploying Nidavellir.'],
    keywords: ['curator system', 'finops', 'migrations', '0020', '0021', '0022', '0023', 'compute rail readiness', 'runware hub', 'vertex veo lite', 'free llm rail', 'modal gpu pod', 'r2 vault', 'delete outbox', 'telemetry', 'spark ledger', 'kb sync'],
    wayfinderActions: [
      { actionId: 'wf-csystem-open', label: 'System & FinOps ↗', targetHref: '/curator/system', badge: 'Staff' },
    ],
  },
  '/curator/team': {
    routePattern: '/curator/team',
    title: 'Curator Team RBAC & Audit Ledger',
    audienceScope: 'staff_ops',
    summary:
      'Staff role management desk for granting/revoking StaffRole assignments and inspecting immutable append-only staff_audit_logs.',
    requiresAuth: true,
    mobileSteps: ['Review active role assignments and scroll paginated audit log events.'],
    desktopSteps: ['Grant scoped time-limited roles (guild_curator, trust_moderator, infra_finops) with zero break-glass leakage.'],
    troubleshootingTips: ['Requires staff:manage to edit roles and audit:read to browse logs.'],
    keywords: ['curator team', 'rbac', 'roles', 'audit log', 'staff assignments'],
    wayfinderActions: [
      { actionId: 'wf-cteam-open', label: 'Team RBAC ↗', targetHref: '/curator/team', badge: 'Staff' },
    ],
  },
  '/curator/concierge': {
    routePattern: '/curator/concierge',
    title: 'Curator Concierge Creator Onboarding',
    audienceScope: 'staff_ops',
    summary:
      'White-glove creator onboarding desk for staging Showcase series, generating /claim/[token] invite links, and onboarding founding filmmakers.',
    requiresAuth: true,
    mobileSteps: ['Create a concierge creator card and copy the generated /claim/[token] link.'],
    desktopSteps: ['Stage full series metadata and external video IDs before issuing claim tokens.'],
    troubleshootingTips: ['Legacy /admin/concierge redirects automatically here.'],
    keywords: ['curator concierge', 'onboard', 'claim token', 'staging creator'],
    wayfinderActions: [
      { actionId: 'wf-cconcierge-open', label: 'Concierge Desk ↗', targetHref: '/curator/concierge', badge: 'Staff' },
    ],
  },
  '/curator/odin-foundry': {
    routePattern: '/curator/odin-foundry',
    title: 'Odin Foundry · Cortex, Blueprints & KB Atlas',
    audienceScope: 'staff_ops',
    summary:
      'Staff studio for managing Shot DNA entries, Motion Blueprints, 5-Gate Odin Runes, and syncing the Global Platform KB pgvector Atlas.',
    requiresAuth: true,
    mobileSteps: ['Inspect active Shot DNA and Motion Blueprints or check KB Atlas sync status.'],
    desktopSteps: ['Promote verified Runes to global scope, ingest Shot DNA, and trigger idempotent Platform KB Atlas sync.'],
    troubleshootingTips: ['Verify migration 0020 is applied before syncing pgvector Platform KB chunks.'],
    keywords: ['odin foundry', 'shot dna', 'motion blueprints', 'runes', 'kb atlas', 'sync'],
    wayfinderActions: [
      { actionId: 'wf-cfoundry-open', label: 'Odin Foundry ↗', targetHref: '/curator/odin-foundry', badge: 'Staff' },
    ],
  },
};

export const ODIN_OPERATIONAL_TOPICS: ReadonlyArray<OdinOperationalTopicDoc> = [
  {
    topicId: 'byok-keys-fal-hub',
    title: 'Gemini, BYOK & 1-Key fal.ai Hub Setup',
    audienceScope: 'maker',
    summary: `Connect your own Google AI Studio Gemini key (AQ.… / AIza…) or one fal.ai Hub key inside The Bifrost to run ${LIVE_COUNTS.bifrostEngines} engines directly at cost ($0 platform markup). Keys save encrypted with AES-256-GCM.`,
    routePatterns: ['/forge'],
    cueAnchors: ['keys', 'bifrost'],
    requiresAuth: true,
    mobileSteps: [
      'Open Forge -> tap Bifrost in the top bar -> tap One-Key fal.ai Hub or expand any engine card.',
      'Paste your key, tap Save, then tap Verify Key to confirm live status.',
    ],
    desktopSteps: [
      'Open /forge?mode=bifrost&cue=keys from the sticky bar.',
      'Paste a single fal.ai key to unlock Seedance, Kling, Luma Ray, and Hailuo/Wan simultaneously, or add a Gemini key for Veo + Odin Gears 1–3.',
    ],
    troubleshootingTips: [
      'Gemini keys must start with AQ. or AIza with no spaces. Use Verify Key to catch 401/403 or quota limits immediately.',
      'Prefer zero keys? Use Spark Credits instead — failed renders auto-refund.',
    ],
    keywords: ['api key', 'byok', 'gemini', 'fal', 'fal.ai', 'runware', 'vertex', 'vertex_veo', 'groq', 'openrouter', 'hub', 'seedance', 'kling', 'luma', 'hailuo', 'runway', 'higgsfield', 'encrypt', 'connect key'],
    wayfinderActions: [
      { actionId: 'wf-topic-keys', label: 'Connect Keys in Bifrost ↗', targetHref: '/forge?mode=bifrost&cue=keys', cueAnchor: 'keys', badge: '$0 Markup' },
      { actionId: 'wf-topic-wallet', label: 'Use Spark Instead ↗', targetHref: '/forge?mode=bifrost&cue=wallet', cueAnchor: 'wallet', badge: 'Zero Keys' },
    ],
  },
  {
    topicId: 'guild-lv1-lv2-unlock',
    title: 'Lv. 1 → Lv. 2 Unlock: Show Bible, .otio & Guild Ladder',
    audienceScope: 'public',
    summary: `Apprentice (Lv. 1) unlocks Beginner Forge immediately. Artisan (Lv. 2) unlocks the 5-module Show Bible, ComfyUI PNG parser, USCO SHA-256 dossiers, and .otio exports. ${MAKER_LEVELS[3].title} (Lv. 3) adds monetization, ${MAKER_LEVELS[4].title} (Lv. 4) adds Local GPU & Althing, and ${MAKER_LEVELS[5].title} (Lv. 5) adds Canon hosting.`,
    routePatterns: ['/maker', '/bounties'],
    cueAnchors: ['guild', 'bounties'],
    mobileSteps: [
      'Open Maker Hub -> tap the Guild tab to see your exact current tier and next unlock requirements.',
      'Complete an Open-Canon Bounty on /bounties to earn Guild XP toward Lv. 2 Artisan.',
    ],
    desktopSteps: [
      'Check /maker?tab=guild&cue=guild for your progression checklist.',
      'Grab locked seeds from /bounties?cue=bounties and submit a clean external YouTube/Vimeo vignette to earn Artisan status.',
    ],
    troubleshootingTips: [
      'Why is .otio or Show Bible locked? Because Lv. 1 Apprentice accounts must reach Lv. 2 Artisan first (or receive Curator promotion).',
    ],
    keywords: ['lv 1', 'lv 2', 'lv 3', 'lv 4', 'lv 5', 'unlock', 'otio', 'fcpxml', 'show bible', 'locked', 'artisan', 'apprentice', 'auteur', 'guild', 'xp', 'rank', "can't", 'why'],
    wayfinderActions: [
      { actionId: 'wf-topic-guild', label: 'Open Guild Tab ↗', targetHref: '/maker?tab=guild&cue=guild', cueAnchor: 'guild', badge: 'Lv. 1–5' },
      { actionId: 'wf-topic-bounties', label: 'Open-Canon Bounties ↗', targetHref: '/bounties?cue=bounties', cueAnchor: 'bounties', badge: 'Earn XP' },
    ],
  },
  {
    topicId: 'spark-credits-and-refunds',
    title: 'Spark Credits, Pricing & Auto-Refunds',
    audienceScope: 'public',
    summary: `Spark Credits let you render without API keys (new accounts receive ${WELCOME_SPARK_GRANT} welcome Spark). Odin Counsel gives ${ODIN_COUNSEL_FREE_DAILY_TURNS} free managed Gear 1 turns/24h; then Gear 1 is ${ODIN_COUNSEL_FAST_SPARK_COST} ⚡, Gears 2–3 are ${ODIN_COUNSEL_DEEP_SPARK_COST} ⚡, TTS is ${ODIN_TTS_SPARK_COST} ⚡, and Lyria 30s clips are ${ODIN_LYRIA_CLIP_SPARK_COST} ⚡. Failed renders auto-refund atomically.`,
    routePatterns: ['/forge'],
    cueAnchors: ['wallet'],
    mobileSteps: [
      'Open Forge -> Bifrost -> scroll to the Spark Wallet card to view live balance, welcome grant, or top-up packs.',
    ],
    desktopSteps: [
      'Open /forge?mode=bifrost&cue=wallet to inspect held/settled/refunded ledger entries and choose Starter/Director/Showrunner packs.',
    ],
    troubleshootingTips: [
      'Free trial Spark covers Draft renders (Seedance Lite 480p or Gemini 360p up to 5s). Top up any pack for 720p/1080p HD and 10s takes.',
    ],
    keywords: ['spark', 'credits', 'wallet', 'cost', 'price', 'refund', 'stripe', 'top up', 'billing', 'free', 'trial', 'balance', 'money'],
    wayfinderActions: [
      { actionId: 'wf-topic-spark', label: 'Open Spark Wallet ↗', targetHref: '/forge?mode=bifrost&cue=wallet', cueAnchor: 'wallet', badge: 'Auto-Refund' },
    ],
  },
  {
    topicId: 'local-comfyui-gpu-lv4',
    title: 'Local ComfyUI GPU Dispatch (Lv. 4 Auteur)',
    audienceScope: 'maker',
    summary:
      'Stream ComfyUI API workflow graphs straight from your browser to 127.0.0.1:8188 (or HTTPS tunnel) at $0 server relay cost with SHA-256 node-graph provenance. Unlocked at Lv. 4 Auteur (or Curator).',
    routePatterns: ['/forge'],
    cueAnchors: ['launch', 'guild'],
    minMakerLevel: 4,
    mobileSteps: [
      'Use Web Launchpad on mobile to copy engine prompts; dispatch Local ComfyUI GPU from your desktop workstation running 127.0.0.1:8188.',
    ],
    desktopSteps: [
      'Open /forge?mode=bifrost&cue=launch, filter to Local GPU, and connect your local ComfyUI endpoint.',
      'Ensure CORS is allowed on your local ComfyUI server so WebSocket progress streams back into the Shot Monitor.',
    ],
    troubleshootingTips: [
      'If Local GPU dispatch shows locked, check /maker?tab=guild — it unlocks at Lv. 4 Auteur.',
    ],
    keywords: ['comfyui', 'local gpu', 'gpu', '127.0.0.1', '8188', 'workflow', 'json', 'lora', 'websocket', 'lv 4', 'self host'],
    wayfinderActions: [
      { actionId: 'wf-topic-launch', label: 'Local GPU in Bifrost ↗', targetHref: '/forge?mode=bifrost&cue=launch', cueAnchor: 'launch', badge: '$0 Relay' },
      { actionId: 'wf-topic-l4-guild', label: 'Check Lv. 4 Gate ↗', targetHref: '/maker?tab=guild&cue=guild', cueAnchor: 'guild', badge: 'Auteur' },
    ],
  },
  {
    topicId: 'take-bin-48h-rule',
    title: '48-Hour .mp4 Take Bin Download Rule',
    audienceScope: 'public',
    summary:
      'External AI video provider links expire quickly (often within 48 hours). FableForge follows the $0/mo Zero-Video-Storage Rule — download crowned .mp4 takes inside 48 hours and host finished masters on YouTube, Vimeo, or Bunny Stream.',
    routePatterns: ['/forge'],
    cueAnchors: ['takes'],
    mobileSteps: [
      'In Forge Room 3 (Shots), open the Take Bin below your active shot and tap Download .mp4 on crowned winners.',
    ],
    desktopSteps: [
      'Crown winning takes in /forge?mode=desk&room=shots&cue=takes, archive .mp4 files locally inside 48 hours, and paste your final YouTube/Vimeo/Bunny ID in Room 5.',
    ],
    troubleshootingTips: [
      'Expired upstream take URLs cannot be recovered from FableForge because raw video binaries are never stored in Supabase Storage.',
    ],
    keywords: ['48h', '48 hour', 'expire', 'download', 'mp4', 'take bin', 'takes', 'crown', 'upload video', 'storage', 'youtube', 'vimeo', 'bunny'],
    wayfinderActions: [
      { actionId: 'wf-topic-takes', label: 'Open Take Bin Cue ↗', targetHref: '/forge?mode=desk&room=shots&cue=takes', cueAnchor: 'takes', badge: '48h Rule' },
    ],
  },
  {
    topicId: 'match-cut-chaining',
    title: 'S01 ⇄ S02 Last-Frame Match-Cut Chaining',
    audienceScope: 'public',
    summary:
      'Chain the closing frame of Shot 01 directly into the start keyframe of Shot 02 inside Forge Room 3 so faces, outfits, props, and lighting stay locked across hard cuts.',
    routePatterns: ['/forge'],
    cueAnchors: ['shots'],
    mobileSteps: [
      'Select Shot 02 on the filmstrip, toggle Link Previous End Frame, and preview the pair in Animatic.',
    ],
    desktopSteps: [
      'Open /forge?mode=desk&room=shots&cue=shots, select consecutive cards along the 35mm filmstrip, and bind a Motion Blueprint before rendering.',
    ],
    troubleshootingTips: [
      'Keep dual-frame match-cut renders at 8 seconds or shorter so Veo, Kling, and Luma accept every request cleanly.',
    ],
    keywords: ['match-cut', 'match cut', 'chain', 's01', 's02', 'last frame', 'first frame', 'continuity', 'filmstrip'],
    wayfinderActions: [
      { actionId: 'wf-topic-shots', label: 'Shot Sequencer Cue ↗', targetHref: '/forge?mode=desk&room=shots&cue=shots', cueAnchor: 'shots', badge: 'Continuity' },
    ],
  },
  {
    topicId: 'animatic-360p-8s-draft',
    title: 'Animatic Preview, 360p Draft & 8s Dual-Frame Rule',
    audienceScope: 'public',
    summary:
      'Test cut pacing inside the browser Animatic player for $0 before rendering video, draft shots cheaply at 360p/480p, and cap dual-frame keyframe renders at 8 seconds or under.',
    routePatterns: ['/forge'],
    cueAnchors: ['desk'],
    mobileSteps: [
      'Tap ▶ Animatic in Forge Room 3 to watch your sequenced keyframes timed to exact shot durations.',
    ],
    desktopSteps: [
      'Open /forge?mode=desk&room=shots&cue=desk, run ▶ Animatic to lock rhythm, then promote only winning beats to 720p or 1080p.',
    ],
    troubleshootingTips: [
      'Overcrowded <6s multi-beat clips trigger attention collapse — split them into single-beat shots bridged by J/L-cuts.',
    ],
    keywords: ['animatic', '360p', '480p', '8s', 'draft', 'pacing', 'preview', 'save credits', 'cheap'],
    wayfinderActions: [
      { actionId: 'wf-topic-desk', label: 'Animatic Guardrail ↗', targetHref: '/forge?mode=desk&room=shots&cue=desk', cueAnchor: 'desk', badge: '$0 Test' },
    ],
  },
  {
    topicId: 'world-vault-vs-personal-vault',
    title: 'World Vault vs Personal Viewing Vault',
    audienceScope: 'public',
    summary:
      'Two vaults exist: the bottom Personal Vault (/library) saves shows and public Tastemaker Reels you watch. Forge Room 2 World Vault locks your own series characters, wardrobe variants, locations, voices, and lenses.',
    routePatterns: ['/library', '/forge'],
    cueAnchors: ['vault', 'forge'],
    mobileSteps: [
      'Tap Vault in the bottom bar for saved shows; open Forge -> World tab for your series cast & location locks.',
    ],
    desktopSteps: [
      'Use /library?cue=vault to curate playlists and /forge?mode=desk&room=world&cue=forge to lock @Element seeds.',
    ],
    troubleshootingTips: [
      'If you cannot find your character sheet in /library, jump to Forge Room 2 (World).',
    ],
    keywords: ['two vaults', 'world vault', 'personal vault', 'difference', 'character sheet', 'saved series', 'where are my characters'],
    wayfinderActions: [
      { actionId: 'wf-topic-pvault', label: 'Personal Vault ↗', targetHref: '/library?cue=vault', cueAnchor: 'vault', badge: 'Library' },
      { actionId: 'wf-topic-wvault', label: 'World Vault (Forge) ↗', targetHref: '/forge?mode=desk&room=world&cue=forge', cueAnchor: 'forge', badge: 'Cast Locks' },
    ],
  },
  {
    topicId: 'althing-oathring-briefs',
    title: 'Althing Roster & Oathring Commercial Briefs',
    audienceScope: 'public',
    summary:
      'Althing (/roster) pairs commercial studios, brands, and patrons with vetted Lv. 4–5 directors via structured Oathring briefs and print-ready 1-page Pitch Sheets.',
    routePatterns: ['/roster', '/creator/[handle]/pitch'],
    cueAnchors: ['althing'],
    mobileSteps: [
      'Open /roster, filter by turnaround and budget, tap a director card, and send an Oathring brief directly.',
    ],
    desktopSteps: [
      'Inspect a director’s /creator/[handle]/pitch one-pager and provenance certificates before sending an Oathring brief.',
    ],
    troubleshootingTips: [
      'Only eligible Lv. 4–5 or Curator-approved directors appear in the public Althing hiring roster.',
    ],
    keywords: ['oathring', 'althing', 'commercial', 'client brief', 'commission', 'hire director', 'agency'],
    wayfinderActions: [
      { actionId: 'wf-topic-althing', label: 'Open Althing ↗', targetHref: '/roster?cue=althing', cueAnchor: 'althing', badge: 'Roster' },
    ],
  },
  {
    topicId: 'live-xray-show-bible',
    title: 'Live Shot X-Ray & 5-Module Show Bible',
    audienceScope: 'public',
    summary:
      'Every theater screening (/series/[slug]) includes a synced Live Shot X-Ray stage bar highlighting active framing, cast, and tools alongside the 5-module Behind the Shot Show Bible and SHA-256 certificate.',
    routePatterns: ['/series/[slug]', '/series/[slug]/certificate'],
    cueAnchors: ['theater', 'bible'],
    mobileSteps: [
      'Tap X-Ray directly beneath the video player and swipe Show Bible modules below.',
    ],
    desktopSteps: [
      'Scrub the episode timeline to sync X-Ray cards with the Show Bible prompt ledger below.',
    ],
    troubleshootingTips: [
      'Show Bible compilation unlocks at Lv. 2 Artisan inside Forge Room 5 (Publish).',
    ],
    keywords: ['x-ray', 'xray', 'live x-ray', 'behind the shot', 'show bible', 'blueprint', 'dossier'],
    wayfinderActions: [
      { actionId: 'wf-topic-xray', label: 'Live X-Ray ↗', targetHref: '/series/chronicles-of-synthetica?cue=theater', cueAnchor: 'theater' },
      { actionId: 'wf-topic-bible', label: 'Show Bible ↗', targetHref: '/series/chronicles-of-synthetica?cue=bible', cueAnchor: 'bible' },
    ],
  },
  {
    topicId: 'quick-field-guide',
    title: '4-Card Quick Field Guide & Live Spotlight Cues',
    audienceScope: 'public',
    summary:
      'Open the interactive 4-card Quick Field Guide anytime to decode Nordic studio names (Odin, Armory, Bifrost, Althing), view render cost tiers, and launch spotlight tour cues on live pages.',
    routePatterns: ['/', '/explore', '/forge', '/maker'],
    cueAnchors: ['forge', 'odin'],
    mobileSteps: [
      'Tap Quick Field Guide below or open the ? button in the header to step through cards 01–04.',
    ],
    desktopSteps: [
      'Use Quick Field Guide cards 01–04 or its Lookup tab to jump directly into spotlighted UI anchors across the app.',
    ],
    troubleshootingTips: [
      'Tour spotlight cues highlight the exact control on arrival and automatically remember your return card.',
    ],
    keywords: ['field guide', 'guide', 'tour', 'onboarding', 'tutorial', 'nordic', 'names', 'help', 'spotlight', 'cheat sheet'],
    wayfinderActions: [
      { actionId: 'wf-topic-fguide', label: 'Open 4-Card Field Guide', targetHref: '/?guide=1', openFieldGuide: true, badge: 'Tour' },
    ],
  },
  {
    topicId: 'odin-context-firewall-project-docs',
    title: 'Odin Context Firewall & Isolated Project Knowledge Vaults',
    audienceScope: 'maker',
    summary:
      'Global Eye of Odin separates two strict lenses: App Guide (platform help only — zero private project lore or shot cards leak in) and Project Focused (loads ONLY the selected series’ workspace digest, pinned Project Knowledge Docs, and matching series engrams).',
    routePatterns: ['/forge'],
    cueAnchors: ['odin'],
    requiresAuth: true,
    mobileSteps: [
      'Use the lens pill inside the Odin header to flip between App Guide and Project Focused, and manage pinned docs per series.',
    ],
    desktopSteps: [
      'In App Guide mode, ask general FableForge workflow questions safely across any route. Switch to Project Focused to attach Lore Bibles, Style Mandates, Episode Outlines, or Oathring Rules scoped strictly to one series.',
    ],
    troubleshootingTips: [
      'Project Knowledge Docs never leak across series or into App Guide conversations. Staff Ops docs stay invisible unless you have Ops RBAC access.',
    ],
    keywords: ['firewall', 'context', 'isolation', 'project docs', 'lore bible', 'style mandate', 'privacy', 'lens', 'app guide', 'muninn', 'memory'],
    wayfinderActions: [
      { actionId: 'wf-topic-odin', label: 'Open Odin in Forge ↗', targetHref: '/forge?mode=desk&cue=odin', cueAnchor: 'odin', badge: 'Firewall' },
    ],
  },
  {
    topicId: 'whats-new-v22',
    title: "What's New in FableForge v22",
    audienceScope: 'public',
    summary:
      'Phase 22 introduces Global Eye of Odin Wayfinder across every route, dual App Guide / Project Focused Context Firewall, Role-Firewalled Platform KB pgvector Atlas (migration 0020), isolated per-series Project Knowledge Vault docs, /where & /guide zero-cost commands, and mobile/desktop step awareness.',
    routePatterns: ['/'],
    cueAnchors: ['odin'],
    mobileSteps: [
      'Tap the Odin Wayfinder button from any route for <3ms offline guidance, route chips, and tap-friendly steps.',
    ],
    desktopSteps: [
      'Use /where to identify your current screen or /guide to pull up the 4-Card Field Guide. Staff can sync Platform KB chunks inside /curator/odin-foundry.',
    ],
    troubleshootingTips: [
      'Pre-0020 databases run seamlessly using the built-in deterministic registry and local browser Project Doc fallback.',
    ],
    keywords: ["what's new", 'whats new', 'v22', 'phase 22', 'update', 'changelog', 'new features', 'release'],
    wayfinderActions: [
      { actionId: 'wf-topic-v22-guide', label: 'Quick Field Guide', targetHref: '/?guide=1', openFieldGuide: true, badge: 'v22' },
      { actionId: 'wf-topic-v22-forge', label: 'Open Forge ↗', targetHref: '/forge?mode=desk&cue=odin', cueAnchor: 'odin', badge: 'Odin' },
    ],
  },
  {
    topicId: 'sequence-compiler-stylizer-graphic-soundstage',
    title: 'Sequence Topology Compiler, 2D @Element Stylizer & Graphic Soundstage (v23)',
    audienceScope: 'maker',
    summary:
      'Phase 23 adds the 4-mode Sequence Topology Compiler (atomic_shots, single_pass_edl, kling_multi_prompt, auto_chain_macro), 10 ⚡ 3-panel 2D @Element Stylizer in Room 2, Sequence Master Spine single-V1 timelines, and Graphic Soundstage finishing controls (15ms silence drops, 2-frame B&W impact flashes, spot-Foley cues, 3-way audio policy, static dry-brush paper, and 20 optical LUT grades).',
    routePatterns: ['/forge'],
    cueAnchors: ['forge', 'shots'],
    requiresAuth: true,
    mobileSteps: [
      'Open Forge -> World to run the 10 ⚡ 3-panel 2D @Element Stylizer, then select a sequence topology in Shots and add silence drops, impact flashes, or spot-Foley cues in Finish.',
    ],
    desktopSteps: [
      'Lock stylized @Element sheets and anatomy tiers in Room 2, compile single-pass or auto-chain macro sequences in Room 3, and finish single-V1 master spines with 20 LUTs and Graphic Soundstage controls in Room 4.',
    ],
    troubleshootingTips: [
      'Verify migration 0021 is applied in /curator/system for full persistence of master spine coverage, stylized references, silence gates, impact flashes, and 60s Spark credit holds.',
    ],
    keywords: ['phase 23', 'v23', 'sequence compiler', 'topology', 'stylizer', 'element sheet', 'master spine', 'silence drop', 'impact flash', 'spot foley', 'audio policy', 'paper texture', '20 luts', '0021'],
    wayfinderActions: [
      { actionId: 'wf-topic-v23-shots', label: 'Open Room 3 Shots ↗', targetHref: '/forge?mode=desk&room=shots&cue=shots', cueAnchor: 'shots', badge: '4 Modes' },
      { actionId: 'wf-topic-v23-finish', label: 'Open Room 4 Finish ↗', targetHref: '/forge?mode=desk&room=finish&cue=forge', cueAnchor: 'forge', badge: '20 LUTs' },
    ],
  },
  {
    topicId: 'economy-waterfall-cost-optimization',
    title: '5-Tier Economy Waterfall & Episode Cost Cutting',
    audienceScope: 'public',
    summary:
      'The 5-Tier Economy Waterfall automatically routes every shot to the lowest-cost rail that fits its complexity instead of burning flagship HD video credits everywhere: Tier 0 ($0.00 Browser Code-Canvas plates for title slates, HUDs, lore maps, and impact frames), Tier 1 ($0.00 Modal T4 2.5D Depth-Anything-V2-Base parallax for static landscapes <=5s), Tier 2 ($0.023/s Gemini 360p scout or $0.03–$0.05/s Vertex Veo 3.1 Lite silent HD for standard 4–8s beats), Tier 3 ($0.035–$0.07/s Runware Wholesale Hub for 12–45s multi-shot sequences, magi2_omni_edl, and >3 @Element cast locks), and Tier 4 (Modal T4/L40S post-passes for MuseTalk 1.5 lip-sync and Real-CUGAN/SeedVR2 4K polish), paired with free Groq/OpenRouter text failover for Odin prompts.',
    routePatterns: ['/forge'],
    cueAnchors: ['shots', 'bifrost'],
    mobileSteps: [
      'Open Forge -> Shots to see each shot card’s Economy Waterfall tier badge ($0 Canvas, $0 2.5D, $0.03/s Veo Lite, or Runware Flash).',
      'Tap a card’s tier override to force a cheaper plate or parallax pass, or connect Runware/Vertex keys in Bifrost.',
    ],
    desktopSteps: [
      'Open /forge?mode=desk&room=shots to inspect the live episode savings banner comparing Economy Waterfall spend against an all-HD baseline.',
      'Connect Runware Wholesale Hub (non-expiring wholesale credits), Vertex AI Veo 3.1 Lite (silent HD), and Groq/OpenRouter free text failover inside /forge?mode=bifrost&cue=keys.',
    ],
    troubleshootingTips: [
      'Mute native video audio when you already have locked Room 4 A1 voiceover WAV stems — silence cuts Runware/Kling tariffs and lets MuseTalk 1.5 lip-sync cleanly.',
    ],
    keywords: [
      'economy waterfall',
      'economy',
      'waterfall',
      'cut episode render costs',
      'cut costs',
      'episode render cost',
      'render costs',
      'save money',
      'save credits',
      'cheaper',
      'budget',
      'runware',
      'wholesale',
      'vertex',
      'veo lite',
      'veo 3.1 lite',
      'silent hd',
      'code canvas',
      'code-canvas',
      'title slate',
      'hud',
      'parallax',
      '2.5d',
      'free llm',
      'groq',
      'openrouter',
      'failover',
      'magi-2',
      'magi2',
      'magi2_omni_edl',
      'phase 26',
      'v26',
      '0023',
    ],
    wayfinderActions: [
      { actionId: 'wf-topic-wf-shots', label: 'Economy Waterfall in Shots ↗', targetHref: '/forge?mode=desk&room=shots&cue=shots', cueAnchor: 'shots', badge: '5 Tiers' },
      { actionId: 'wf-topic-wf-bifrost', label: 'Runware & Vertex Keys ↗', targetHref: '/forge?mode=bifrost&cue=keys', cueAnchor: 'keys', badge: 'Wholesale' },
      { actionId: 'wf-topic-wf-wallet', label: 'Spark Wallet ↗', targetHref: '/forge?mode=bifrost&cue=wallet', cueAnchor: 'wallet', badge: 'Credits' },
    ],
  },
  {
    topicId: 'vector-mask-canvas-acting-drives-nidavellir',
    title: 'Vector/Mask Canvas, Acting Drives & Nidavellir Studio Passes',
    audienceScope: 'maker',
    summary: `Direct shots visually inside Forge Room 3 with drawn keyframe motion vectors, painted RGBA repair masks, webcam/stunt acting drives (${LIVE_COUNTS.motionRigs} built-in motion rigs + upload/record), and ${LIVE_COUNTS.nidavellirPasses} serverless Modal Nidavellir Studio Passes: 2.5D Parallax (5 ⚡ T4, Depth-Anything-V2-Base), Sync Voice (6 ⚡ T4, MuseTalk 1.5), 4K Upscale (8 ⚡ Real-CUGAN for 2D/2.5D or SeedVR2 for live-action/3D), Mask Repair (14 ⚡ L40S, Wan 2.2 feathered pixel freeze), and Motion Drive (15 ⚡ L40S, Wan 2.2 Animate-2). Every pass logs into your Show Bible USCO human authorship ledger automatically.`,
    routePatterns: ['/forge'],
    cueAnchors: ['shots', 'takes'],
    requiresAuth: true,
    mobileSteps: [
      'Open Forge -> Shots -> tap a shot keyframe to open the Vector & Mask Canvas, or attach a webcam clip / Odin Motion Rig.',
      'Open the Take Bin to trigger Sync Voice, 4K Upscale, Mask Repair, Motion Drive, or 2.5D Parallax passes with automatic Spark refunds on failure.',
    ],
    desktopSteps: [
      'Sketch camera moves and character paths on the keyframe canvas, paint an RGBA mask for surgical pixel-frozen repairs, or record/upload a driving acting video to R2.',
      'Launch Nidavellir passes directly from /forge?mode=desk&room=shots&cue=takes; outputs conform to 24fps H.264 inside your private R2 vault and compile into Room 5 USCO proof.',
    ],
    troubleshootingTips: [
      'Outside your painted RGBA mask, Mask Repair uses feathered pixel-freeze compositing so untouched cast faces, backgrounds, and lighting stay locked pixel-for-pixel.',
    ],
    keywords: [
      'vector canvas',
      'motion vector',
      'mask canvas',
      'rgba mask',
      'mask repair',
      'masked inpaint',
      'inpaint',
      'pixel freeze',
      'webcam',
      'acting drive',
      'stunt video',
      'motion rig',
      'motion transfer',
      'nidavellir',
      'modal',
      'studio pass',
      'lipsync',
      'sync voice',
      'musetalk',
      'upscale 4k',
      'real-cugan',
      'seedvr2',
      'wan 2.2',
      'depth-anything',
    ],
    wayfinderActions: [
      { actionId: 'wf-topic-nid-shots', label: 'Vector & Acting Drives ↗', targetHref: '/forge?mode=desk&room=shots&cue=shots', cueAnchor: 'shots', badge: 'Canvas' },
      { actionId: 'wf-topic-nid-takes', label: 'Studio Passes in Take Bin ↗', targetHref: '/forge?mode=desk&room=shots&cue=takes', cueAnchor: 'takes', badge: '5–15 ⚡' },
      { actionId: 'wf-topic-nid-publish', label: 'USCO Authorship Ledger ↗', targetHref: '/forge?mode=desk&room=publish&cue=bible', cueAnchor: 'bible', badge: 'Proof' },
    ],
  },
];

function normalizePathname(rawPathname: string | undefined | null): string {
  const cleaned = (rawPathname ?? '/').split('?')[0]?.split('#')[0]?.trim() ?? '/';
  if (!cleaned || !cleaned.startsWith('/')) return '/';
  const withoutTrailing = cleaned.length > 1 ? cleaned.replace(/\/+$/, '') : '/';
  return ODIN_ROUTE_REDIRECT_ALIASES[withoutTrailing] ?? withoutTrailing;
}

export function resolveRouteDocForPathname(
  rawPathname: string | undefined | null,
  includeStaffOps: boolean
): OdinRouteOperationDoc | null {
  const pathname = normalizePathname(rawPathname);
  const direct = ODIN_APP_ROUTE_OPERATIONS[pathname];
  if (direct) {
    if (direct.audienceScope === 'staff_ops' && !includeStaffOps) return null;
    return direct;
  }

  let matchedPattern: string | null = null;
  if (pathname.startsWith('/anthology/')) matchedPattern = '/anthology/[theme]';
  else if (pathname.startsWith('/bounties/')) matchedPattern = '/bounties/[slug]';
  else if (/^\/creator\/[^/]+\/pitch$/.test(pathname)) matchedPattern = '/creator/[handle]/pitch';
  else if (pathname.startsWith('/creator/')) matchedPattern = '/creator/[handle]';
  else if (/^\/series\/[^/]+\/certificate$/.test(pathname)) matchedPattern = '/series/[slug]/certificate';
  else if (pathname.startsWith('/series/')) matchedPattern = '/series/[slug]';
  else if (pathname.startsWith('/reels/')) matchedPattern = '/reels/[slug]';
  else if (pathname.startsWith('/claim/')) matchedPattern = '/claim/[token]';

  if (!matchedPattern) return null;
  const doc = ODIN_APP_ROUTE_OPERATIONS[matchedPattern];
  if (!doc || (doc.audienceScope === 'staff_ops' && !includeStaffOps)) return null;
  return doc;
}

function tokenizeQuery(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9./-]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function scoreDocument(
  queryLower: string,
  tokens: string[],
  fields: { title: string; summary: string; keywords: string[]; routeHint?: string }
): number {
  let score = 0;
  const titleLower = fields.title.toLowerCase();
  const summaryLower = fields.summary.toLowerCase();
  const keywordSet = fields.keywords.map((k) => k.toLowerCase());

  if (fields.routeHint && queryLower.includes(fields.routeHint.toLowerCase())) {
    score += 18;
  }
  for (const kw of keywordSet) {
    if (kw.includes(' ') && queryLower.includes(kw)) {
      score += 10;
    } else if (tokens.includes(kw)) {
      score += 6;
    } else if (kw.length >= 3 && queryLower.includes(kw)) {
      score += 3;
    }
  }
  for (const token of tokens) {
    if (titleLower.includes(token)) score += 4;
    if (summaryLower.includes(token)) score += 1.5;
  }
  return score;
}

function sanitizeWayfinderAction(action: OdinWayfinderAction): OdinWayfinderAction | null {
  const href = typeof action.targetHref === 'string' ? action.targetHref.trim() : '';
  if (!href.startsWith('/') || href.startsWith('//')) return null;
  const safeCue: GuideCueId | null | undefined =
    action.cueAnchor && isValidGuideCueId(action.cueAnchor)
      ? action.cueAnchor
      : action.cueAnchor === null
        ? null
        : undefined;
  return {
    actionId: action.actionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'wf-nav',
    label: action.label.trim().slice(0, 64),
    targetHref: href.slice(0, 180),
    ...(safeCue !== undefined ? { cueAnchor: safeCue } : {}),
    ...(action.openFieldGuide ? { openFieldGuide: true } : {}),
    ...(action.badge ? { badge: action.badge.trim().slice(0, 24) } : {}),
  };
}

function buildPersonalizedRankNote(
  userSessionSummary: OdinUserSessionSummary | null | undefined,
  queryLower: string,
  topRoute?: OdinRouteOperationDoc | null,
  topTopic?: OdinOperationalTopicDoc | null
): string | null {
  if (!userSessionSummary || !userSessionSummary.isAuthenticated) return null;
  const level = userSessionSummary.makerLevel ?? 1;
  const asksShowBibleOrOtio = /\b(?:otio|fcpxml|show bible|artisan|lv\.?\s*2|unlock)\b/i.test(queryLower);
  const asksLocalGpuOrAlthing = /\b(?:local gpu|comfyui|althing|oathring|lv\.?\s*4|auteur)\b/i.test(queryLower);

  if (level < 2 && (asksShowBibleOrOtio || (topRoute?.minMakerLevel ?? 0) >= 2)) {
    const missing =
      userSessionSummary.missingSecondaryGates && userSessionSummary.missingSecondaryGates.length > 0
        ? ` Remaining checks: ${userSessionSummary.missingSecondaryGates.slice(0, 2).join(', ')}.`
        : '';
    return `**Your Rank Gate (Lv. ${level} ${MAKER_LEVELS[level === 1 ? 1 : 2].title}):** Show Bible, ComfyUI PNG parser, and \`.otio\` exports unlock at **Lv. 2 Artisan**. Complete an Open-Canon Bounty on \`/bounties\` or check progress in \`/maker?tab=guild\`.${missing}`;
  }

  if (
    level < 4 &&
    !userSessionSummary.canDispatchLocalGpu &&
    (asksLocalGpuOrAlthing || (topTopic?.minMakerLevel ?? 0) >= 4)
  ) {
    return `**Your Rank Gate (Lv. ${level}):** Local ComfyUI GPU dispatch and public Althing eligibility unlock at **Lv. 4 Auteur** (or Curator approval). Check \`/maker?tab=guild\` for your next milestone.`;
  }

  return null;
}

export interface SearchLocalAppOperationsKbInput {
  query: string;
  currentPathname?: string;
  viewport?: 'mobile' | 'desktop';
  includeStaffOps?: boolean;
  userSessionSummary?: OdinUserSessionSummary | null;
}

export interface SearchLocalAppOperationsKbResult {
  matchedRoutes: OdinRouteOperationDoc[];
  matchedTopics: OdinOperationalTopicDoc[];
  replyMarkdown: string;
  wayfinderActions: OdinWayfinderAction[];
  recalledTitles: string[];
  signInPromptRecommended: boolean;
}

export function searchLocalAppOperationsKb(
  input: SearchLocalAppOperationsKbInput
): SearchLocalAppOperationsKbResult {
  const rawQuery = input.query.trim();
  const queryLower = rawQuery.toLowerCase();
  const firstToken = queryLower.split(/\s+/)[0] ?? '';
  const viewport = input.viewport === 'mobile' ? 'mobile' : 'desktop';
  const includeStaffOps = Boolean(input.includeStaffOps);
  const currentPathname = normalizePathname(input.currentPathname);
  const currentRouteDoc = resolveRouteDocForPathname(currentPathname, includeStaffOps);
  const isAuthenticated = Boolean(input.userSessionSummary?.isAuthenticated);

  // Instant /where command
  if (firstToken === '/where') {
    const doc = currentRouteDoc ?? ODIN_APP_ROUTE_OPERATIONS['/'];
    const steps = viewport === 'mobile' ? doc.mobileSteps : doc.desktopSteps;
    const actions = doc.wayfinderActions
      .map(sanitizeWayfinderAction)
      .filter((a): a is OdinWayfinderAction => a !== null)
      .slice(0, 3);
    if (!actions.some((a) => a.openFieldGuide) && actions.length < 3) {
      actions.push({
        actionId: 'wf-where-guide',
        label: 'Quick Field Guide',
        targetHref: '/?guide=1',
        openFieldGuide: true,
        badge: '4 Cards',
      });
    }
    const lines = [
      `You are on **${doc.title}** (\`${currentPathname}\`).`,
      doc.summary,
      `**${viewport === 'mobile' ? 'Mobile' : 'Desktop'} Steps:**\n${steps.map((s) => `- ${s}`).join('\n')}`,
      ...(doc.troubleshootingTips.length > 0
        ? [`**Tip:** ${doc.troubleshootingTips[0]}`]
        : []),
    ];
    return {
      matchedRoutes: [doc],
      matchedTopics: [],
      replyMarkdown: lines.join('\n\n'),
      wayfinderActions: actions.slice(0, 3),
      recalledTitles: [doc.title],
      signInPromptRecommended: !isAuthenticated && doc.requiresAuth,
    };
  }

  // Instant /guide command
  if (firstToken === '/guide') {
    const guideTopic = ODIN_OPERATIONAL_TOPICS.find((t) => t.topicId === 'quick-field-guide')!;
    const keyCues: OdinWayfinderAction[] = [
      {
        actionId: 'wf-guide-modal',
        label: 'Open 4-Card Field Guide',
        targetHref: '/?guide=1',
        openFieldGuide: true,
        badge: 'Cards 01–04',
      },
      {
        actionId: 'wf-guide-forge',
        label: 'Forge Desk Cue ↗',
        targetHref: FIELD_GUIDE_DESTINATIONS.forge.href,
        cueAnchor: 'forge',
        badge: '5 Rooms',
      },
      {
        actionId: 'wf-guide-bifrost',
        label: 'The Bifrost Cue ↗',
        targetHref: FIELD_GUIDE_DESTINATIONS.bifrost.href,
        cueAnchor: 'bifrost',
        badge: `${LIVE_COUNTS.bifrostEngines} Engines`,
      },
    ];
    const steps = viewport === 'mobile' ? guideTopic.mobileSteps : guideTopic.desktopSteps;
    return {
      matchedRoutes: currentRouteDoc ? [currentRouteDoc] : [],
      matchedTopics: [guideTopic],
      replyMarkdown: [
        `**FableForge 4-Card Quick Field Guide** — ${guideTopic.summary}`,
        `**Live Catalog:** ${LIVE_COUNTS.genres} genres · ${LIVE_COUNTS.armoryStyles} Armory styles · ${LIVE_COUNTS.finishingLuts} LUT grades · ${LIVE_COUNTS.ttsVoices} TTS voices · ${LIVE_COUNTS.lyriaPresets} Lyria presets · ${LIVE_COUNTS.bifrostEngines} Bifrost engines · ${LIVE_COUNTS.motionBlueprints} Motion Blueprints.`,
        `**${viewport === 'mobile' ? 'Mobile' : 'Desktop'}:** ${steps[0]}`,
      ].join('\n\n'),
      wayfinderActions: keyCues,
      recalledTitles: [guideTopic.title],
      signInPromptRecommended: false,
    };
  }

  // Role Firewall: never expose staff_ops docs unless explicitly allowed
  const allowedRoutes = Object.values(ODIN_APP_ROUTE_OPERATIONS).filter(
    (doc) => includeStaffOps || doc.audienceScope !== 'staff_ops'
  );
  const allowedTopics = ODIN_OPERATIONAL_TOPICS.filter(
    (topic) => includeStaffOps || topic.audienceScope !== 'staff_ops'
  );

  // Detect blocked redirect aliases mentioned directly
  let resolvedAliasNote: string | null = null;
  for (const [alias, target] of Object.entries(ODIN_ROUTE_REDIRECT_ALIASES)) {
    if (queryLower.includes(alias)) {
      if (target.startsWith('/curator') && !includeStaffOps) continue;
      resolvedAliasNote = `Note: \`${alias}\` redirects automatically to \`${target}\`.`;
      break;
    }
  }

  const tokens = tokenizeQuery(rawQuery);
  const rankedRoutes = allowedRoutes
    .map((doc) => ({
      doc,
      score:
        scoreDocument(queryLower, tokens, {
          title: doc.title,
          summary: doc.summary,
          keywords: doc.keywords,
          routeHint: doc.routePattern.split('[')[0],
        }) + (currentRouteDoc && doc.routePattern === currentRouteDoc.routePattern ? 0.5 : 0),
    }))
    .filter((item) => item.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((item) => item.doc);

  const rankedTopics = allowedTopics
    .map((topic) => ({
      topic,
      score: scoreDocument(queryLower, tokens, {
        title: topic.title,
        summary: topic.summary,
        keywords: topic.keywords,
      }),
    }))
    .filter((item) => item.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((item) => item.topic);

  const topTopic = rankedTopics[0] ?? null;
  const topRoute = rankedRoutes[0] ?? null;

  // Fallback to current route guidance if query was very broad
  if (!topTopic && !topRoute) {
    const fallbackDoc = currentRouteDoc ?? ODIN_APP_ROUTE_OPERATIONS['/'];
    const steps = viewport === 'mobile' ? fallbackDoc.mobileSteps : fallbackDoc.desktopSteps;
    const actions: OdinWayfinderAction[] = [
      ...fallbackDoc.wayfinderActions,
      {
        actionId: 'wf-fb-guide',
        label: 'Quick Field Guide',
        targetHref: '/?guide=1',
        openFieldGuide: true,
        badge: '4 Cards',
      },
    ]
      .map(sanitizeWayfinderAction)
      .filter((a): a is OdinWayfinderAction => a !== null)
      .slice(0, 3);
    return {
      matchedRoutes: [fallbackDoc],
      matchedTopics: [],
      replyMarkdown: [
        `App Guide (0 ⚡) is active on **${fallbackDoc.title}** (\`${currentPathname}\`).`,
        fallbackDoc.summary,
        `**Try asking:** "How do I add Gemini / fal.ai keys?", "How do I unlock Show Bible & .otio?", "What is the 48h .mp4 rule?", or type \`/where\` or \`/guide\`.`,
        `**${viewport === 'mobile' ? 'Mobile' : 'Desktop'}:** ${steps[0]}`,
      ].join('\n\n'),
      wayfinderActions: actions,
      recalledTitles: [fallbackDoc.title],
      signInPromptRecommended: !isAuthenticated,
    };
  }

  const primaryTitle = topTopic ? topTopic.title : topRoute!.title;
  const primarySummary = topTopic ? topTopic.summary : topRoute!.summary;
  const primarySteps = topTopic
    ? viewport === 'mobile'
      ? topTopic.mobileSteps
      : topTopic.desktopSteps
    : viewport === 'mobile'
      ? topRoute!.mobileSteps
      : topRoute!.desktopSteps;
  const primaryTips = topTopic ? topTopic.troubleshootingTips : topRoute!.troubleshootingTips;

  const personalizedGateNote = buildPersonalizedRankNote(
    input.userSessionSummary,
    queryLower,
    topRoute,
    topTopic
  );

  const actionPool: OdinWayfinderAction[] = [
    ...(topTopic?.wayfinderActions ?? []),
    ...(topRoute?.wayfinderActions ?? []),
  ];
  const dedupedActions: OdinWayfinderAction[] = [];
  const seenHrefs = new Set<string>();
  for (const candidate of actionPool) {
    const clean = sanitizeWayfinderAction(candidate);
    if (!clean || seenHrefs.has(clean.targetHref)) continue;
    seenHrefs.add(clean.targetHref);
    dedupedActions.push(clean);
    if (dedupedActions.length >= 3) break;
  }

  const recalledTitles = Array.from(
    new Set([
      ...rankedTopics.map((t) => t.title),
      ...rankedRoutes.map((r) => r.title),
    ])
  ).slice(0, 5);

  const lines: string[] = [
    `**${primaryTitle}** — ${primarySummary}`,
    ...(resolvedAliasNote ? [resolvedAliasNote] : []),
    ...(personalizedGateNote ? [personalizedGateNote] : []),
    `**${viewport === 'mobile' ? 'Mobile' : 'Desktop'} Steps:**\n${primarySteps.map((s) => `- ${s}`).join('\n')}`,
  ];
  if (primaryTips.length > 0) {
    lines.push(`**Tip:** ${primaryTips[0]}`);
  }
  if (topTopic && topRoute && topRoute.title !== topTopic.title && rankedRoutes.length > 0) {
    lines.push(`**Related Screen:** ${topRoute.title} (\`${topRoute.routePattern}\`)`);
  }

  const needsAuth =
    Boolean(topTopic?.requiresAuth) || Boolean(topRoute?.requiresAuth);

  return {
    matchedRoutes: rankedRoutes,
    matchedTopics: rankedTopics,
    replyMarkdown: lines.join('\n\n'),
    wayfinderActions: dedupedActions,
    recalledTitles,
    signInPromptRecommended: !isAuthenticated && needsAuth,
  };
}

export function getContextualStarterPrompts(input: {
  pathname?: string;
  lensMode: OdinLensMode;
  seriesTitle?: string | null;
}): string[] {
  const pathname = normalizePathname(input.pathname);

  if (input.lensMode === 'project_focused') {
    const label = input.seriesTitle?.trim() || 'this series';
    return [
      `/audit continuity across ${label}`,
      '/rig recommend a Motion Blueprint for my active shot',
      'Draft a pinned Style Mandate doc idea for this vault',
      '/cost show my daily Counsel & render Spark rates',
    ];
  }

  if (pathname.startsWith('/forge')) {
    return [
      'How does the Economy Waterfall cut episode render costs?',
      'How do I add Runware, Vertex Veo Lite, or Gemini keys?',
      'How do Vector/Mask Canvas & webcam acting drives work?',
      '/guide open the 4-Card Quick Field Guide',
    ];
  }

  if (pathname.startsWith('/bounties') || pathname.startsWith('/maker')) {
    return [
      'How do I unlock Lv. 2 Artisan, Show Bible & .otio?',
      'When do Local ComfyUI GPU & Althing unlock?',
      'Difference between World Vault and Personal Vault',
      '/where what can I do on this screen?',
    ];
  }

  if (pathname.startsWith('/series/')) {
    return [
      'How do Live Shot X-Ray and Show Bible sync?',
      'What is the USCO & EU AI Act Art. 50 certificate?',
      'How do I make a series like this in Forge?',
      '/guide open the 4-Card Quick Field Guide',
    ];
  }

  if (pathname.startsWith('/roster')) {
    return [
      'How do Althing & Oathring commercial briefs work?',
      'How do directors qualify for Lv. 4 Auteur?',
      'Where do I print a 1-page Pitch Sheet?',
      '/where what can I do on this screen?',
    ];
  }

  if (pathname.startsWith('/curator')) {
    return [
      'Check migration 0020 & Platform KB sync status',
      'How are staff_ops KB chunks isolated by RBAC?',
      'Where do I promote Runes or Shot DNA?',
      '/where summarize this Curator desk',
    ];
  }

  return [
    'How do I start my first shot in Forge?',
    'How do Spark Credits & auto-refunds work?',
    'How do I unlock Lv. 2 Show Bible & .otio?',
    '/guide open the 4-Card Quick Field Guide',
  ];
}

const VALID_AUDIENCE_SCOPES = new Set<OdinAudienceScope>([
  'public',
  'maker',
  'staff_ops',
]);
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

export interface ValidatePlatformKbAtlasResult {
  passed: boolean;
  pack?: OdinPlatformKbAtlasPack;
  errors: string[];
}

export function validateAndSanitizeOdinPlatformKbAtlas(
  raw: unknown
): ValidatePlatformKbAtlasResult {
  const errors: string[] = [];

  if (!isPlainObject(raw)) {
    return { passed: false, errors: ['Atlas payload must be a JSON object.'] };
  }

  if (raw.schemaVersion !== ODIN_PLATFORM_KB_SCHEMA_VERSION) {
    errors.push(`schemaVersion must equal "${ODIN_PLATFORM_KB_SCHEMA_VERSION}".`);
  }

  const appVersionTag =
    typeof raw.appVersionTag === 'string' && raw.appVersionTag.trim()
      ? raw.appVersionTag.trim().slice(0, 32)
      : 'v22';
  const generatedAt =
    typeof raw.generatedAt === 'string' && raw.generatedAt.trim()
      ? raw.generatedAt.trim().slice(0, 64)
      : new Date().toISOString();

  if (!Array.isArray(raw.chunks) || raw.chunks.length === 0) {
    return {
      passed: false,
      errors: [...errors, 'chunks must be a non-empty array.'],
    };
  }

  if (raw.chunks.length > ODIN_MAX_PLATFORM_KB_CHUNKS) {
    return {
      passed: false,
      errors: [
        ...errors,
        `chunks exceeds maximum cap (${raw.chunks.length} > ${ODIN_MAX_PLATFORM_KB_CHUNKS}).`,
      ],
    };
  }

  const cleanChunks: OdinPlatformKbChunkRecord[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < raw.chunks.length; i++) {
    const item = raw.chunks[i];
    if (!isPlainObject(item)) {
      errors.push(`chunks[${i}] must be an object.`);
      continue;
    }

    const docSlug =
      typeof item.docSlug === 'string'
        ? item.docSlug.trim().toLowerCase().replace(/[^a-z0-9/_-]+/g, '-').slice(0, 96)
        : '';
    const chunkIndex =
      typeof item.chunkIndex === 'number' && Number.isInteger(item.chunkIndex) && item.chunkIndex >= 0
        ? item.chunkIndex
        : -1;
    const scopeRaw = typeof item.audienceScope === 'string' ? item.audienceScope.trim() : '';
    const sha256Hash = typeof item.sha256Hash === 'string' ? item.sha256Hash.trim().toLowerCase() : '';

    if (!docSlug) errors.push(`chunks[${i}].docSlug is required.`);
    if (chunkIndex < 0) errors.push(`chunks[${i}].chunkIndex must be a non-negative integer.`);
    if (!VALID_AUDIENCE_SCOPES.has(scopeRaw as OdinAudienceScope)) {
      errors.push(`chunks[${i}].audienceScope must be public, maker, or staff_ops.`);
    }
    if (!SHA256_HEX_RE.test(sha256Hash)) {
      errors.push(`chunks[${i}].sha256Hash must be a valid 64-character hex digest.`);
    }

    const dedupeKey = `${docSlug}::${chunkIndex}`;
    if (seenKeys.has(dedupeKey)) {
      errors.push(`chunks[${i}] duplicates (${docSlug}, ${chunkIndex}).`);
      continue;
    }
    seenKeys.add(dedupeKey);

    const docTitleClean = quarantineAndSanitizeUntrustedText(
      typeof item.docTitle === 'string' ? item.docTitle : '',
      { stripUrls: true }
    );
    const sectionTitleClean = quarantineAndSanitizeUntrustedText(
      typeof item.sectionTitle === 'string' ? item.sectionTitle : '',
      { stripUrls: true }
    );
    const contentClean = quarantineAndSanitizeUntrustedText(
      typeof item.contentMarkdown === 'string' ? item.contentMarkdown : '',
      { stripUrls: false }
    );

    if (!docTitleClean.passed || !docTitleClean.sanitizedText) {
      errors.push(`chunks[${i}].docTitle failed Gate-1 quarantine or is empty.`);
    }
    if (!sectionTitleClean.passed || !sectionTitleClean.sanitizedText) {
      errors.push(`chunks[${i}].sectionTitle failed Gate-1 quarantine or is empty.`);
    }
    if (!contentClean.passed || !contentClean.sanitizedText) {
      errors.push(`chunks[${i}].contentMarkdown failed Gate-1 quarantine or is empty.`);
    }

    const routePatterns = Array.isArray(item.routePatterns)
      ? item.routePatterns
          .map((rp) => (typeof rp === 'string' ? rp.trim() : ''))
          .filter((rp) => rp.startsWith('/') && !rp.startsWith('//'))
          .slice(0, 12)
      : [];

    const cueAnchors: GuideCueId[] = [];
    if (Array.isArray(item.cueAnchors)) {
      for (const rawCue of item.cueAnchors) {
        if (typeof rawCue === 'string' && isValidGuideCueId(rawCue.trim())) {
          const validCue = rawCue.trim() as GuideCueId;
          if (!cueAnchors.includes(validCue)) {
            cueAnchors.push(validCue);
          }
        } else {
          errors.push(`chunks[${i}].cueAnchors contains invalid GuideCueId "${String(rawCue)}".`);
        }
      }
    }

    const chunkVersion =
      typeof item.appVersionTag === 'string' && item.appVersionTag.trim()
        ? item.appVersionTag.trim().slice(0, 32)
        : appVersionTag;

    if (
      docSlug &&
      chunkIndex >= 0 &&
      VALID_AUDIENCE_SCOPES.has(scopeRaw as OdinAudienceScope) &&
      SHA256_HEX_RE.test(sha256Hash) &&
      docTitleClean.passed &&
      docTitleClean.sanitizedText &&
      sectionTitleClean.passed &&
      sectionTitleClean.sanitizedText &&
      contentClean.passed &&
      contentClean.sanitizedText
    ) {
      cleanChunks.push({
        docSlug,
        chunkIndex,
        docTitle: docTitleClean.sanitizedText.slice(0, 140),
        sectionTitle: sectionTitleClean.sanitizedText.slice(0, 140),
        audienceScope: scopeRaw as OdinAudienceScope,
        routePatterns,
        cueAnchors,
        contentMarkdown: contentClean.sanitizedText.slice(0, 6000),
        appVersionTag: chunkVersion,
        sha256Hash,
      });
    }
  }

  if (errors.length > 0) {
    return { passed: false, errors };
  }

  return {
    passed: true,
    pack: {
      schemaVersion: ODIN_PLATFORM_KB_SCHEMA_VERSION,
      appVersionTag,
      generatedAt,
      totalChunks: cleanChunks.length,
      chunks: cleanChunks,
    },
    errors: [],
  };
}
