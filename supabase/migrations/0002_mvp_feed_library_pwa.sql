-- Additive MVP Migration: Self-Serve Creator RLS, Saved Library, Watch Progress & 1-10 Ratings
-- Safe & idempotent: preserves all 0001_initial_schema.sql tables and seed data.

-- 1. SELF-SERVE CREATOR ACTIVATION & FULL CRUD RLS
DROP POLICY IF EXISTS "Creators insert own profile" ON public.creators;
CREATE POLICY "Creators insert own profile" ON public.creators
  FOR INSERT
  WITH CHECK (auth.uid() = auth_user_id);

DROP POLICY IF EXISTS "Creators manage own series" ON public.series;
CREATE POLICY "Creators manage own series" ON public.series
  FOR ALL
  USING (
    creator_id IN (SELECT id FROM public.creators WHERE auth_user_id = auth.uid())
  )
  WITH CHECK (
    creator_id IN (SELECT id FROM public.creators WHERE auth_user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Creators manage own episodes" ON public.episodes;
CREATE POLICY "Creators manage own episodes" ON public.episodes
  FOR ALL
  USING (
    series_id IN (
      SELECT s.id FROM public.series s
      JOIN public.creators c ON s.creator_id = c.id
      WHERE c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    series_id IN (
      SELECT s.id FROM public.series s
      JOIN public.creators c ON s.creator_id = c.id
      WHERE c.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Creators manage own show_bibles" ON public.show_bibles;
CREATE POLICY "Creators manage own show_bibles" ON public.show_bibles
  FOR ALL
  USING (
    series_id IN (
      SELECT s.id FROM public.series s
      JOIN public.creators c ON s.creator_id = c.id
      WHERE c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    series_id IN (
      SELECT s.id FROM public.series s
      JOIN public.creators c ON s.creator_id = c.id
      WHERE c.auth_user_id = auth.uid()
    )
  );

-- 2. SAVED LIBRARY & CREATOR SUBSCRIPTIONS
CREATE TABLE IF NOT EXISTS public.user_library_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE CASCADE,
  followed_creator_id UUID REFERENCES public.creators(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (series_id IS NOT NULL AND followed_creator_id IS NULL)
    OR (series_id IS NULL AND followed_creator_id IS NOT NULL)
  ),
  UNIQUE (user_id, series_id),
  UNIQUE (user_id, followed_creator_id)
);

CREATE INDEX IF NOT EXISTS idx_user_library_items_user_created
  ON public.user_library_items(user_id, created_at DESC);

ALTER TABLE public.user_library_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own library items" ON public.user_library_items;
CREATE POLICY "Users manage own library items" ON public.user_library_items
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. NETFLIX-STYLE CONTINUE WATCHING PROGRESS
CREATE TABLE IF NOT EXISTS public.watch_progress (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_id UUID NOT NULL REFERENCES public.episodes(id) ON DELETE CASCADE,
  last_position_seconds INTEGER NOT NULL DEFAULT 0 CHECK (last_position_seconds >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, series_id)
);

CREATE INDEX IF NOT EXISTS idx_watch_progress_user_updated
  ON public.watch_progress(user_id, updated_at DESC);

ALTER TABLE public.watch_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own watch progress" ON public.watch_progress;
CREATE POLICY "Users manage own watch progress" ON public.watch_progress
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4. 1-10 STAR SERIES RATINGS
CREATE TABLE IF NOT EXISTS public.series_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, series_id)
);

CREATE INDEX IF NOT EXISTS idx_series_ratings_series
  ON public.series_ratings(series_id);

CREATE INDEX IF NOT EXISTS idx_series_ratings_user_created
  ON public.series_ratings(user_id, created_at DESC);

ALTER TABLE public.series_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read series ratings" ON public.series_ratings;
CREATE POLICY "Public read series ratings" ON public.series_ratings
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Users insert own ratings" ON public.series_ratings;
CREATE POLICY "Users insert own ratings" ON public.series_ratings
  FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own ratings" ON public.series_ratings;
CREATE POLICY "Users update own ratings" ON public.series_ratings
  FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own ratings" ON public.series_ratings;
CREATE POLICY "Users delete own ratings" ON public.series_ratings
  FOR DELETE
  USING (auth.uid() = user_id);
