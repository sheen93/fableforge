import {
  MAKER_LEVELS,
  clampMakerLevel,
  normalizeCreatorClassState,
  type MakerLevel,
} from '@/lib/constants/classes';
import type { Creator } from '@/lib/types/database.types';
import type {
  CanonBountyWithHost,
  GuildMilestoneItem,
  GuildProgressionSnapshot,
} from '@/lib/types/phase4-bounties-maker.types';

export interface ComputeGuildProgressionInput {
  creator: Partial<Creator> | null | undefined;
  seriesCount: number;
  episodeCount: number;
  showBibleCount: number;
  uscoVerifiedCount: number;
  totalEndorsements: number;
  bountySubmissionsCount: number;
  acceptedCanonCount: number;
  isCurator: boolean;
}

const LEVEL_XP_THRESHOLDS: Record<MakerLevel, number> = {
  1: 0,
  2: 100,
  3: 300,
  4: 700,
  5: 1500,
};

/**
 * Deterministically computes Guild XP, earned level, milestone checklist, and promotion eligibility
 * from authoritative server-side database counts.
 */
export function computeGuildProgression(
  input: ComputeGuildProgressionInput
): GuildProgressionSnapshot {
  const episodeXp = Math.max(0, input.episodeCount) * 25;
  const showBibleXp = Math.max(0, input.showBibleCount) * 50;
  const uscoXp = Math.max(0, input.uscoVerifiedCount) * 40;
  const submissionXp = Math.max(0, input.bountySubmissionsCount) * 35;
  const acceptedCanonXp = Math.max(0, input.acceptedCanonCount) * 120;
  const endorsementXp = Math.max(0, input.totalEndorsements) * 10;

  const totalXp =
    episodeXp + showBibleXp + uscoXp + submissionXp + acceptedCanonXp + endorsementXp;

  let earnedLevelFromXp: MakerLevel = 1;
  if (totalXp >= 100 || input.acceptedCanonCount >= 1) {
    earnedLevelFromXp = 2;
  }
  if (totalXp >= 300 && input.showBibleCount >= 2) {
    earnedLevelFromXp = 3;
  }
  if (totalXp >= 700 && input.uscoVerifiedCount >= 2) {
    earnedLevelFromXp = 4;
  }
  if (totalXp >= 1500 || input.isCurator) {
    earnedLevelFromXp = 5;
  }

  const normalized = normalizeCreatorClassState(input.creator);
  const storedLevel: MakerLevel =
    normalized.profile_class === 'maker' ? normalized.maker_level : 1;

  // Curators always appoint Lv. 5 authority, and Curator-granted higher levels are preserved.
  // Non-curators self-advance up to Lv. 4 Auteur; Lv. 5 Master requires Curator appointment.
  const effectiveLevel = clampMakerLevel(
    input.isCurator
      ? Math.max(storedLevel, 5)
      : Math.max(storedLevel, Math.min(4, earnedLevelFromXp))
  );

  // Auto self-claim upgrades are capped at Lv. 4 (Lv. 5 Master is Curator-appointed).
  const autoClaimCapLevel = clampMakerLevel(Math.min(4, earnedLevelFromXp));
  const eligibleForAutoLevelUp =
    !input.isCurator &&
    normalized.profile_class !== 'patron' &&
    (normalized.profile_class !== 'maker'
      ? autoClaimCapLevel >= 2
      : autoClaimCapLevel > storedLevel ||
        (autoClaimCapLevel >= 2 && !normalized.maker_badge_active));

  const currentLevel = effectiveLevel;
  const nextLevel: MakerLevel | null =
    currentLevel < 5 ? ((currentLevel + 1) as MakerLevel) : null;
  const currentLevelMinXp = LEVEL_XP_THRESHOLDS[currentLevel];
  const nextLevelMinXp = nextLevel ? LEVEL_XP_THRESHOLDS[nextLevel] : null;

  let progressPercent = 100;
  if (nextLevelMinXp !== null) {
    const span = Math.max(1, nextLevelMinXp - currentLevelMinXp);
    const ratio = (totalXp - currentLevelMinXp) / span;
    progressPercent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  }

  const showBibleCount = Math.max(0, input.showBibleCount);
  const uscoVerifiedCount = Math.max(0, input.uscoVerifiedCount);
  const missingSecondaryGates: string[] = [];
  if (currentLevel < 3 && totalXp >= 300 && showBibleCount < 2) {
    missingSecondaryGates.push(`Publish 2 Show Bibles (${showBibleCount}/2)`);
  }
  if (currentLevel < 4 && totalXp >= 700 && uscoVerifiedCount < 2) {
    missingSecondaryGates.push(
      `Complete 2 USCO Provenance Dossiers (${uscoVerifiedCount}/2)`
    );
  }

  const isCuratorAppointedOnly =
    !input.isCurator && (nextLevel === 5 || (earnedLevelFromXp >= 5 && storedLevel < 5));

  const milestones: GuildMilestoneItem[] = [
    {
      id: 'first-episode',
      label: 'Publish at least 1 external episode in Forge',
      completed: input.episodeCount >= 1,
      xpValue: 25,
      xpLabel: '+25 XP / ep',
      isBonusXp: true,
    },
    {
      id: 'bounty-canon',
      label: 'Complete an Open-Canon Bounty scene or earn 100 XP (Unlocks Lv. 2 Artisan Badge)',
      completed: input.acceptedCanonCount >= 1 || totalXp >= 100,
      xpValue: 120,
      xpLabel: '+120 XP / canon',
      isBonusXp: true,
    },
    {
      id: 'two-bibles',
      label: 'Author 2 Show Bibles & reach 300 XP (Unlocks Lv. 3 Director)',
      completed: showBibleCount >= 2 && totalXp >= 300,
      xpValue: 0,
      xpLabel: 'Gate: 300 XP + 2 Bibles',
      isBonusXp: false,
    },
    {
      id: 'two-usco',
      label: 'Verify 2 USCO SHA-256 dossiers & reach 700 XP (Unlocks Lv. 4 Auteur & Bounty Hosting)',
      completed: uscoVerifiedCount >= 2 && totalXp >= 700,
      xpValue: 0,
      xpLabel: 'Gate: 700 XP + 2 USCO',
      isBonusXp: false,
    },
  ];

  const canHostCanonBounties =
    input.isCurator ||
    (normalized.profile_class === 'maker' &&
      normalized.maker_badge_active &&
      effectiveLevel >= 4);

  return {
    totalXp,
    breakdown: {
      episodeXp,
      showBibleXp,
      uscoXp,
      submissionXp,
      acceptedCanonXp,
      endorsementXp,
    },
    currentLevel,
    currentTitle: MAKER_LEVELS[currentLevel].title,
    earnedLevelFromXp,
    nextLevel,
    nextLevelTitle: nextLevel ? MAKER_LEVELS[nextLevel].title : null,
    currentLevelMinXp,
    nextLevelMinXp,
    progressPercent,
    milestones,
    canHostCanonBounties,
    eligibleForAutoLevelUp,
    showBibleCount,
    uscoVerifiedCount,
    missingSecondaryGates,
    isCuratorAppointedOnly,
  };
}

export const FALLBACK_SHOWCASE_BOUNTIES: CanonBountyWithHost[] = [
  {
    id: '00000000-0000-4000-a000-000000000401',
    slug: 'sector-9-interrogation-vignette',
    host_creator_id: '11111111-1111-1111-1111-111111111111',
    series_id: null,
    title: 'Sector 9: Lost Tape Vignette (Anamorphic B-Side)',
    prompt_brief:
      'Direct a 45–75 second cold-open side vignette set inside New Kowloon Sector 9 at 03:15 AM. Show a rain-soaked magnetic reel courier handing Archivist Kaelen an unwatermarked memory cassette before Civic Watch drones sweep the alley.',
    world_rules_markdown:
      '- Preserve tungsten sodium-vapor lighting against cool wet slate rain.\n- Memory cassettes must look physically worn, anodized steel with handwritten tape labels.\n- Zero holographic neon HUD clutter inside analog playback frames.',
    locked_character_seeds: [
      {
        name: 'Archivist Kaelen',
        seed: '384920194',
        sref_code: '--sref 4920194',
        style_notes: 'Long charcoal trench, brass loupe over left eye, fatigued analog archivist.',
      },
      {
        name: 'Reel Courier Unit 04',
        seed: '771940281',
        sref_code: '--sref 4920194',
        style_notes: 'Clear rain poncho over canvas satchel, damp tungsten rim light.',
      },
    ],
    required_aspect_ratio: '2.35:1',
    genre_tag: 'Cyberpunk',
    target_duration_seconds: 60,
    xp_reward: 120,
    grants_artisan_badge: true,
    status: 'open',
    deadline_at: null,
    created_at: '2026-12-18T00:00:00.000Z',
    hostCreator: {
      id: '11111111-1111-1111-1111-111111111111',
      handle: 'neon_auteur',
      display_name: 'Kaelen Voss',
      bio: 'Director of Chronicles of Synthetica & Sector 9 Archival Anthologies.',
      avatar_url: null,
      tier: 'founding_15',
      is_claimed: true,
      profile_class: 'maker',
      maker_level: 5,
      maker_badge_active: true,
      studio_bridge_eligible: true,
    },
    parentSeries: {
      id: '22222222-2222-2222-2222-222222222222',
      slug: 'chronicles-of-synthetica',
      title: 'Chronicles of Synthetica',
      format_type: 'serialized',
      primary_aspect_ratio: 'mixed',
      cover_poster_url: null,
    },
    submissionCount: 0,
    acceptedCount: 0,
    isFallbackShowcase: true,
  },
  {
    id: '00000000-0000-4000-a000-000000000402',
    slug: 'orbital-archive-micro-doc',
    host_creator_id: '11111111-1111-1111-1111-111111111111',
    series_id: null,
    title: 'Orbital Archive 2084: Non-Fiction Field Dossier',
    prompt_brief:
      'Produce a 60–90 second faux-documentary explainer narrating how analog magnetic vaults outlasted neural cloud storage after the Solar Flare of 2076. Pair archival spacecraft diagrams with grounded macro hardware realism.',
    world_rules_markdown:
      '- Calm, authoritative documentary voiceover cadence with restrained ambient score.\n- Include clear on-screen archival date lower-thirds using clean sans typography.\n- All external footage embeds must respect 16:9 widescreen framing.',
    locked_character_seeds: [
      {
        name: 'Dr. Mara Vance (Archivist Narrator)',
        seed: '918273645',
        sref_code: '--sref 8821044',
        style_notes:
          '16mm archival documentary interview lighting, brushed aluminum vault racks behind subject.',
      },
    ],
    required_aspect_ratio: '16:9',
    genre_tag: 'Documentary',
    target_duration_seconds: 75,
    xp_reward: 120,
    grants_artisan_badge: true,
    status: 'open',
    deadline_at: null,
    created_at: '2026-12-18T00:00:00.000Z',
    hostCreator: {
      id: '11111111-1111-1111-1111-111111111111',
      handle: 'neon_auteur',
      display_name: 'Kaelen Voss',
      bio: 'Director of Chronicles of Synthetica & Sector 9 Archival Anthologies.',
      avatar_url: null,
      tier: 'founding_15',
      is_claimed: true,
      profile_class: 'maker',
      maker_level: 5,
      maker_badge_active: true,
      studio_bridge_eligible: true,
    },
    parentSeries: {
      id: '22222222-2222-2222-2222-222222222222',
      slug: 'chronicles-of-synthetica',
      title: 'Chronicles of Synthetica',
      format_type: 'serialized',
      primary_aspect_ratio: 'mixed',
      cover_poster_url: null,
    },
    submissionCount: 0,
    acceptedCount: 0,
    isFallbackShowcase: true,
  },
];

export const MIGRATION_0004_SQL = `-- 0004_maker_hub_and_canon_bounties.sql
-- Additive, idempotent migration for Maker AI Toolkit Hub & Open-Canon Bounties
CREATE TABLE IF NOT EXISTS public.maker_toolkit_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  creator_id UUID REFERENCES public.creators(id) ON DELETE SET NULL,
  tool_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('video_model', 'image_model', 'audio_voice', 'editing_nle', 'lora_checkpoint', 'prompt_preset')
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
  ON public.maker_toolkit_items FOR SELECT USING (is_pinned = TRUE);

DROP POLICY IF EXISTS "maker_toolkit_owner_all" ON public.maker_toolkit_items;
CREATE POLICY "maker_toolkit_owner_all"
  ON public.maker_toolkit_items FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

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
  target_duration_seconds INT NOT NULL DEFAULT 60 CHECK (target_duration_seconds BETWEEN 10 AND 600),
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
  ON public.canon_bounties FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "canon_bounties_host_insert" ON public.canon_bounties;
CREATE POLICY "canon_bounties_host_insert"
  ON public.canon_bounties FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.creators c WHERE c.id = host_creator_id AND c.auth_user_id = auth.uid()));

DROP POLICY IF EXISTS "canon_bounties_host_update" ON public.canon_bounties;
CREATE POLICY "canon_bounties_host_update"
  ON public.canon_bounties FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.creators c WHERE c.id = host_creator_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.creators c WHERE c.id = host_creator_id AND c.auth_user_id = auth.uid()));

DROP POLICY IF EXISTS "canon_bounties_host_delete" ON public.canon_bounties;
CREATE POLICY "canon_bounties_host_delete"
  ON public.canon_bounties FOR DELETE
  USING (EXISTS (SELECT 1 FROM public.creators c WHERE c.id = host_creator_id AND c.auth_user_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.canon_bounty_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bounty_id UUID NOT NULL REFERENCES public.canon_bounties(id) ON DELETE CASCADE,
  submitter_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  submitter_creator_id UUID NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  director_notes TEXT NOT NULL DEFAULT '',
  video_provider TEXT NOT NULL CHECK (video_provider IN ('youtube', 'vimeo', 'bunny_stream')),
  video_external_id TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')),
  duration_seconds INT NOT NULL DEFAULT 60,
  tools_used TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'shortlisted', 'accepted_canon', 'archived')),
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
  ON public.canon_bounty_submissions FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "canon_bounty_subs_submitter_insert" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_submitter_insert"
  ON public.canon_bounty_submissions FOR INSERT WITH CHECK (auth.uid() = submitter_user_id);

DROP POLICY IF EXISTS "canon_bounty_subs_submitter_update" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_submitter_update"
  ON public.canon_bounty_submissions FOR UPDATE
  USING (auth.uid() = submitter_user_id AND status = 'submitted')
  WITH CHECK (auth.uid() = submitter_user_id AND status = 'submitted');

DROP POLICY IF EXISTS "canon_bounty_subs_submitter_delete" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_submitter_delete"
  ON public.canon_bounty_submissions FOR DELETE
  USING (auth.uid() = submitter_user_id AND status = 'submitted');

DROP POLICY IF EXISTS "canon_bounty_subs_host_review" ON public.canon_bounty_submissions;
CREATE POLICY "canon_bounty_subs_host_review"
  ON public.canon_bounty_submissions FOR UPDATE
  USING (EXISTS (SELECT 1 FROM public.canon_bounties b JOIN public.creators c ON c.id = b.host_creator_id WHERE b.id = bounty_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.canon_bounties b JOIN public.creators c ON c.id = b.host_creator_id WHERE b.id = bounty_id AND c.auth_user_id = auth.uid()));

DO $$
DECLARE
  v_host_id UUID;
  v_series_id UUID;
BEGIN
  SELECT id INTO v_host_id FROM public.creators WHERE handle = 'neon_auteur' LIMIT 1;
  IF v_host_id IS NULL THEN SELECT id INTO v_host_id FROM public.creators ORDER BY created_at ASC LIMIT 1; END IF;
  SELECT id INTO v_series_id FROM public.series WHERE slug = 'chronicles-of-synthetica' LIMIT 1;
  IF v_host_id IS NOT NULL THEN
    INSERT INTO public.canon_bounties (
      slug, host_creator_id, series_id, title, prompt_brief, world_rules_markdown,
      locked_character_seeds, required_aspect_ratio, genre_tag, target_duration_seconds,
      xp_reward, grants_artisan_badge, status
    )
    VALUES
      (
        'sector-9-interrogation-vignette', v_host_id, v_series_id,
        'Sector 9: Lost Tape Vignette (Anamorphic B-Side)',
        'Direct a 45–75 second cold-open side vignette set inside New Kowloon Sector 9 at 03:15 AM. Show a rain-soaked magnetic reel courier handing Archivist Kaelen an unwatermarked memory cassette before Civic Watch drones sweep the alley.',
        E'- Preserve tungsten sodium-vapor lighting against cool wet slate rain.\n- Memory cassettes must look physically worn, anodized steel with handwritten tape labels.\n- Zero holographic neon HUD clutter inside analog playback frames.',
        '[{"name":"Archivist Kaelen","seed":"384920194","sref_code":"--sref 4920194","style_notes":"Long charcoal trench, brass loupe over left eye, fatigued analog archivist."},{"name":"Reel Courier Unit 04","seed":"771940281","sref_code":"--sref 4920194","style_notes":"Clear rain poncho over canvas satchel, damp tungsten rim light."}]'::jsonb,
        '2.35:1', 'Cyberpunk', 60, 150, TRUE, 'open'
      ),
      (
        'orbital-archive-micro-doc', v_host_id, v_series_id,
        'Orbital Archive 2084: Non-Fiction Field Dossier',
        'Produce a 60–90 second faux-documentary explainer narrating how analog magnetic vaults outlasted neural cloud storage after the Solar Flare of 2076. Pair archival spacecraft diagrams with grounded macro hardware realism.',
        E'- Calm, authoritative documentary voiceover cadence with restrained ambient score.\n- Include clear on-screen archival date lower-thirds using clean sans typography.\n- All external footage embeds must respect 16:9 widescreen framing.',
        '[{"name":"Dr. Mara Vance (Archivist Narrator)","seed":"918273645","sref_code":"--sref 8821044","style_notes":"16mm archival documentary interview lighting, brushed aluminum vault racks behind subject."}]'::jsonb,
        '16:9', 'Documentary', 75, 140, TRUE, 'open'
      )
    ON CONFLICT (slug) DO NOTHING;
  END IF;
END $$;`;
