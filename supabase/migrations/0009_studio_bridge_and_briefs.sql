-- 0009_studio_bridge_and_briefs.sql
-- Additive, idempotent migration for Phase 9:
-- The "Clearance-First" Studio Bridge — Verified AI Director Hiring Roster & Agency Project Briefs.
-- Safe: preserves migrations 0001 through 0008 untouched.

CREATE TABLE IF NOT EXISTS public.studio_roster_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id UUID NOT NULL UNIQUE REFERENCES public.creators(id) ON DELETE CASCADE,
  headline TEXT NOT NULL DEFAULT '',
  availability_status TEXT NOT NULL DEFAULT 'open_for_briefs'
    CHECK (availability_status IN ('open_for_briefs', 'limited_availability', 'booked', 'hidden')),
  day_rate_min_usd INT
    CHECK (day_rate_min_usd IS NULL OR (day_rate_min_usd >= 100 AND day_rate_min_usd <= 50000)),
  project_min_budget_usd INT NOT NULL DEFAULT 1500
    CHECK (project_min_budget_usd >= 250 AND project_min_budget_usd <= 500000),
  turnaround_window TEXT NOT NULL DEFAULT '5_to_10_days'
    CHECK (turnaround_window IN ('48_to_72_hours', '5_to_10_days', '2_to_4_weeks', 'custom_retainer')),
  commercial_specialties TEXT[] NOT NULL DEFAULT '{}',
  verified_tool_stack TEXT[] NOT NULL DEFAULT '{}',
  flagship_series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  reel_episode_id UUID REFERENCES public.episodes(id) ON DELETE SET NULL,
  location_timezone TEXT NOT NULL DEFAULT 'Remote · Global',
  deliverable_formats TEXT[] NOT NULL DEFAULT ARRAY['16:9', '9:16', '2.35:1'],
  offers_nle_stems BOOLEAN NOT NULL DEFAULT TRUE,
  likeness_ip_clean_attested BOOLEAN NOT NULL DEFAULT TRUE,
  eu_ai_act_art50_ready BOOLEAN NOT NULL DEFAULT TRUE,
  pitch_bio_markdown TEXT NOT NULL DEFAULT '',
  notable_credits TEXT[] NOT NULL DEFAULT '{}',
  is_listed BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_studio_roster_listed_avail
  ON public.studio_roster_profiles (is_listed, availability_status, project_min_budget_usd);

ALTER TABLE public.studio_roster_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read listed eligible studio roster profiles" ON public.studio_roster_profiles;
CREATE POLICY "Public read listed eligible studio roster profiles"
  ON public.studio_roster_profiles
  FOR SELECT
  USING (
    is_listed = true
    AND availability_status <> 'hidden'
    AND EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_roster_profiles.creator_id
        AND (
          c.studio_bridge_eligible = true
          OR (c.profile_class = 'maker' AND c.maker_badge_active = true AND c.maker_level >= 4)
        )
    )
  );

DROP POLICY IF EXISTS "Eligible owners manage own studio roster profile" ON public.studio_roster_profiles;
CREATE POLICY "Eligible owners manage own studio roster profile"
  ON public.studio_roster_profiles
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_roster_profiles.creator_id
        AND c.auth_user_id = auth.uid()
        AND (
          c.studio_bridge_eligible = true
          OR (c.profile_class = 'maker' AND c.maker_badge_active = true AND c.maker_level >= 4)
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_roster_profiles.creator_id
        AND c.auth_user_id = auth.uid()
        AND (
          c.studio_bridge_eligible = true
          OR (c.profile_class = 'maker' AND c.maker_badge_active = true AND c.maker_level >= 4)
        )
    )
  );

CREATE TABLE IF NOT EXISTS public.studio_project_briefs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  target_creator_id UUID REFERENCES public.creators(id) ON DELETE SET NULL,
  submitter_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  company_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  work_email TEXT NOT NULL,
  company_website TEXT,
  project_title TEXT NOT NULL,
  project_category TEXT NOT NULL DEFAULT 'spec-ad-commercial',
  brief_summary TEXT NOT NULL,
  deliverables_spec TEXT NOT NULL DEFAULT '',
  preferred_tools TEXT[] NOT NULL DEFAULT '{}',
  budget_band TEXT NOT NULL DEFAULT '2500_to_5000'
    CHECK (budget_band IN ('1000_to_2500', '2500_to_5000', '5000_to_15000', '15000_plus', 'retainer_tbd')),
  timeline_window TEXT NOT NULL DEFAULT '2_weeks'
    CHECK (timeline_window IN ('rush_72h', '1_week', '2_weeks', '1_month_plus', 'flexible')),
  requires_usco_dossier BOOLEAN NOT NULL DEFAULT TRUE,
  requires_eu_art50_manifest BOOLEAN NOT NULL DEFAULT TRUE,
  requires_nle_otio_stems BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending_curator'
    CHECK (status IN ('pending_curator', 'dispatched_to_maker', 'open_guild_board', 'in_discussion', 'awarded', 'declined', 'spam_archived')),
  curator_triage_notes TEXT,
  maker_response_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_studio_briefs_status_created
  ON public.studio_project_briefs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_studio_briefs_target_status_created
  ON public.studio_project_briefs (target_creator_id, status, created_at DESC);

ALTER TABLE public.studio_project_briefs ENABLE ROW LEVEL SECURITY;

-- Strict anti-scraping privacy: NO anonymous public SELECT policy on studio_project_briefs.
DROP POLICY IF EXISTS "Submitters and dispatched makers read own briefs" ON public.studio_project_briefs;
CREATE POLICY "Submitters and dispatched makers read own briefs"
  ON public.studio_project_briefs
  FOR SELECT
  TO authenticated
  USING (
    submitter_user_id = auth.uid()
    OR (
      status IN ('dispatched_to_maker', 'in_discussion', 'awarded')
      AND EXISTS (
        SELECT 1
        FROM public.creators c
        WHERE c.id = studio_project_briefs.target_creator_id
          AND c.auth_user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "Dispatched makers respond to assigned briefs" ON public.studio_project_briefs;
CREATE POLICY "Dispatched makers respond to assigned briefs"
  ON public.studio_project_briefs
  FOR UPDATE
  TO authenticated
  USING (
    status IN ('dispatched_to_maker', 'in_discussion')
    AND EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_project_briefs.target_creator_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    status IN ('dispatched_to_maker', 'in_discussion')
    AND EXISTS (
      SELECT 1
      FROM public.creators c
      WHERE c.id = studio_project_briefs.target_creator_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- Seed starter showcase roster entry for @neon_auteur (idempotent).
UPDATE public.creators
SET studio_bridge_eligible = TRUE
WHERE handle = 'neon_auteur';

INSERT INTO public.studio_roster_profiles (
  creator_id,
  headline,
  availability_status,
  day_rate_min_usd,
  project_min_budget_usd,
  turnaround_window,
  commercial_specialties,
  verified_tool_stack,
  flagship_series_id,
  reel_episode_id,
  location_timezone,
  deliverable_formats,
  offers_nle_stems,
  likeness_ip_clean_attested,
  eu_ai_act_art50_ready,
  pitch_bio_markdown,
  notable_credits,
  is_listed
)
SELECT
  c.id,
  'Commercial Neo-Noir & Spec Brand Films · USCO Dossiers & Resolve Stems',
  'open_for_briefs',
  1400,
  4500,
  '5_to_10_days',
  ARRAY['Spec Ad & Commercial', 'Sci-Fi', 'Cyberpunk', 'Documentary'],
  ARRAY['Kling', 'Veo / Flow', 'Runway', 'ComfyUI', 'ElevenLabs', 'DaVinci Resolve'],
  s.id,
  e.id,
  'Remote · EST / Global',
  ARRAY['16:9', '9:16', '2.35:1'],
  TRUE,
  TRUE,
  TRUE,
  'Independent director specializing in continuity-locked narrative spec spots, architectural world films, and broadcast-ready AI/live-action hybrids. Every commercial delivery ships with a SHA-256 Show Bible dossier, EU AI Act Article 50 disclosure manifest, and OpenTimelineIO / DaVinci Resolve edit stems.',
  ARRAY['Chronicles of Synthetica (S1 Flagship)', 'FableForge Founding Auteur Showcase'],
  TRUE
FROM public.creators c
LEFT JOIN LATERAL (
  SELECT id
  FROM public.series
  WHERE creator_id = c.id AND slug = 'chronicles-of-synthetica'
  LIMIT 1
) s ON TRUE
LEFT JOIN LATERAL (
  SELECT id
  FROM public.episodes
  WHERE series_id = s.id
  ORDER BY season_number ASC, episode_number ASC
  LIMIT 1
) e ON TRUE
WHERE c.handle = 'neon_auteur'
ON CONFLICT (creator_id) DO NOTHING;
