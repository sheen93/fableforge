-- 0010_vault_reels_lore_pilots_and_digests.sql
-- Additive, idempotent migration for Phase 10:
-- Cross-Device Cloud Vault Sync, Public Collector Tastemaker Reels (/reels),
-- Structured Lore Q&A & Audience Plot Polls, Playable Storyboard Pilots,
-- Creator-First Affiliate Attribution, and Weekly Hooked Digest Subscriptions.
-- Safe: preserves migrations 0001 through 0009 untouched; ZERO foreign-key dependency on 0009.

-- 1. Additive Columns on Existing Tables
ALTER TABLE public.creators
  ADD COLUMN IF NOT EXISTS affiliate_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS digest_opt_in BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.episodes
  ADD COLUMN IF NOT EXISTS is_storyboard_pilot BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS storyboard_pilot_frames JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS pilot_room_tone TEXT NOT NULL DEFAULT 'cinema_room_air',
  ADD COLUMN IF NOT EXISTS pilot_greenlight_count INT NOT NULL DEFAULT 0;

ALTER TABLE public.viewer_saved_stacks
  ADD COLUMN IF NOT EXISTS viewer_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_viewer_saved_stacks_user_bible
  ON public.viewer_saved_stacks (viewer_user_id, show_bible_id)
  WHERE viewer_user_id IS NOT NULL;

DROP POLICY IF EXISTS "Users select own saved stacks" ON public.viewer_saved_stacks;
CREATE POLICY "Users select own saved stacks"
  ON public.viewer_saved_stacks
  FOR SELECT
  TO authenticated
  USING (auth.uid() = viewer_user_id);

DROP POLICY IF EXISTS "Users insert own saved stacks" ON public.viewer_saved_stacks;
CREATE POLICY "Users insert own saved stacks"
  ON public.viewer_saved_stacks
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = viewer_user_id);

DROP POLICY IF EXISTS "Users delete own saved stacks" ON public.viewer_saved_stacks;
CREATE POLICY "Users delete own saved stacks"
  ON public.viewer_saved_stacks
  FOR DELETE
  TO authenticated
  USING (auth.uid() = viewer_user_id);

ALTER TABLE public.affiliate_clicks
  ADD COLUMN IF NOT EXISTS attribution_source TEXT NOT NULL DEFAULT 'platform_default';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'affiliate_clicks_attribution_source_check'
      AND conrelid = 'public.affiliate_clicks'::regclass
  ) THEN
    ALTER TABLE public.affiliate_clicks
      ADD CONSTRAINT affiliate_clicks_attribution_source_check
      CHECK (attribution_source IN ('platform_default', 'creator_override'));
  END IF;
END $$;

-- 2. Cloud Vault Shelves & Public Collector Tastemaker Reels
CREATE TABLE IF NOT EXISTS public.user_vault_shelves (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_handle TEXT,
  owner_display_name TEXT NOT NULL DEFAULT 'Collector',
  owner_class TEXT NOT NULL DEFAULT 'collector',
  name TEXT NOT NULL,
  slug TEXT UNIQUE CHECK (slug IS NULL OR slug ~ '^[a-z0-9-]{3,90}$'),
  tagline TEXT NOT NULL DEFAULT '',
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  clone_count INT NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

CREATE INDEX IF NOT EXISTS idx_vault_shelves_public_updated
  ON public.user_vault_shelves (is_public, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.user_vault_shelf_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shelf_id UUID NOT NULL REFERENCES public.user_vault_shelves(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_id UUID REFERENCES public.episodes(id) ON DELETE SET NULL,
  curator_note TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shelf_id, series_id)
);

CREATE INDEX IF NOT EXISTS idx_vault_shelf_items_shelf_order
  ON public.user_vault_shelf_items (shelf_id, sort_order, created_at DESC);

ALTER TABLE public.user_vault_shelves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_vault_shelf_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read public tastemaker shelves" ON public.user_vault_shelves;
CREATE POLICY "Public read public tastemaker shelves"
  ON public.user_vault_shelves
  FOR SELECT
  USING (is_public = true OR auth.uid() = user_id);

DROP POLICY IF EXISTS "Owners manage own vault shelves" ON public.user_vault_shelves;
CREATE POLICY "Owners manage own vault shelves"
  ON public.user_vault_shelves
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Public read items in public tastemaker shelves" ON public.user_vault_shelf_items;
CREATE POLICY "Public read items in public tastemaker shelves"
  ON public.user_vault_shelf_items
  FOR SELECT
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1
      FROM public.user_vault_shelves s
      WHERE s.id = user_vault_shelf_items.shelf_id
        AND s.is_public = true
    )
  );

DROP POLICY IF EXISTS "Owners manage own vault shelf items" ON public.user_vault_shelf_items;
CREATE POLICY "Owners manage own vault shelf items"
  ON public.user_vault_shelf_items
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. Atomic Craft Endorsements & Storyboard Pilot Greenlights
CREATE TABLE IF NOT EXISTS public.series_endorsements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('consistency', 'lore', 'sound')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, series_id, category)
);

CREATE INDEX IF NOT EXISTS idx_series_endorsements_series_cat
  ON public.series_endorsements (series_id, category);

ALTER TABLE public.series_endorsements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read series endorsements" ON public.series_endorsements;
CREATE POLICY "Public read series endorsements"
  ON public.series_endorsements
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated users insert own endorsements" ON public.series_endorsements;
CREATE POLICY "Authenticated users insert own endorsements"
  ON public.series_endorsements
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Authenticated users delete own endorsements" ON public.series_endorsements;
CREATE POLICY "Authenticated users delete own endorsements"
  ON public.series_endorsements
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.sync_series_endorsement_counters()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_series_id UUID := COALESCE(NEW.series_id, OLD.series_id);
BEGIN
  UPDATE public.series
  SET
    endorsement_consistency = (
      SELECT COUNT(*)::INT
      FROM public.series_endorsements
      WHERE series_id = target_series_id AND category = 'consistency'
    ),
    endorsement_lore = (
      SELECT COUNT(*)::INT
      FROM public.series_endorsements
      WHERE series_id = target_series_id AND category = 'lore'
    ),
    endorsement_sound = (
      SELECT COUNT(*)::INT
      FROM public.series_endorsements
      WHERE series_id = target_series_id AND category = 'sound'
    )
  WHERE id = target_series_id;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_series_endorsement_counters ON public.series_endorsements;
CREATE TRIGGER trg_sync_series_endorsement_counters
  AFTER INSERT OR DELETE ON public.series_endorsements
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_series_endorsement_counters();

CREATE TABLE IF NOT EXISTS public.episode_pilot_greenlights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  episode_id UUID NOT NULL REFERENCES public.episodes(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, episode_id)
);

CREATE INDEX IF NOT EXISTS idx_pilot_greenlights_episode
  ON public.episode_pilot_greenlights (episode_id);

ALTER TABLE public.episode_pilot_greenlights ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read pilot greenlights" ON public.episode_pilot_greenlights;
CREATE POLICY "Public read pilot greenlights"
  ON public.episode_pilot_greenlights
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated users toggle own pilot greenlight" ON public.episode_pilot_greenlights;
CREATE POLICY "Authenticated users toggle own pilot greenlight"
  ON public.episode_pilot_greenlights
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Authenticated users remove own pilot greenlight" ON public.episode_pilot_greenlights;
CREATE POLICY "Authenticated users remove own pilot greenlight"
  ON public.episode_pilot_greenlights
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.sync_episode_pilot_greenlights()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_episode_id UUID := COALESCE(NEW.episode_id, OLD.episode_id);
BEGIN
  UPDATE public.episodes
  SET pilot_greenlight_count = (
    SELECT COUNT(*)::INT
    FROM public.episode_pilot_greenlights
    WHERE episode_id = target_episode_id
  )
  WHERE id = target_episode_id;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_episode_pilot_greenlights ON public.episode_pilot_greenlights;
CREATE TRIGGER trg_sync_episode_pilot_greenlights
  AFTER INSERT OR DELETE ON public.episode_pilot_greenlights
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_episode_pilot_greenlights();

-- 4. Structured Lore Q&A & Next-Episode Audience Plot Polls
CREATE TABLE IF NOT EXISTS public.series_lore_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_number INT CHECK (episode_number IS NULL OR episode_number > 0),
  author_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_display_name TEXT NOT NULL,
  author_handle TEXT,
  author_class TEXT NOT NULL DEFAULT 'collector',
  entry_kind TEXT NOT NULL CHECK (entry_kind IN ('technical_qa', 'lore_theory', 'continuity_spot')),
  shot_timestamp_seconds INT CHECK (shot_timestamp_seconds IS NULL OR shot_timestamp_seconds >= 0),
  headline TEXT NOT NULL,
  body TEXT NOT NULL,
  director_reply TEXT,
  director_replied_at TIMESTAMPTZ,
  is_canonized BOOLEAN NOT NULL DEFAULT FALSE,
  helpful_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_series_lore_posts_series_created
  ON public.series_lore_posts (series_id, created_at DESC);

ALTER TABLE public.series_lore_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read series lore posts" ON public.series_lore_posts;
CREATE POLICY "Public read series lore posts"
  ON public.series_lore_posts
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated users create own lore posts" ON public.series_lore_posts;
CREATE POLICY "Authenticated users create own lore posts"
  ON public.series_lore_posts
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = author_user_id);

DROP POLICY IF EXISTS "Authors delete own lore posts" ON public.series_lore_posts;
CREATE POLICY "Authors delete own lore posts"
  ON public.series_lore_posts
  FOR DELETE
  TO authenticated
  USING (auth.uid() = author_user_id);

DROP POLICY IF EXISTS "Series owners reply and canonize lore posts" ON public.series_lore_posts;
CREATE POLICY "Series owners reply and canonize lore posts"
  ON public.series_lore_posts
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = series_lore_posts.series_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = series_lore_posts.series_id
        AND c.auth_user_id = auth.uid()
    )
  );

CREATE TABLE IF NOT EXISTS public.series_plot_polls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_number INT NOT NULL DEFAULT 1,
  question TEXT NOT NULL,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  closes_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_series_plot_polls_series
  ON public.series_plot_polls (series_id, created_at DESC);

ALTER TABLE public.series_plot_polls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read plot polls" ON public.series_plot_polls;
CREATE POLICY "Public read plot polls"
  ON public.series_plot_polls
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Series owners manage plot polls" ON public.series_plot_polls;
CREATE POLICY "Series owners manage plot polls"
  ON public.series_plot_polls
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = series_plot_polls.series_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = series_plot_polls.series_id
        AND c.auth_user_id = auth.uid()
    )
  );

CREATE TABLE IF NOT EXISTS public.series_plot_poll_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES public.series_plot_polls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (poll_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_series_plot_poll_votes_poll
  ON public.series_plot_poll_votes (poll_id);

ALTER TABLE public.series_plot_poll_votes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read plot poll votes" ON public.series_plot_poll_votes;
CREATE POLICY "Public read plot poll votes"
  ON public.series_plot_poll_votes
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Authenticated users cast plot poll vote" ON public.series_plot_poll_votes;
CREATE POLICY "Authenticated users cast plot poll vote"
  ON public.series_plot_poll_votes
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.series_plot_polls p
      WHERE p.id = series_plot_poll_votes.poll_id
        AND p.is_open = true
    )
  );

DROP POLICY IF EXISTS "Authenticated users change open plot poll vote" ON public.series_plot_poll_votes;
CREATE POLICY "Authenticated users change open plot poll vote"
  ON public.series_plot_poll_votes
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.series_plot_polls p
      WHERE p.id = series_plot_poll_votes.poll_id
        AND p.is_open = true
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.series_plot_polls p
      WHERE p.id = series_plot_poll_votes.poll_id
        AND p.is_open = true
    )
  );

-- 5. Hooked Series Subscriptions & Digest Ledger (Strict Privacy: ZERO public SELECT)
CREATE TABLE IF NOT EXISTS public.series_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  unsubscribe_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, series_id)
);

CREATE INDEX IF NOT EXISTS idx_series_subscriptions_series_active
  ON public.series_subscriptions (series_id, is_active);

ALTER TABLE public.series_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage own series subscriptions" ON public.series_subscriptions;
CREATE POLICY "Owners manage own series subscriptions"
  ON public.series_subscriptions
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.notification_digest_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  digest_kind TEXT NOT NULL CHECK (digest_kind IN ('weekly_creator_stats', 'episode_drop_alert')),
  recipient_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('resend_live', 'dry_run_logged')),
  subject TEXT NOT NULL,
  metrics_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notification_digest_logs_created
  ON public.notification_digest_logs (created_at DESC);

ALTER TABLE public.notification_digest_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Recipients read own digest logs" ON public.notification_digest_logs;
CREATE POLICY "Recipients read own digest logs"
  ON public.notification_digest_logs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = recipient_user_id);
