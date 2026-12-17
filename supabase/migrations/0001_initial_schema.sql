CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. CREATORS TABLE (Public profile metadata; claim tokens isolated below)
CREATE TABLE IF NOT EXISTS public.creators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  handle TEXT UNIQUE NOT NULL CHECK (handle ~ '^[a-z0-9_]{2,32}$'),
  display_name TEXT NOT NULL,
  bio TEXT,
  avatar_url TEXT,
  x_handle TEXT,
  reddit_handle TEXT,
  youtube_channel_url TEXT,
  tier TEXT NOT NULL DEFAULT 'free' CHECK (tier IN ('free', 'founding_15', 'pro_auteur', 'studio')),
  custom_domain TEXT UNIQUE,
  lemon_squeezy_customer_id TEXT,
  tip_jar_url TEXT,
  affiliate_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. PRIVATE CREATOR CLAIM TOKENS (Blocks public enumeration of unclaimed tokens)
CREATE TABLE IF NOT EXISTS public.creator_claim_tokens (
  creator_id UUID PRIMARY KEY REFERENCES public.creators(id) ON DELETE CASCADE,
  claim_token UUID UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. SERIES & ANTHOLOGIES TABLE
CREATE TABLE IF NOT EXISTS public.series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  slug TEXT UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]{3,80}$'),
  title TEXT NOT NULL,
  logline TEXT NOT NULL,
  synopsis TEXT,
  format_type TEXT NOT NULL DEFAULT 'serialized' CHECK (format_type IN ('serialized', 'anthology', 'character_hub')),
  genre_tags TEXT[] NOT NULL DEFAULT '{}',
  primary_aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (primary_aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1', 'mixed')),
  cover_poster_url TEXT,
  hero_banner_url TEXT,
  usco_human_authorship_verified BOOLEAN NOT NULL DEFAULT FALSE,
  total_views INTEGER NOT NULL DEFAULT 0,
  endorsement_consistency INTEGER NOT NULL DEFAULT 0,
  endorsement_lore INTEGER NOT NULL DEFAULT 0,
  endorsement_sound INTEGER NOT NULL DEFAULT 0,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. EPISODES TABLE
CREATE TABLE IF NOT EXISTS public.episodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_number INTEGER NOT NULL CHECK (episode_number > 0),
  season_number INTEGER NOT NULL DEFAULT 1 CHECK (season_number > 0),
  title TEXT NOT NULL,
  summary TEXT,
  video_provider TEXT NOT NULL DEFAULT 'youtube' CHECK (video_provider IN ('youtube', 'bunny_stream', 'vimeo')),
  video_external_id TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')),
  duration_seconds INTEGER NOT NULL DEFAULT 60,
  thumbnail_url TEXT,
  ai_disclosure_label BOOLEAN NOT NULL DEFAULT TRUE,
  views_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(series_id, season_number, episode_number)
);

-- 5. SHOW BIBLES TABLE
CREATE TABLE IF NOT EXISTS public.show_bibles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_id UUID REFERENCES public.episodes(id) ON DELETE CASCADE,
  generation_stack JSONB NOT NULL DEFAULT '[]'::jsonb,
  character_sheets JSONB NOT NULL DEFAULT '[]'::jsonb,
  prompt_ledger JSONB NOT NULL DEFAULT '[]'::jsonb,
  world_lore_markdown TEXT,
  timeline_rules_markdown TEXT,
  human_authorship_log JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. WORKFLOW & ASSET PACKS TABLE
CREATE TABLE IF NOT EXISTS public.workflow_packs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  price_cents INTEGER NOT NULL DEFAULT 1200 CHECK (price_cents >= 0),
  lemon_squeezy_variant_id TEXT NOT NULL,
  lemon_squeezy_checkout_url TEXT NOT NULL,
  sales_count INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. AFFILIATE CLICK TELEMETRY
CREATE TABLE IF NOT EXISTS public.affiliate_clicks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  creator_id UUID REFERENCES public.creators(id) ON DELETE SET NULL,
  tool_slug TEXT NOT NULL,
  referrer_path TEXT,
  clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. VIEWER SAVED STACKS
CREATE TABLE IF NOT EXISTS public.viewer_saved_stacks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  viewer_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  viewer_email TEXT NOT NULL,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  show_bible_id UUID NOT NULL REFERENCES public.show_bibles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(viewer_email, show_bible_id)
);

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_series_slug ON public.series(slug);
CREATE INDEX IF NOT EXISTS idx_episodes_series_order ON public.episodes(series_id, season_number, episode_number);
CREATE INDEX IF NOT EXISTS idx_show_bibles_series ON public.show_bibles(series_id);
CREATE INDEX IF NOT EXISTS idx_claim_tokens_lookup ON public.creator_claim_tokens(claim_token);

-- ROW LEVEL SECURITY
ALTER TABLE public.creators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_claim_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.episodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.show_bibles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_packs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.viewer_saved_stacks ENABLE ROW LEVEL SECURITY;

-- IDEMPOTENT POLICIES
DROP POLICY IF EXISTS "Public read creators" ON public.creators;
CREATE POLICY "Public read creators" ON public.creators FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read published series" ON public.series;
CREATE POLICY "Public read published series" ON public.series FOR SELECT USING (is_published = true);

DROP POLICY IF EXISTS "Public read episodes" ON public.episodes;
CREATE POLICY "Public read episodes" ON public.episodes FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read show_bibles" ON public.show_bibles;
CREATE POLICY "Public read show_bibles" ON public.show_bibles FOR SELECT USING (true);

DROP POLICY IF EXISTS "Public read active packs" ON public.workflow_packs;
CREATE POLICY "Public read active packs" ON public.workflow_packs FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Public insert affiliate clicks" ON public.affiliate_clicks;
CREATE POLICY "Public insert affiliate clicks" ON public.affiliate_clicks FOR INSERT WITH CHECK (true);

DROP POLICY IF EXISTS "Creators update own profile" ON public.creators;
CREATE POLICY "Creators update own profile" ON public.creators
  FOR UPDATE USING (auth.uid() = auth_user_id) WITH CHECK (auth.uid() = auth_user_id);

DROP POLICY IF EXISTS "Creators manage own series" ON public.series;
CREATE POLICY "Creators manage own series" ON public.series
  FOR ALL USING (
    creator_id IN (SELECT id FROM public.creators WHERE auth_user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Creators manage own episodes" ON public.episodes;
CREATE POLICY "Creators manage own episodes" ON public.episodes
  FOR ALL USING (
    series_id IN (
      SELECT s.id FROM public.series s
      JOIN public.creators c ON s.creator_id = c.id
      WHERE c.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Creators manage own show_bibles" ON public.show_bibles;
CREATE POLICY "Creators manage own show_bibles" ON public.show_bibles
  FOR ALL USING (
    series_id IN (
      SELECT s.id FROM public.series s
      JOIN public.creators c ON s.creator_id = c.id
      WHERE c.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Creators read own affiliate clicks" ON public.affiliate_clicks;
CREATE POLICY "Creators read own affiliate clicks" ON public.affiliate_clicks
  FOR SELECT USING (
    creator_id IN (SELECT id FROM public.creators WHERE auth_user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Viewers manage own saved stacks" ON public.viewer_saved_stacks;
CREATE POLICY "Viewers manage own saved stacks" ON public.viewer_saved_stacks
  FOR ALL USING (auth.uid() = viewer_user_id);

-- STARTER SEED DATA
DO $$
DECLARE
  v_creator_id UUID := '11111111-1111-1111-1111-111111111111';
  v_series_id  UUID := '22222222-2222-2222-2222-222222222222';
  v_ep1_id     UUID := '33333333-3333-3333-3333-333333333331';
  v_ep2_id     UUID := '33333333-3333-3333-3333-333333333332';
BEGIN
  INSERT INTO public.creators (id, handle, display_name, bio, tier, is_claimed)
  VALUES (
    v_creator_id,
    'neon_auteur',
    'Kaelen Voss',
    'Synthetic cinematographer combining ComfyUI ControlNet passes with DaVinci Resolve optical compositing.',
    'founding_15',
    false
  ) ON CONFLICT (handle) DO NOTHING;

  INSERT INTO public.creator_claim_tokens (creator_id)
  VALUES (v_creator_id)
  ON CONFLICT (creator_id) DO NOTHING;

  INSERT INTO public.series (
    id, creator_id, slug, title, logline, synopsis, format_type,
    genre_tags, primary_aspect_ratio, usco_human_authorship_verified,
    endorsement_consistency, endorsement_lore, endorsement_sound, is_featured, is_published
  )
  VALUES (
    v_series_id,
    v_creator_id,
    'chronicles-of-synthetica',
    'Chronicles of Synthetica',
    'An archival investigator reconstructs illegal synthetic memories across shifting aspect ratios.',
    'Set in 2084 New Kowloon, an analog tape restorer uncovers a multi-generational conspiracy hidden inside corrupted neural reels.',
    'serialized',
    ARRAY['Cyberpunk', 'Neo-Noir', 'Hard Sci-Fi'],
    'mixed',
    true,
    42, 31, 27, true, true
  ) ON CONFLICT (slug) DO NOTHING;

  INSERT INTO public.episodes (
    id, series_id, season_number, episode_number, title, summary,
    video_provider, video_external_id, aspect_ratio, duration_seconds
  )
  VALUES
    (
      v_ep1_id, v_series_id, 1, 1,
      'Reel 01: Rain Over Sector 9',
      'Anamorphic 2.35:1 establishing chapter introducing Kaelen and the recovered neural cassette.',
      'youtube', 'eRsGyueVLvQ', '2.35:1', 888
    ),
    (
      v_ep2_id, v_series_id, 1, 2,
      'Reel 02: The 4:3 Interrogation Tape',
      'Recovered CRT archival footage shifts to 4:3 frame geometry as the first memory anomaly surfaces.',
      'youtube', 'aqz-KE-bpKQ', '4:3', 596
    )
  ON CONFLICT (series_id, season_number, episode_number) DO NOTHING;

  INSERT INTO public.show_bibles (
    id, series_id, episode_id, generation_stack, character_sheets,
    prompt_ledger, world_lore_markdown, timeline_rules_markdown, human_authorship_log
  )
  VALUES (
    '44444444-4444-4444-4444-444444444444',
    v_series_id,
    NULL,
    '[
      {"category": "Video Motion", "tool_slug": "kling-1-6", "tool_name": "Kling 1.6 Pro", "notes": "Elements character lock across 14 rain shots"},
      {"category": "Keyframes", "tool_slug": "midjourney", "tool_name": "Midjourney v7", "notes": "Anamorphic 35mm base keyframes with locked --sref"},
      {"category": "Voice & Foley", "tool_slug": "elevenlabs", "tool_name": "ElevenLabs STS", "notes": "Human actor dialogue converted via Speech-to-Speech"}
    ]'::jsonb,
    '[
      {"name": "Archivist Kaelen", "seed": "384920194", "sref_code": "--sref 4920194", "lora_url": "https://civitai.com", "turnaround_img": ""}
    ]'::jsonb,
    '[
      {"shot_timestamp": "00:14", "positive_prompt": "35mm anamorphic wide shot, rain-slicked neon alley, tungsten rim light, Kodachrome grain", "negative_prompt": "face morphing, plastic skin, oversaturated magenta", "sampler": "Euler a", "cfg": 6.5},
      {"shot_timestamp": "01:05", "positive_prompt": "Macro insert of corroded magnetic reel spinning inside brushed steel deck, shallow depth of field", "negative_prompt": "warped text, extra fingers, motion smear", "sampler": "DPM++ 2M Karras", "cfg": 7.0}
    ]'::jsonb,
    E'### Canon Rules of New Kowloon (2084)\n- Synthetic memories decay after 72 hours unless anchored to physical magnetic tape.\n- Civic Watch drones patrol above the 40th floor; street-level transit runs under perpetual acid drizzle.',
    E'- **2079:** Neural Reel Act criminalizes unwatermarked memory recording.\n- **2084 (Present):** Kaelen recovers Reel 01 in Sector 9.',
    '{
      "script_author": "100% Human Original Screenplay (Kaelen Voss, WGA Reg #992814)",
      "manual_inpainting_hours": 8.5,
      "nle_editor": "DaVinci Resolve Studio 19",
      "compositing_notes": "Manual multi-layer rotoscoping across 19 cuts, custom film halation LUT, and hand-keyframed HUD overlays.",
      "voice_provenance": "Live human vocal performance recorded on Shure SM7B, timbre-shifted via ElevenLabs Speech-to-Speech."
    }'::jsonb
  ) ON CONFLICT (id) DO NOTHING;
END $$;
