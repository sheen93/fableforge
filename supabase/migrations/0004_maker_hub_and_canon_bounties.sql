-- 0004_maker_hub_and_canon_bounties.sql
-- Additive, idempotent migration for:
--   1. Personal AI Toolkit Hub (`public.maker_toolkit_items`)
--   2. Open-Canon Bounties (`public.canon_bounties` & `public.canon_bounty_submissions`)
--   3. Starter bounties tied to @neon_auteur / Chronicles of Synthetica
-- Safe & idempotent: preserves 0001, 0002, and 0003 untouched.

-- 1. PERSONAL MAKER AI TOOLKIT & PRESETS
CREATE TABLE IF NOT EXISTS public.maker_toolkit_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  creator_id UUID REFERENCES public.creators(id) ON DELETE SET NULL,
  tool_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'video_model',
      'image_model',
      'audio_voice',
      'editing_nle',
      'lora_checkpoint',
      'prompt_preset'
    )
  ),
  tool_slug TEXT,
  external_url TEXT,
  preset_notes TEXT,
  is_pinned BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_maker_toolkit_user_created
  ON public.maker_toolkit_items (user_id, created_at DESC);

ALTER TABLE public.maker_toolkit_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "maker_toolkit_public_read_pinned" ON public.maker_toolkit_items;
CREATE POLICY "maker_toolkit_public_read_pinned"
  ON public.maker_toolkit_items
  FOR SELECT
  USING (is_pinned = TRUE);

DROP POLICY IF EXISTS "maker_toolkit_owner_all" ON public.maker_toolkit_items;
CREATE POLICY "maker_toolkit_owner_all"
  ON public.maker_toolkit_items
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 2. OPEN-CANON BOUNTIES
CREATE TABLE IF NOT EXISTS public.canon_bounties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,90}$'),
  host_creator_id UUID NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  prompt_brief TEXT NOT NULL,
  world_rules_markdown TEXT NOT NULL DEFAULT '',
  locked_character_seeds JSONB NOT NULL DEFAULT '[]'::jsonb,
  required_aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (
    required_aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1', 'mixed')
  ),
  genre_tag TEXT NOT NULL DEFAULT 'sci-fi',
  target_duration_seconds INT NOT NULL DEFAULT 60 CHECK (
    target_duration_seconds BETWEEN 10 AND 600
  ),
  xp_reward INT NOT NULL DEFAULT 120 CHECK (xp_reward BETWEEN 25 AND 1000),
  grants_artisan_badge BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'judging', 'closed')),
  deadline_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_canon_bounties_status_created
  ON public.canon_bounties (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_canon_bounties_host_creator
  ON public.canon_bounties (host_creator_id);

ALTER TABLE public.canon_bounties ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "canon_bounties_public_read" ON public.canon_bounties;
CREATE POLICY "canon_bounties_public_read"
  ON public.canon_bounties
  FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "canon_bounties_host_insert" ON public.canon_bounties;
CREATE POLICY "canon_bounties_host_insert"
  ON public.canon_bounties
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = host_creator_id
        AND c.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "canon_bounties_host_update" ON public.canon_bounties;
CREATE POLICY "canon_bounties_host_update"
  ON public.canon_bounties
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = host_creator_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = host_creator_id
        AND c.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "canon_bounties_host_delete" ON public.canon_bounties;
CREATE POLICY "canon_bounties_host_delete"
  ON public.canon_bounties
  FOR DELETE
  USING (
    EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = host_creator_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- 3. OPEN-CANON BOUNTY SUBMISSIONS ($0/mo external embed URLs only)
CREATE TABLE IF NOT EXISTS public.canon_bounty_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bounty_id UUID NOT NULL REFERENCES public.canon_bounties(id) ON DELETE CASCADE,
  submitter_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  submitter_creator_id UUID NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  director_notes TEXT NOT NULL DEFAULT '',
  video_provider TEXT NOT NULL CHECK (video_provider IN ('youtube', 'vimeo', 'bunny_stream')),
  video_external_id TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (
    aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')
  ),
  duration_seconds INT NOT NULL DEFAULT 60,
  tools_used TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (
    status IN ('submitted', 'shortlisted', 'accepted_canon', 'archived')
  ),
  feedback_notes TEXT,
  promoted_episode_id UUID REFERENCES public.episodes(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(bounty_id, submitter_user_id)
);

CREATE INDEX IF NOT EXISTS idx_canon_bounty_subs_bounty_status
  ON public.canon_bounty_submissions (bounty_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_canon_bounty_subs_submitter
  ON public.canon_bounty_submissions (submitter_user_id);

ALTER TABLE public.canon_bounty_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "canon_bounty_subs_public_read" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_public_read"
  ON public.canon_bounty_submissions
  FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "canon_bounty_subs_submitter_insert" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_submitter_insert"
  ON public.canon_bounty_submissions
  FOR INSERT
  WITH CHECK (auth.uid() = submitter_user_id);

DROP POLICY IF EXISTS "canon_bounty_subs_submitter_update" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_submitter_update"
  ON public.canon_bounty_submissions
  FOR UPDATE
  USING (auth.uid() = submitter_user_id AND status = 'submitted')
  WITH CHECK (auth.uid() = submitter_user_id AND status = 'submitted');

DROP POLICY IF EXISTS "canon_bounty_subs_submitter_delete" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_submitter_delete"
  ON public.canon_bounty_submissions
  FOR DELETE
  USING (auth.uid() = submitter_user_id AND status = 'submitted');

DROP POLICY IF EXISTS "canon_bounty_subs_host_review" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_host_review"
  ON public.canon_bounty_submissions
  FOR UPDATE
  USING (
    EXISTS (
      SELECT 1
      FROM public.canon_bounties b
      JOIN public.creators c ON c.id = b.host_creator_id
      WHERE b.id = bounty_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.canon_bounties b
      JOIN public.creators c ON c.id = b.host_creator_id
      WHERE b.id = bounty_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- 4. STARTER OPEN-CANON BOUNTIES (Idempotent seed linked to @neon_auteur / Chronicles of Synthetica)
DO $$
DECLARE
  v_host_id UUID;
  v_series_id UUID;
BEGIN
  SELECT id INTO v_host_id
  FROM public.creators
  WHERE handle = 'neon_auteur'
  LIMIT 1;

  IF v_host_id IS NULL THEN
    SELECT id INTO v_host_id
    FROM public.creators
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;

  SELECT id INTO v_series_id
  FROM public.series
  WHERE slug = 'chronicles-of-synthetica'
  LIMIT 1;

  IF v_host_id IS NOT NULL THEN
    INSERT INTO public.canon_bounties (
      slug,
      host_creator_id,
      series_id,
      title,
      prompt_brief,
      world_rules_markdown,
      locked_character_seeds,
      required_aspect_ratio,
      genre_tag,
      target_duration_seconds,
      xp_reward,
      grants_artisan_badge,
      status
    )
    VALUES
      (
        'sector-9-interrogation-vignette',
        v_host_id,
        v_series_id,
        'Sector 9: Lost Tape Vignette (Anamorphic B-Side)',
        'Direct a 45–75 second cold-open side vignette set inside New Kowloon Sector 9 at 03:15 AM. Show a rain-soaked magnetic reel courier handing Archivist Kaelen an unwatermarked memory cassette before Civic Watch drones sweep the alley.',
        E'- Preserve tungsten sodium-vapor lighting against cool wet slate rain.\n- Memory cassettes must look physically worn, anodized steel with handwritten tape labels.\n- Zero holographic neon HUD clutter inside analog playback frames.',
        '[
          {"name":"Archivist Kaelen","seed":"384920194","sref_code":"--sref 4920194","style_notes":"Long charcoal trench, brass loupe over left eye, fatigued analog archivist."},
          {"name":"Reel Courier Unit 04","seed":"771940281","sref_code":"--sref 4920194","style_notes":"Clear rain poncho over canvas satchel, damp tungsten rim light."}
        ]'::jsonb,
        '2.35:1',
        'Cyberpunk',
        60,
        150,
        TRUE,
        'open'
      ),
      (
        'orbital-archive-micro-doc',
        v_host_id,
        v_series_id,
        'Orbital Archive 2084: Non-Fiction Field Dossier',
        'Produce a 60–90 second faux-documentary explainer narrating how analog magnetic vaults outlasted neural cloud storage after the Solar Flare of 2076. Pair archival spacecraft diagrams with grounded macro hardware realism.',
        E'- Calm, authoritative documentary voiceover cadence with restrained ambient score.\n- Include clear on-screen archival date lower-thirds using clean sans typography.\n- All external footage embeds must respect 16:9 widescreen framing.',
        '[
          {"name":"Dr. Mara Vance (Archivist Narrator)","seed":"918273645","sref_code":"--sref 8821044","style_notes":"16mm archival documentary interview lighting, brushed aluminum vault racks behind subject."}
        ]'::jsonb,
        '16:9',
        'Documentary',
        75,
        140,
        TRUE,
        'open'
      )
    ON CONFLICT (slug) DO NOTHING;
  END IF;
END $$;
