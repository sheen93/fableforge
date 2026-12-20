'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Award,
  BadgeCheck,
  BarChart3,
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Globe,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  Megaphone,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import {
  MAKER_LEVEL_NUMBERS,
  MAKER_LEVELS,
  MIGRATION_0003_SQL,
  PROFILE_CLASS_META,
  type MakerLevel,
  type ProfileClass,
} from '@/lib/constants/classes';
import {
  FALLBACK_SHOWCASE_BOUNTIES,
  MIGRATION_0004_SQL,
} from '@/lib/progression/guild-progression';
import { MIGRATION_0005_SQL } from '@/lib/forge/bible-compiler';
import { MIGRATION_0008_SQL } from '@/lib/forge/finishing-look-engine';
import { MIGRATION_0006_SQL } from '@/lib/forge/odin-continuity-auditor';
import { MIGRATION_0007_SQL } from '@/lib/xray/timeline-cue-engine';
import {
  BRIEF_STATUS_LABELS,
  BUDGET_BAND_LABELS,
  MIGRATION_0009_SQL,
  TIMELINE_WINDOW_LABELS,
} from '@/lib/studio-bridge/roster-compiler';
import { MIGRATION_0010_SQL } from '@/lib/community/reels-and-digest-engine';
import type { CreatorTier } from '@/lib/types/database.types';
import type { HookedDigestRunReport } from '@/lib/types/phase10-community-pilots-hooks.types';
import type {
  AdminCreatorRow,
  AdminDashboardSnapshot,
  AdminMintTokenResult,
  AdminSeriesPatchPayload,
  AdminSeriesPatchResponse,
  AdminSeriesRow,
  ApiErrorResponse,
} from '@/lib/types/phase1-admin-claim.types';
import type {
  CuratorManagedProfileRow,
  CuratorProfilesSnapshot,
  CuratorProfileUpdatePayload,
  CuratorProfileUpdateResponse,
  CuratorTelemetryToolRow,
} from '@/lib/types/phase3-class-curator.types';
import type {
  CuratorBriefTriagePayload,
  StudioBriefStatus,
  StudioProjectBrief,
} from '@/lib/types/phase9-studio-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';

interface AdminControlRoomProps {
  initialSnapshot: AdminDashboardSnapshot;
  profilesSnapshot?: CuratorProfilesSnapshot;
  telemetryTools?: CuratorTelemetryToolRow[];
  curatorEmail?: string;
  adminEmail?: string;
  schema0004Applied?: boolean;
  schema0005Applied?: boolean;
  schema0006Applied?: boolean;
  schema0007Applied?: boolean;
  schema0008Applied?: boolean;
  schema0009Applied?: boolean;
  schema0010Applied?: boolean;
  initialStudioBriefs?: StudioProjectBrief[];
  openBountiesCount?: number;
}

const OATHRING_STATUS_COPY: Record<StudioBriefStatus, string> = {
  pending_curator: 'Pending Review',
  dispatched_to_maker: 'Oathring Active',
  open_guild_board: 'Open Althing',
  in_discussion: 'In Discussion · Oathring',
  awarded: 'Oathring Awarded',
  declined: 'Declined',
  spam_archived: 'Archived',
};

type ActiveTab = 'queue' | 'people' | 'ledger' | 'briefs' | 'telemetry';
type BriefFilter =
  | 'all'
  | 'pending_curator'
  | 'dispatched_to_maker'
  | 'open_guild_board'
  | 'in_discussion'
  | 'awarded'
  | 'spam_archived';
type QueueFilter = 'all' | 'published' | 'drafts' | 'featured' | 'unclaimed';
type PeopleFilter =
  | 'all'
  | 'curator'
  | 'collector'
  | 'patron'
  | 'maker_badged'
  | 'apprentice'
  | 'studio_bridge';
type LedgerFilter = 'all' | 'unclaimed' | 'active_link' | 'expired' | 'claimed';
type ModerationField = keyof AdminSeriesPatchPayload;
type ClaimStatusKind = 'claimed' | 'active_link' | 'expired' | 'no_link';

interface ProfileDraftState {
  profileClass: ProfileClass;
  makerLevel: MakerLevel;
  makerBadgeActive: boolean;
  makerCriteriaExempt: boolean;
  studioBridgeEligible: boolean;
  tier: CreatorTier;
  curatorNotes: string;
}

interface BriefDraftState {
  targetCreatorId: string;
  triageNotes: string;
}

interface RowFeedback {
  kind: 'success' | 'error';
  message: string;
}

const DEFAULT_PROFILES_SNAPSHOT: CuratorProfilesSnapshot = {
  schema0003Applied: true,
  criteriaEnforced: false,
  totalAuthUsers: 0,
  profiles: [],
};

const TIER_LABELS: Record<CreatorTier, string> = {
  free: 'Free',
  founding_15: 'Founding 15',
  pro_auteur: 'Pro Auteur',
  studio: 'Studio',
};

const TIER_OPTIONS: CreatorTier[] = ['free', 'founding_15', 'pro_auteur', 'studio'];
const PROFILE_CLASSES: ProfileClass[] = ['collector', 'patron', 'maker'];

const FORMAT_LABELS: Record<AdminSeriesRow['format_type'], string> = {
  serialized: 'Serialized',
  anthology: 'Anthology',
  character_hub: 'Character Hub',
};

function getProfileRowKey(profile: CuratorManagedProfileRow): string {
  if (profile.authUserId) return `auth:${profile.authUserId}`;
  if (profile.creatorId) return `creator:${profile.creatorId}`;
  return `email:${profile.email ?? profile.displayName}`;
}

function buildDraftFromProfile(profile: CuratorManagedProfileRow): ProfileDraftState {
  return {
    profileClass: profile.profileClass,
    makerLevel: profile.makerLevel,
    makerBadgeActive: profile.makerBadgeActive,
    makerCriteriaExempt: profile.makerCriteriaExempt,
    studioBridgeEligible: profile.studioBridgeEligible,
    tier: profile.tier,
    curatorNotes: profile.curatorNotes ?? '',
  };
}

function formatUtcShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(parsed));
}

function formatUtcTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return `${new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(new Date(parsed))} UTC`;
}

function resolveClaimStatus(creator: AdminCreatorRow, referenceNowMs: number): ClaimStatusKind {
  if (creator.is_claimed) {
    return 'claimed';
  }
  if (!creator.claim_token) {
    return 'no_link';
  }
  const expiresMs = creator.claim_expires_at ? Date.parse(creator.claim_expires_at) : NaN;
  if (Number.isFinite(expiresMs) && expiresMs > referenceNowMs) {
    return 'active_link';
  }
  return 'expired';
}

function buildOutreachDm(creator: AdminCreatorRow, leadSeriesTitle: string | null): string {
  const workMention = leadSeriesTitle
    ? `"${leadSeriesTitle}"`
    : 'your synthetic cinema work';
  const claimUrl = creator.claim_url ?? '';
  return [
    `Hey ${creator.display_name} (@${creator.handle}) — we featured ${workMention} inside FableForge, a museum-grade showcase for serialized AI cinema with full Show Bible & USCO human-authorship provenance (zero raw uploads, your external video links stay yours).`,
    '',
    `Claim and manage your Founding channel in 1 click here:`,
    claimUrl,
  ].join('\n');
}

function sanitizeSocialSlug(raw: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^@+/, '').replace(/^u\//i, '');
  return cleaned.length > 0 ? cleaned : null;
}

function formatToolDisplayName(slug: string): string {
  const registered = AFFILIATE_TOOLS[slug];
  if (registered) return registered.name;
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

interface SeriesModerationPillsProps {
  row: AdminSeriesRow;
  pendingKeys: ReadonlySet<string>;
  onToggle: (row: AdminSeriesRow, field: ModerationField) => void;
}

function SeriesModerationPills({
  row,
  pendingKeys,
  onToggle,
}: SeriesModerationPillsProps) {
  const pubPending = pendingKeys.has(`${row.id}:is_published`);
  const featPending = pendingKeys.has(`${row.id}:is_featured`);
  const uscoPending = pendingKeys.has(`${row.id}:usco_verified`);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pubPending}
        onClick={() => onToggle(row, 'is_published')}
        aria-pressed={row.is_published}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 disabled:opacity-60 ${
          row.is_published
            ? 'bg-[#191817] text-[#FAF9F6] shadow-[0_1px_3px_rgba(25,24,23,0.12)] hover:opacity-90'
            : 'border border-[#DCD9D0] bg-[#ECE9E1] text-[#6E6A63] hover:border-[#191817] hover:text-[#191817]'
        }`}
      >
        {pubPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : row.is_published ? (
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{row.is_published ? 'Published' : 'Draft'}</span>
      </button>

      <button
        type="button"
        disabled={featPending}
        onClick={() => onToggle(row, 'is_featured')}
        aria-pressed={row.is_featured}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 disabled:opacity-60 ${
          row.is_featured
            ? 'bg-[#C84B31] text-[#FCFBF9] shadow-[0_1px_4px_rgba(200,75,49,0.28)] hover:opacity-90'
            : 'border border-[#E2DFD7] bg-white text-[#6E6A63] hover:border-[#C84B31] hover:text-[#C84B31]'
        }`}
      >
        {featPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Star
            className="h-3.5 w-3.5"
            fill={row.is_featured ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        )}
        <span>{row.is_featured ? 'Featured' : 'Spotlight'}</span>
      </button>

      <button
        type="button"
        disabled={uscoPending}
        onClick={() => onToggle(row, 'usco_verified')}
        aria-pressed={row.usco_verified}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 disabled:opacity-60 ${
          row.usco_verified
            ? 'border border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C] hover:bg-[#3B6E5C]/15'
            : 'border border-[#E2DFD7] bg-white text-[#6E6A63] hover:border-[#3B6E5C] hover:text-[#3B6E5C]'
        }`}
      >
        {uscoPending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : row.usco_verified ? (
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{row.usco_verified ? 'USCO Verified' : 'Verify USCO'}</span>
      </button>
    </div>
  );
}

interface SeriesPosterThumbProps {
  posterUrl: string | null;
  title: string;
  aspectRatio: string;
}

function SeriesPosterThumb({ posterUrl, title, aspectRatio }: SeriesPosterThumbProps) {
  return (
    <div className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-lg border border-[#E2DFD7] bg-[#ECEAE4]">
      <SafeImage
        src={posterUrl}
        alt={`${title} poster`}
        className="h-full w-full object-cover"
        fallback={
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#ECE9E1] px-1 text-[#6E6A63]">
            <Film className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span className="text-[10px] font-medium uppercase tracking-wider tabular-nums">
              {aspectRatio}
            </span>
          </div>
        }
      />
    </div>
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function AdminControlRoom({
  initialSnapshot,
  profilesSnapshot = DEFAULT_PROFILES_SNAPSHOT,
  telemetryTools = [],
  curatorEmail,
  adminEmail,
  schema0004Applied = true,
  schema0005Applied = true,
  schema0006Applied = true,
  schema0007Applied = true,
  schema0008Applied = true,
  schema0009Applied = true,
  schema0010Applied = true,
  initialStudioBriefs = [],
  openBountiesCount = 0,
}: AdminControlRoomProps) {
  const operatorEmail = curatorEmail ?? adminEmail ?? '';
  const router = useRouter();

  const [seriesList, setSeriesList] = useState<AdminSeriesRow[]>(initialSnapshot.series);
  const [creatorList, setCreatorList] = useState<AdminCreatorRow[]>(initialSnapshot.creators);
  const [profilesList, setProfilesList] = useState<CuratorManagedProfileRow[]>(
    profilesSnapshot.profiles
  );
  const [briefsList, setBriefsList] = useState<StudioProjectBrief[]>(initialStudioBriefs);
  const [activeTab, setActiveTab] = useState<ActiveTab>('queue');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [peopleFilter, setPeopleFilter] = useState<PeopleFilter>('all');
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('all');
  const [briefFilter, setBriefFilter] = useState<BriefFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingSeriesOps, setPendingSeriesOps] = useState<Set<string>>(() => new Set());
  const [mintingCreatorIds, setMintingCreatorIds] = useState<Set<string>>(() => new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // People & Class Registry interactive state
  const [expandedProfileKeys, setExpandedProfileKeys] = useState<Set<string>>(() => new Set());
  const [profileDrafts, setProfileDrafts] = useState<Record<string, ProfileDraftState>>({});
  const [savingProfileKeys, setSavingProfileKeys] = useState<Set<string>>(() => new Set());
  const [rowFeedbackByKey, setRowFeedbackByKey] = useState<Record<string, RowFeedback>>({});

  // Studio Briefs Triage Desk state
  const [briefDrafts, setBriefDrafts] = useState<Record<string, BriefDraftState>>({});
  const [triagePendingIds, setTriagePendingIds] = useState<Set<string>>(() => new Set());
  const [briefFeedbackById, setBriefFeedbackById] = useState<Record<string, RowFeedback>>({});

  // Phase 10 Weekly Hooked Digest Dry Run state
  const [runningDigestPreview, setRunningDigestPreview] = useState(false);
  const [digestPreviewError, setDigestPreviewError] = useState<string | null>(null);
  const [digestPreviewReport, setDigestPreviewReport] =
    useState<HookedDigestRunReport | null>(null);

  const initialGeneratedMs = useMemo(() => {
    const parsed = Date.parse(initialSnapshot.generatedAt);
    return Number.isFinite(parsed) ? parsed : 0;
  }, [initialSnapshot.generatedAt]);
  const [referenceNowMs, setReferenceNowMs] = useState<number>(initialGeneratedMs);

  useEffect(() => {
    setSeriesList(initialSnapshot.series);
    setCreatorList(initialSnapshot.creators);
    const parsed = Date.parse(initialSnapshot.generatedAt);
    setReferenceNowMs(Number.isFinite(parsed) ? parsed : Date.now());
  }, [initialSnapshot]);

  useEffect(() => {
    setProfilesList(profilesSnapshot.profiles);
  }, [profilesSnapshot.profiles]);

  useEffect(() => {
    setBriefsList(initialStudioBriefs);
  }, [initialStudioBriefs]);

  useEffect(() => {
    setReferenceNowMs(Date.now());
  }, []);

  useEffect(() => {
    if (!copiedKey) return;
    const timer = window.setTimeout(() => {
      setCopiedKey((current) => (current === copiedKey ? null : current));
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  const leadSeriesTitleByCreator = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of seriesList) {
      if (!map.has(s.creator_id)) {
        map.set(s.creator_id, s.title);
      }
    }
    return map;
  }, [seriesList]);

  const liveKpis = useMemo(() => {
    const publishedSeries = seriesList.filter((s) => s.is_published).length;
    const featuredSeries = seriesList.filter((s) => s.is_featured).length;
    const unclaimedCreators = creatorList.filter((c) => !c.is_claimed).length;
    const claimedCreators = creatorList.length - unclaimedCreators;
    const activeClaimTokens = creatorList.filter(
      (c) => resolveClaimStatus(c, referenceNowMs) === 'active_link'
    ).length;

    return {
      totalSeries: seriesList.length,
      publishedSeries,
      featuredSeries,
      totalCreators: creatorList.length,
      unclaimedCreators,
      claimedCreators,
      activeClaimTokens,
      totalEpisodes: initialSnapshot.kpis.totalEpisodes,
    };
  }, [creatorList, initialSnapshot.kpis.totalEpisodes, referenceNowMs, seriesList]);

  const totalTelemetryClicks = useMemo(
    () => telemetryTools.reduce((sum, item) => sum + item.clicks, 0),
    [telemetryTools]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSeries = useMemo(() => {
    return seriesList.filter((row) => {
      if (queueFilter === 'published' && !row.is_published) return false;
      if (queueFilter === 'drafts' && row.is_published) return false;
      if (queueFilter === 'featured' && !row.is_featured) return false;
      if (queueFilter === 'unclaimed' && row.creator_is_claimed) return false;

      if (!normalizedQuery) return true;
      const haystack = [
        row.title,
        row.slug,
        row.logline,
        row.creator_handle,
        row.creator_display_name,
        ...row.genre_tags,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery, queueFilter, seriesList]);

  const filteredProfiles = useMemo(() => {
    return profilesList.filter((profile) => {
      if (peopleFilter === 'curator' && !profile.isCurator) return false;
      if (peopleFilter === 'collector' && profile.profileClass !== 'collector') return false;
      if (peopleFilter === 'patron' && profile.profileClass !== 'patron') return false;
      if (
        peopleFilter === 'maker_badged' &&
        !(profile.profileClass === 'maker' && profile.makerBadgeActive)
      ) {
        return false;
      }
      if (
        peopleFilter === 'apprentice' &&
        !(profile.profileClass === 'maker' && profile.makerLevel === 1)
      ) {
        return false;
      }
      if (peopleFilter === 'studio_bridge' && !profile.studioBridgeEligible) return false;

      if (!normalizedQuery) return true;
      const haystack = [
        profile.displayName,
        profile.handle ?? '',
        profile.email ?? '',
        profile.profileClass,
        profile.tier,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery, peopleFilter, profilesList]);

  const filteredCreators = useMemo(() => {
    return creatorList.filter((creator) => {
      const claimStatus = resolveClaimStatus(creator, referenceNowMs);
      if (ledgerFilter === 'unclaimed' && creator.is_claimed) return false;
      if (ledgerFilter === 'claimed' && !creator.is_claimed) return false;
      if (ledgerFilter === 'active_link' && claimStatus !== 'active_link') return false;
      if (
        ledgerFilter === 'expired' &&
        claimStatus !== 'expired' &&
        claimStatus !== 'no_link'
      ) {
        return false;
      }

      if (!normalizedQuery) return true;
      const haystack = [
        creator.display_name,
        creator.handle,
        creator.tier,
        creator.x_handle ?? '',
        creator.reddit_handle ?? '',
        creator.youtube_channel_url ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [creatorList, ledgerFilter, normalizedQuery, referenceNowMs]);

  const filteredTelemetryTools = useMemo(() => {
    if (!normalizedQuery) return telemetryTools;
    return telemetryTools.filter((item) => {
      const displayName = formatToolDisplayName(item.toolSlug).toLowerCase();
      return (
        item.toolSlug.toLowerCase().includes(normalizedQuery) ||
        displayName.includes(normalizedQuery)
      );
    });
  }, [normalizedQuery, telemetryTools]);

  const maxTelemetryClicks = useMemo(
    () => telemetryTools.reduce((max, row) => Math.max(max, row.clicks), 0),
    [telemetryTools]
  );

  const eligibleCreatorOptions = useMemo(() => {
    const options: Array<{
      creatorId: string;
      handle: string | null;
      displayName: string;
      studioBridgeEligible: boolean;
    }> = [];
    const seen = new Set<string>();
    for (const profile of profilesList) {
      if (!profile.creatorId || seen.has(profile.creatorId)) continue;
      seen.add(profile.creatorId);
      options.push({
        creatorId: profile.creatorId,
        handle: profile.handle,
        displayName: profile.displayName,
        studioBridgeEligible: profile.studioBridgeEligible,
      });
    }
    options.sort((a, b) => {
      if (a.studioBridgeEligible !== b.studioBridgeEligible) {
        return a.studioBridgeEligible ? -1 : 1;
      }
      return a.displayName.localeCompare(b.displayName);
    });
    return options;
  }, [profilesList]);

  const eligibleCreatorById = useMemo(() => {
    const map = new Map<
      string,
      {
        creatorId: string;
        handle: string | null;
        displayName: string;
        studioBridgeEligible: boolean;
      }
    >();
    for (const opt of eligibleCreatorOptions) {
      map.set(opt.creatorId, opt);
    }
    return map;
  }, [eligibleCreatorOptions]);

  const pendingBriefCount = useMemo(
    () => briefsList.filter((brief) => brief.status === 'pending_curator').length,
    [briefsList]
  );

  const filteredBriefs = useMemo(() => {
    return briefsList.filter((brief) => {
      if (briefFilter !== 'all' && brief.status !== briefFilter) return false;
      if (!normalizedQuery) return true;
      const haystack = [
        brief.reference_code,
        brief.company_name,
        brief.contact_name,
        brief.work_email,
        brief.project_title,
        brief.project_category,
        brief.brief_summary,
        brief.deliverables_spec,
        brief.target_creator_handle ?? '',
        brief.target_creator_name ?? '',
        ...brief.preferred_tools,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [briefFilter, briefsList, normalizedQuery]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    setErrorBanner(null);
    router.refresh();
    window.setTimeout(() => {
      setIsRefreshing(false);
    }, 650);
  };

  const handlePreviewHookedDigest = async () => {
    if (runningDigestPreview) return;
    setRunningDigestPreview(true);
    setDigestPreviewError(null);
    try {
      const response = await fetch('/api/cron/hooked-digest?dryRun=true', {
        method: 'POST',
      });
      let payload: (HookedDigestRunReport & { error?: string }) | null = null;
      try {
        payload = (await response.json()) as HookedDigestRunReport & { error?: string };
      } catch (parseErr) {
        console.warn('[AdminControlRoom] non-JSON digest preview response:', parseErr);
      }
      if (!response.ok || !payload) {
        throw new Error(
          payload?.error ?? 'Unable to run weekly Hooked digest dry run.'
        );
      }
      setDigestPreviewReport(payload);
    } catch (err) {
      console.error('[AdminControlRoom] hooked digest dry run failed:', err);
      setDigestPreviewError(
        err instanceof Error
          ? err.message
          : 'Unable to preview weekly Hooked digest right now.'
      );
    } finally {
      setRunningDigestPreview(false);
    }
  };

  const handleToggleSeriesField = async (
    row: AdminSeriesRow,
    field: ModerationField
  ) => {
    const opKey = `${row.id}:${field}`;
    if (pendingSeriesOps.has(opKey)) return;

    const previousValue = row[field];
    const nextValue = !previousValue;

    setErrorBanner(null);
    setNoticeBanner(null);
    setPendingSeriesOps((prev) => {
      const next = new Set(prev);
      next.add(opKey);
      return next;
    });

    setSeriesList((prev) =>
      prev.map((item) =>
        item.id === row.id ? { ...item, [field]: nextValue } : item
      )
    );

    try {
      const payload: AdminSeriesPatchPayload = { [field]: nextValue };
      const response = await fetch(`/api/admin/series/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as AdminSeriesPatchResponse | ApiErrorResponse;
      if (!response.ok || !data.ok) {
        const message = !data.ok
          ? data.error
          : `Failed to update "${row.title}".`;
        throw new Error(message);
      }

      setSeriesList((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? {
                ...item,
                is_published: data.series.is_published,
                is_featured: data.series.is_featured,
                usco_verified: data.series.usco_verified,
                updated_at: data.series.updated_at,
              }
            : item
        )
      );

      if (field === 'usco_verified') {
        setCreatorList((prev) =>
          prev.map((c) =>
            c.id === row.creator_id
              ? { ...c, usco_verified: data.series.usco_verified }
              : c
          )
        );
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error
          ? err.message
          : `Unable to update "${row.title}". Rolled back change.`;
      console.error('[AdminControlRoom] series moderation failed:', err);
      setSeriesList((prev) =>
        prev.map((item) =>
          item.id === row.id ? { ...item, [field]: previousValue } : item
        )
      );
      setErrorBanner(errorMessage);
    } finally {
      setPendingSeriesOps((prev) => {
        const next = new Set(prev);
        next.delete(opKey);
        return next;
      });
    }
  };

  const handleMintOrRotateToken = async (creator: AdminCreatorRow) => {
    if (mintingCreatorIds.has(creator.id) || creator.is_claimed) return;

    setErrorBanner(null);
    setNoticeBanner(null);
    setMintingCreatorIds((prev) => {
      const next = new Set(prev);
      next.add(creator.id);
      return next;
    });

    try {
      const response = await fetch('/api/admin/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creatorId: creator.id,
          expiresInDays: 30,
          rotate: Boolean(creator.claim_token),
        }),
      });

      const data = (await response.json()) as AdminMintTokenResult | ApiErrorResponse;
      if (!response.ok || !data.ok) {
        const message = !data.ok ? data.error : 'Unable to mint claim link.';
        throw new Error(message);
      }

      setReferenceNowMs(Date.now());
      setCreatorList((prev) =>
        prev.map((item) =>
          item.id === creator.id
            ? {
                ...item,
                claim_token: data.claimToken,
                claim_url: data.claimUrl,
                claim_expires_at: data.expiresAt,
                claim_claimed_at: data.claimedAt,
              }
            : item
        )
      );
      setNoticeBanner(
        `30-day claim link ready for @${creator.handle}. Copy the URL or Outreach DM below.`
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Network error minting claim link.';
      console.error('[AdminControlRoom] token mint failed:', err);
      setErrorBanner(message);
    } finally {
      setMintingCreatorIds((prev) => {
        const next = new Set(prev);
        next.delete(creator.id);
        return next;
      });
    }
  };

  const copyToClipboard = async (text: string, key: string, label: string) => {
    setErrorBanner(null);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard API is unavailable in this browser context.');
      }
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setNoticeBanner(`${label} copied to clipboard.`);
    } catch (err) {
      console.error('[AdminControlRoom] clipboard copy failed:', err);
      setErrorBanner(
        'Could not access clipboard automatically. Please inspect and copy the text manually.'
      );
    }
  };

  const toggleProfileEditor = (profile: CuratorManagedProfileRow) => {
    const key = getProfileRowKey(profile);
    setExpandedProfileKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
        setProfileDrafts((draftPrev) =>
          draftPrev[key] ? draftPrev : { ...draftPrev, [key]: buildDraftFromProfile(profile) }
        );
      }
      return next;
    });
  };

  const updateProfileDraft = (
    profile: CuratorManagedProfileRow,
    patch: Partial<ProfileDraftState>
  ) => {
    const key = getProfileRowKey(profile);
    setProfileDrafts((prev) => {
      const current = prev[key] ?? buildDraftFromProfile(profile);
      return {
        ...prev,
        [key]: { ...current, ...patch },
      };
    });
  };

  const handleSaveGovernance = async (
    profile: CuratorManagedProfileRow,
    overrideDraft?: ProfileDraftState
  ) => {
    const rowKey = getProfileRowKey(profile);
    if (savingProfileKeys.has(rowKey)) return;

    const draft = overrideDraft ?? profileDrafts[rowKey] ?? buildDraftFromProfile(profile);
    const normalizedBadgeActive =
      draft.profileClass === 'maker' ? draft.makerBadgeActive : false;

    const previousSnapshot = { ...profile };
    const optimisticRow: CuratorManagedProfileRow = {
      ...profile,
      profileClass: draft.profileClass,
      makerLevel: draft.makerLevel,
      makerBadgeActive: normalizedBadgeActive,
      makerCriteriaExempt: draft.makerCriteriaExempt,
      studioBridgeEligible: draft.studioBridgeEligible,
      tier: draft.tier,
      curatorNotes: draft.curatorNotes.trim() || null,
    };

    setErrorBanner(null);
    setNoticeBanner(null);
    setRowFeedbackByKey((prev) => {
      const next = { ...prev };
      delete next[rowKey];
      return next;
    });
    setSavingProfileKeys((prev) => {
      const next = new Set(prev);
      next.add(rowKey);
      return next;
    });

    // Optimistic update + draft sync
    setProfileDrafts((prev) => ({
      ...prev,
      [rowKey]: {
        ...draft,
        makerBadgeActive: normalizedBadgeActive,
      },
    }));
    setProfilesList((prev) =>
      prev.map((item) => (getProfileRowKey(item) === rowKey ? optimisticRow : item))
    );

    try {
      const payload: CuratorProfileUpdatePayload = {
        creatorId: profile.creatorId,
        authUserId: profile.authUserId,
        email: profile.email,
        profile_class: draft.profileClass,
        maker_level: draft.makerLevel,
        maker_badge_active: normalizedBadgeActive,
        maker_criteria_exempt: draft.makerCriteriaExempt,
        studio_bridge_eligible: draft.studioBridgeEligible,
        tier: draft.tier,
        curator_notes: draft.curatorNotes.trim() || null,
      };

      const response = await fetch('/api/curator/profiles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as
        | CuratorProfileUpdateResponse
        | (ApiErrorResponse & { migrationRequired?: boolean });

      if (!response.ok || !data.ok) {
        const message = !data.ok
          ? data.error
          : `Failed to update governance for ${profile.displayName}.`;
        throw new Error(message);
      }

      const persisted = data.profile;
      setProfilesList((prev) =>
        prev.map((item) => (getProfileRowKey(item) === rowKey ? persisted : item))
      );
      setProfileDrafts((prev) => ({
        ...prev,
        [rowKey]: buildDraftFromProfile(persisted),
      }));

      if (persisted.creatorId) {
        setCreatorList((prev) =>
          prev.map((c) =>
            c.id === persisted.creatorId ? { ...c, tier: persisted.tier } : c
          )
        );
      }

      const labelHandle = persisted.handle ? `@${persisted.handle}` : persisted.displayName;
      const successMessage = `Saved governance for ${labelHandle}.`;
      setRowFeedbackByKey((prev) => ({
        ...prev,
        [rowKey]: { kind: 'success', message: successMessage },
      }));
      setNoticeBanner(successMessage);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : `Unable to save governance for ${profile.displayName}.`;
      console.error('[AdminControlRoom] profile governance update failed:', err);
      // Roll back optimistic state
      setProfilesList((prev) =>
        prev.map((item) => (getProfileRowKey(item) === rowKey ? previousSnapshot : item))
      );
      setProfileDrafts((prev) => ({
        ...prev,
        [rowKey]: buildDraftFromProfile(previousSnapshot),
      }));
      setRowFeedbackByKey((prev) => ({
        ...prev,
        [rowKey]: { kind: 'error', message },
      }));
      setErrorBanner(message);
    } finally {
      setSavingProfileKeys((prev) => {
        const next = new Set(prev);
        next.delete(rowKey);
        return next;
      });
    }
  };

  const applyGovernancePreset = (
    profile: CuratorManagedProfileRow,
    preset: 'artisan' | 'director' | 'patron' | 'collector'
  ) => {
    const rowKey = getProfileRowKey(profile);
    const currentDraft = profileDrafts[rowKey] ?? buildDraftFromProfile(profile);

    let nextDraft: ProfileDraftState;
    if (preset === 'artisan') {
      nextDraft = {
        ...currentDraft,
        profileClass: 'maker',
        makerLevel: 2,
        makerBadgeActive: true,
      };
    } else if (preset === 'director') {
      nextDraft = {
        ...currentDraft,
        profileClass: 'maker',
        makerLevel: 3,
        makerBadgeActive: true,
      };
    } else if (preset === 'patron') {
      nextDraft = {
        ...currentDraft,
        profileClass: 'patron',
        makerLevel: 1,
        makerBadgeActive: false,
      };
    } else {
      nextDraft = {
        ...currentDraft,
        profileClass: 'collector',
        makerLevel: 1,
        makerBadgeActive: false,
        makerCriteriaExempt: false,
        studioBridgeEligible: false,
      };
    }

    void handleSaveGovernance(profile, nextDraft);
  };

  const getBriefDraft = (brief: StudioProjectBrief): BriefDraftState => {
    return (
      briefDrafts[brief.id] ?? {
        targetCreatorId: brief.target_creator_id ?? '',
        triageNotes: brief.curator_triage_notes ?? '',
      }
    );
  };

  const updateBriefDraft = (
    brief: StudioProjectBrief,
    patch: Partial<BriefDraftState>
  ) => {
    setBriefDrafts((prev) => {
      const current = prev[brief.id] ?? {
        targetCreatorId: brief.target_creator_id ?? '',
        triageNotes: brief.curator_triage_notes ?? '',
      };
      return {
        ...prev,
        [brief.id]: { ...current, ...patch },
      };
    });
  };

  const handleTriageBrief = async (
    brief: StudioProjectBrief,
    nextStatus: StudioBriefStatus
  ) => {
    if (triagePendingIds.has(brief.id)) return;

    const draft = getBriefDraft(brief);
    const trimmedTargetId = draft.targetCreatorId.trim();
    const trimmedNotes = draft.triageNotes.trim();

    if (nextStatus === 'dispatched_to_maker' && !trimmedTargetId) {
      setBriefFeedbackById((prev) => ({
        ...prev,
        [brief.id]: {
          kind: 'error',
          message: 'Select a target Maker before dispatching this brief.',
        },
      }));
      return;
    }

    const resolvedTargetCreatorId: string | null =
      nextStatus === 'open_guild_board' ? null : trimmedTargetId || null;

    setErrorBanner(null);
    setNoticeBanner(null);
    setBriefFeedbackById((prev) => {
      const next = { ...prev };
      delete next[brief.id];
      return next;
    });
    setTriagePendingIds((prev) => {
      const next = new Set(prev);
      next.add(brief.id);
      return next;
    });

    try {
      const payload: CuratorBriefTriagePayload = {
        id: brief.id,
        status: nextStatus,
        target_creator_id: resolvedTargetCreatorId,
        curator_triage_notes: trimmedNotes || null,
      };

      const response = await fetch('/api/curator/briefs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let rawJson: unknown = null;
      try {
        rawJson = await response.json();
      } catch (parseErr) {
        console.warn('[AdminControlRoom] Non-JSON brief triage response:', parseErr);
      }

      const record = isPlainRecord(rawJson) ? rawJson : null;
      if (!response.ok || (record && record.ok === false)) {
        const apiError =
          record && typeof record.error === 'string' && record.error.trim().length > 0
            ? record.error
            : `Failed to update ${brief.reference_code} (HTTP ${response.status}).`;
        throw new Error(apiError);
      }

      const returnedBrief =
        record && isPlainRecord(record.brief)
          ? (record.brief as unknown as StudioProjectBrief)
          : null;

      const updatedTargetId =
        returnedBrief && typeof returnedBrief.target_creator_id !== 'undefined'
          ? returnedBrief.target_creator_id
          : resolvedTargetCreatorId;
      const matchedOption = updatedTargetId
        ? eligibleCreatorById.get(updatedTargetId)
        : undefined;

      const mergedBrief: StudioProjectBrief = returnedBrief
        ? {
            ...brief,
            ...returnedBrief,
            preferred_tools: Array.isArray(returnedBrief.preferred_tools)
              ? returnedBrief.preferred_tools
              : brief.preferred_tools,
            target_creator_id: updatedTargetId,
            target_creator_handle:
              matchedOption?.handle ?? returnedBrief.target_creator_handle ?? null,
            target_creator_name:
              matchedOption?.displayName ?? returnedBrief.target_creator_name ?? null,
          }
        : {
            ...brief,
            status: nextStatus,
            target_creator_id: resolvedTargetCreatorId,
            target_creator_handle: matchedOption?.handle ?? null,
            target_creator_name: matchedOption?.displayName ?? null,
            curator_triage_notes: trimmedNotes || null,
            updated_at: new Date().toISOString(),
          };

      setBriefsList((prev) =>
        prev.map((item) => (item.id === brief.id ? mergedBrief : item))
      );
      setBriefDrafts((prev) => ({
        ...prev,
        [brief.id]: {
          targetCreatorId: mergedBrief.target_creator_id ?? '',
          triageNotes: mergedBrief.curator_triage_notes ?? '',
        },
      }));

      const statusLabel = BRIEF_STATUS_LABELS[mergedBrief.status]?.label ?? mergedBrief.status;
      const successMessage = `${mergedBrief.reference_code} updated to ${statusLabel}.`;
      setBriefFeedbackById((prev) => ({
        ...prev,
        [brief.id]: { kind: 'success', message: successMessage },
      }));
      setNoticeBanner(successMessage);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : `Unable to update brief ${brief.reference_code}.`;
      console.error('[AdminControlRoom] studio brief triage failed:', err);
      setBriefFeedbackById((prev) => ({
        ...prev,
        [brief.id]: { kind: 'error', message },
      }));
      setErrorBanner(message);
    } finally {
      setTriagePendingIds((prev) => {
        const next = new Set(prev);
        next.delete(brief.id);
        return next;
      });
    }
  };

  const queueFilterOptions: Array<{ id: QueueFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: seriesList.length },
    {
      id: 'published',
      label: 'Published',
      count: seriesList.filter((s) => s.is_published).length,
    },
    {
      id: 'drafts',
      label: 'Drafts',
      count: seriesList.filter((s) => !s.is_published).length,
    },
    {
      id: 'featured',
      label: 'Featured',
      count: seriesList.filter((s) => s.is_featured).length,
    },
    {
      id: 'unclaimed',
      label: 'Unclaimed',
      count: seriesList.filter((s) => !s.creator_is_claimed).length,
    },
  ];

  const peopleFilterOptions: Array<{ id: PeopleFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: profilesList.length },
    {
      id: 'curator',
      label: 'Curator',
      count: profilesList.filter((p) => p.isCurator).length,
    },
    {
      id: 'collector',
      label: 'Collector',
      count: profilesList.filter((p) => p.profileClass === 'collector').length,
    },
    {
      id: 'patron',
      label: 'Patron',
      count: profilesList.filter((p) => p.profileClass === 'patron').length,
    },
    {
      id: 'maker_badged',
      label: 'Maker (Badged)',
      count: profilesList.filter((p) => p.profileClass === 'maker' && p.makerBadgeActive).length,
    },
    {
      id: 'apprentice',
      label: 'Apprentice (Lv.1)',
      count: profilesList.filter((p) => p.profileClass === 'maker' && p.makerLevel === 1).length,
    },
    {
      id: 'studio_bridge',
      label: 'Studio Bridge',
      count: profilesList.filter((p) => p.studioBridgeEligible).length,
    },
  ];

  const ledgerFilterOptions: Array<{ id: LedgerFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: creatorList.length },
    {
      id: 'unclaimed',
      label: 'Unclaimed',
      count: creatorList.filter((c) => !c.is_claimed).length,
    },
    {
      id: 'active_link',
      label: 'Active Link',
      count: creatorList.filter(
        (c) => resolveClaimStatus(c, referenceNowMs) === 'active_link'
      ).length,
    },
    {
      id: 'expired',
      label: 'Expired / No Link',
      count: creatorList.filter((c) => {
        const status = resolveClaimStatus(c, referenceNowMs);
        return status === 'expired' || status === 'no_link';
      }).length,
    },
    {
      id: 'claimed',
      label: 'Claimed',
      count: creatorList.filter((c) => c.is_claimed).length,
    },
  ];

  const briefFilterOptions: Array<{ id: BriefFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: briefsList.length },
    {
      id: 'pending_curator',
      label: 'Pending Triage',
      count: briefsList.filter((b) => b.status === 'pending_curator').length,
    },
    {
      id: 'dispatched_to_maker',
      label: 'Dispatched',
      count: briefsList.filter((b) => b.status === 'dispatched_to_maker').length,
    },
    {
      id: 'open_guild_board',
      label: 'Open Guild Board',
      count: briefsList.filter((b) => b.status === 'open_guild_board').length,
    },
    {
      id: 'in_discussion',
      label: 'In Discussion',
      count: briefsList.filter((b) => b.status === 'in_discussion').length,
    },
    {
      id: 'awarded',
      label: 'Awarded',
      count: briefsList.filter((b) => b.status === 'awarded').length,
    },
    {
      id: 'spam_archived',
      label: 'Archived / Spam',
      count: briefsList.filter((b) => b.status === 'spam_archived').length,
    },
  ];

  const searchPlaceholder =
    activeTab === 'queue'
      ? 'Filter series, slug, @handle, genre...'
      : activeTab === 'people'
        ? 'Search email, @handle, or display name...'
        : activeTab === 'ledger'
          ? 'Filter creator, @handle, X/Reddit...'
          : activeTab === 'briefs'
            ? 'Filter ref code, company, project, tool...'
            : 'Filter tool name or slug...';

  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Editorial Header Bar */}
      <header className="flex flex-col gap-4 border-b border-[#E2DFD7] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-[#6E6A63]">
              <Sparkles className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
              Phase 4 · Curator Governance
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3 py-1 text-[11px] font-semibold text-[#3B6E5C]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Curator: {operatorEmail}
            </span>
          </div>

          <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
            Curator Console
          </h1>
          <p className="text-sm text-[#6E6A63]">
            Curate Showcase visibility, govern Collector / Patron / Maker classes, mint claim links, and monitor tool referrals.{' '}
            <span className="text-xs font-medium text-[#6E6A63] tabular-nums">
              Snapshot {formatUtcTimestamp(initialSnapshot.generatedAt)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
          >
            <ArrowLeft className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
            Showcase
          </Link>

          <Link
            href="/bounties"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-4 text-xs font-semibold text-[#C84B31] hover:bg-[#C84B31]/15 transition-colors"
          >
            <span>Open Bounties Arena</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 text-[#6E6A63] ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>

          <Link
            href="/curator/concierge"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] shadow-[0_2px_8px_rgba(25,24,23,0.14)] hover:opacity-90 transition-opacity"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Concierge Series
          </Link>
        </div>
      </header>

      {/* Migrations 0003 through 0010 Diagnostic Banner */}
      {(!profilesSnapshot.schema0003Applied || !schema0004Applied || !schema0005Applied || !schema0006Applied || !schema0007Applied || !schema0008Applied || !schema0009Applied || !schema0010Applied) && (() => {
        const missingMigrations: string[] = [];
        if (!profilesSnapshot.schema0003Applied) {
          missingMigrations.push('0003_class_system_and_curator_controls.sql');
        }
        if (!schema0004Applied) {
          missingMigrations.push('0004_maker_hub_and_canon_bounties.sql');
        }
        if (!schema0005Applied) {
          missingMigrations.push('0005_episodic_forge_world_vault.sql');
        }
        if (!schema0006Applied) {
          missingMigrations.push('0006_eye_of_odin_and_take_bin.sql');
        }
        if (!schema0007Applied) {
          missingMigrations.push('0007_comfy_bridge_and_xray_sync.sql');
        }
        if (!schema0008Applied) {
          missingMigrations.push('0008_finishing_suite_and_craft_proof.sql');
        }
        if (!schema0009Applied) {
          missingMigrations.push('0009_studio_bridge_and_briefs.sql');
        }
        if (!schema0010Applied) {
          missingMigrations.push('0010_vault_reels_lore_pilots_and_digests.sql');
        }

        const missingSummaries: string[] = [];
        if (!profilesSnapshot.schema0003Applied) {
          missingSummaries.push('0003 (Class System & Governance)');
        }
        if (!schema0004Applied) {
          missingSummaries.push('0004 (Maker AI Toolkit & Open-Canon Bounties)');
        }
        if (!schema0005Applied) {
          missingSummaries.push(
            '0005 (Forge Production OS: World Vault, Episode Beat Board & Shot Sequencer)'
          );
        }
        if (!schema0006Applied) {
          missingSummaries.push(
            '0006 (Eye of Odin Director, Per-Shot Take Bin & BYOK Key Vault)'
          );
        }
        if (!schema0007Applied) {
          missingSummaries.push(
            '0007 (ComfyUI Local GPU Bridge & Live Theater X-Ray Cues)'
          );
        }
        if (!schema0008Applied) {
          missingSummaries.push(
            '0008 (Finishing Suite, LUT & NLE Master, and Raw vs. Human Craft Proof)'
          );
        }
        if (!schema0009Applied) {
          missingSummaries.push(
            '0009 (Studio Bridge Roster Profiles & Agency Project Briefs)'
          );
        }
        if (!schema0010Applied) {
          missingSummaries.push(
            '0010 (Cloud Vault Reels, Lore Q&A & Polls, Playable Pilots & Weekly Digests)'
          );
        }

        return (
          <section
            aria-label="Database Migration Required"
            className="rounded-2xl border border-[#C84B31]/35 bg-[#F9ECE8] p-4 sm:p-5 shadow-[0_4px_16px_rgba(200,75,49,0.08)]"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white border border-[#C84B31]/25 text-[#C84B31]">
                  <Database className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#191817]">
                    {missingMigrations.length === 1
                      ? `Migration ${missingMigrations[0]} not detected in Postgres`
                      : `Pending Postgres migrations: ${missingMigrations.join(', ')}`}
                  </p>
                  <p className="text-xs leading-relaxed text-[#6E6A63]">
                    Copy and paste {missingSummaries.join(', ')} into Supabase SQL Editor to enable
                    live cloud persistence. Until applied, the app degrades cleanly using local draft
                    sync and showcase fallbacks.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {!profilesSnapshot.schema0003Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0003_SQL,
                        'migration-0003',
                        '0003 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    {copiedKey === 'migration-0003' ? (
                      <>
                        <Check className="h-4 w-4 text-[#E6EFEA]" aria-hidden="true" />
                        <span>Copied 0003 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        <span>Copy 0003 SQL Migration</span>
                      </>
                    )}
                  </button>
                )}

                {!schema0004Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0004_SQL,
                        'migration-0004',
                        '0004 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#C84B31] px-5 text-xs font-semibold text-[#FCFBF9] hover:opacity-90 transition-opacity"
                  >
                    {copiedKey === 'migration-0004' ? (
                      <>
                        <Check className="h-4 w-4" aria-hidden="true" />
                        <span>Copied 0004 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        <span>Copy 0004 SQL (Toolkit &amp; Bounties)</span>
                      </>
                    )}
                  </button>
                )}

                {!schema0005Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0005_SQL,
                        'migration-0005',
                        '0005 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#191817] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                  >
                    {copiedKey === 'migration-0005' ? (
                      <>
                        <Check className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copied 0005 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                        <span>Copy 0005 SQL (Forge Production OS)</span>
                      </>
                    )}
                  </button>
                )}

                {!schema0006Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0006_SQL,
                        'migration-0006',
                        '0006 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#3B6E5C]/35 bg-[#E6EFEA] px-5 text-xs font-semibold text-[#3B6E5C] hover:bg-[#DCE9E2] transition-colors"
                  >
                    {copiedKey === 'migration-0006' ? (
                      <>
                        <Check className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copied 0006 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copy 0006 SQL (Eye of Odin &amp; Take Bin)</span>
                      </>
                    )}
                  </button>
                )}

                {!schema0007Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0007_SQL,
                        'migration-0007',
                        '0007 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#191817] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                  >
                    {copiedKey === 'migration-0007' ? (
                      <>
                        <Check className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copied 0007 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                        <span>Copy 0007 SQL (ComfyUI Bridge &amp; Live X-Ray)</span>
                      </>
                    )}
                  </button>
                )}

                {!schema0008Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0008_SQL,
                        'migration-0008',
                        '0008 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#C84B31]/40 bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                  >
                    {copiedKey === 'migration-0008' ? (
                      <>
                        <Check className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copied 0008 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                        <span>Copy 0008 SQL (Finishing Suite &amp; Craft Proof)</span>
                      </>
                    )}
                  </button>
                )}

                {!schema0009Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0009_SQL,
                        'migration-0009',
                        '0009 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#3B6E5C]/40 bg-[#E6EFEA] px-5 text-xs font-semibold text-[#3B6E5C] hover:bg-[#DCE9E2] transition-colors"
                  >
                    {copiedKey === 'migration-0009' ? (
                      <>
                        <Check className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copied 0009 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copy 0009 SQL (Studio Bridge &amp; Briefs)</span>
                      </>
                    )}
                  </button>
                )}

                {!schema0010Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0010_SQL,
                        'migration-0010',
                        '0010 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    {copiedKey === 'migration-0010' ? (
                      <>
                        <Check className="h-4 w-4 text-[#E6EFEA]" aria-hidden="true" />
                        <span>Copied 0010 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 text-[#FAF9F6]" aria-hidden="true" />
                        <span>Copy 0010 SQL (Vault Reels, Lore, Pilots &amp; Digests)</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </section>
        );
      })()}

      {/* Recoverable Error & Confirmation Banners */}
      {errorBanner && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl border border-[#C84B31]/35 bg-white p-4 shadow-[0_4px_16px_rgba(200,75,49,0.08)]"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0 text-[#C84B31]"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-[#191817]">Action could not be completed</p>
              <p className="text-xs text-[#6E6A63]">{errorBanner}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            aria-label="Dismiss error banner"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {noticeBanner && !errorBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 py-3 text-xs font-medium text-[#3B6E5C]"
        >
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{noticeBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeBanner(null)}
            aria-label="Dismiss status message"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#3B6E5C] hover:bg-[#3B6E5C]/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 5-Card KPI Strip */}
      <section
        aria-label="Curator Console Summary Metrics"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4"
      >
        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Published Series
            </span>
            <Clapperboard className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-serif text-3xl font-medium tabular-nums text-[#191817]">
            {liveKpis.publishedSeries}
          </p>
          <p className="mt-1 text-[11px] text-[#6E6A63] tabular-nums">
            of {liveKpis.totalSeries} cataloged series
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Featured Cinema
            </span>
            <span className="h-2.5 w-2.5 rounded-full bg-[#C84B31]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-serif text-3xl font-medium tabular-nums text-[#191817]">
            {liveKpis.featuredSeries}
          </p>
          <p className="mt-1 text-[11px] text-[#6E6A63]">
            spotlighted on Home Folio
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              People &amp; Makers
            </span>
            <Users className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-serif text-3xl font-medium tabular-nums text-[#191817]">
            {profilesList.length}
          </p>
          <p className="mt-1 text-[11px] text-[#6E6A63] tabular-nums">
            {liveKpis.claimedCreators} claimed · {liveKpis.unclaimedCreators} unclaimed
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Active Claim Links
            </span>
            <KeyRound className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-serif text-3xl font-medium tabular-nums text-[#191817]">
            {liveKpis.activeClaimTokens}
          </p>
          <p className="mt-1 text-[11px] text-[#6E6A63] tabular-nums">
            {liveKpis.totalEpisodes} episodes · {totalTelemetryClicks} tool clicks
          </p>
        </div>

        <div className="col-span-2 sm:col-span-1 rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                Open-Canon Bounties
              </span>
              <Award className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
            </div>
            <p className="mt-2 font-serif text-3xl font-medium tabular-nums text-[#191817]">
              {openBountiesCount}
            </p>
            <p className="mt-1 text-[11px] text-[#6E6A63] tabular-nums">
              {schema0004Applied
                ? 'active briefs accepting scenes'
                : `0004 pending · ${FALLBACK_SHOWCASE_BOUNTIES.length} previews`}
            </p>
          </div>
          <Link
            href="/bounties"
            className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-xs font-semibold text-[#C84B31] hover:underline"
          >
            <span>Open Bounties Arena</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Tabs + Search + Filter Toolbar */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)] space-y-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div
            role="tablist"
            aria-label="Curator Console Workspaces"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'queue'}
              onClick={() => setActiveTab('queue')}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition-all ${
                activeTab === 'queue'
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'bg-[#ECE9E1] text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              <span>Moderation Queue</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  activeTab === 'queue'
                    ? 'bg-white/15 text-[#FAF9F6]'
                    : 'bg-white text-[#191817]'
                }`}
              >
                {seriesList.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'people'}
              onClick={() => setActiveTab('people')}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition-all ${
                activeTab === 'people'
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'bg-[#ECE9E1] text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              <span>People &amp; Class Registry</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  activeTab === 'people'
                    ? 'bg-white/15 text-[#FAF9F6]'
                    : 'bg-white text-[#191817]'
                }`}
              >
                {profilesList.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ledger'}
              onClick={() => setActiveTab('ledger')}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition-all ${
                activeTab === 'ledger'
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'bg-[#ECE9E1] text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              <span>Creator Claim Ledger</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  activeTab === 'ledger'
                    ? 'bg-white/15 text-[#FAF9F6]'
                    : 'bg-white text-[#191817]'
                }`}
              >
                {creatorList.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'briefs'}
              aria-label="Althing · Oathring Desk"
              onClick={() => setActiveTab('briefs')}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition-all ${
                activeTab === 'briefs'
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'bg-[#ECE9E1] text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Althing · Oathrings</span>
              {pendingBriefCount > 0 && (
                <span className="rounded-full bg-[#C84B31] px-2 py-0.5 text-[11px] font-semibold text-[#FCFBF9] tabular-nums">
                  {pendingBriefCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'telemetry'}
              onClick={() => setActiveTab('telemetry')}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition-all ${
                activeTab === 'telemetry'
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'bg-[#ECE9E1] text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              <span>Affiliate Telemetry</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  activeTab === 'telemetry'
                    ? 'bg-white/15 text-[#FAF9F6]'
                    : 'bg-white text-[#191817]'
                }`}
              >
                {totalTelemetryClicks}
              </span>
            </button>
          </div>

          <div className="relative w-full xl:w-80">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label="Filter Curator Console records"
              className="min-h-[44px] w-full rounded-full border border-[#E2DFD7] bg-[#F1EFEA] pl-10 pr-10 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search query"
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full text-[#6E6A63] hover:text-[#191817]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Context-Aware Filter Chips */}
        {activeTab === 'queue' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {queueFilterOptions.map((option) => {
              const selected = queueFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setQueueFilter(option.id)}
                  aria-pressed={selected}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-3.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'border border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63] hover:border-[#191817] hover:text-[#191817]'
                  }`}
                >
                  {option.id === 'featured' && (
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" />
                  )}
                  <span>{option.label}</span>
                  <span className="text-[11px] opacity-80 tabular-nums">{option.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeTab === 'people' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {peopleFilterOptions.map((option) => {
              const selected = peopleFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setPeopleFilter(option.id)}
                  aria-pressed={selected}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-3.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'border border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63] hover:border-[#191817] hover:text-[#191817]'
                  }`}
                >
                  {option.id === 'studio_bridge' && (
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" />
                  )}
                  <span>{option.label}</span>
                  <span className="text-[11px] opacity-80 tabular-nums">{option.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeTab === 'ledger' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {ledgerFilterOptions.map((option) => {
              const selected = ledgerFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setLedgerFilter(option.id)}
                  aria-pressed={selected}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-3.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'border border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63] hover:border-[#191817] hover:text-[#191817]'
                  }`}
                >
                  <span>{option.label}</span>
                  <span className="text-[11px] opacity-80 tabular-nums">{option.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {activeTab === 'briefs' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {briefFilterOptions.map((option) => {
              const selected = briefFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setBriefFilter(option.id)}
                  aria-pressed={selected}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-3.5 text-xs font-medium transition-colors ${
                    selected
                      ? 'border border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63] hover:border-[#191817] hover:text-[#191817]'
                  }`}
                >
                  {option.id === 'pending_curator' && (
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" />
                  )}
                  <span>{option.label}</span>
                  <span className="text-[11px] opacity-80 tabular-nums">{option.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* TAB 1: MODERATION QUEUE */}
      {activeTab === 'queue' && (
        <section aria-label="Series Moderation Queue" className="space-y-4">
          {filteredSeries.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#6E6A63]">
                <Film className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  {seriesList.length === 0
                    ? 'No series in the catalog yet'
                    : 'No series match this filter'}
                </h2>
                <p className="mx-auto max-w-md text-xs text-[#6E6A63]">
                  {seriesList.length === 0
                    ? 'Use the 3-Minute Concierge Studio to ingest an auteur channel, series episodes, and Show Bible.'
                    : 'Adjust your search query or reset the filter chips to view all curated and studio series.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {seriesList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setQueueFilter('all');
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:border-[#191817]"
                  >
                    Reset Filters
                  </button>
                )}
                <Link
                  href="/curator/concierge"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New Concierge Series
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#E2DFD7] bg-[#F1EFEA] text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      <th className="py-3.5 pl-5 pr-4">Series &amp; Provenance</th>
                      <th className="py-3.5 px-4">Specs &amp; Channel</th>
                      <th className="py-3.5 px-4">Moderation Controls</th>
                      <th className="py-3.5 pl-4 pr-5 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2DFD7]">
                    {filteredSeries.map((row) => (
                      <tr
                        key={row.id}
                        className="transition-colors hover:bg-[#F6F4EF]/60"
                      >
                        <td className="py-4 pl-5 pr-4 align-top">
                          <div className="flex items-start gap-3.5">
                            <SeriesPosterThumb
                              posterUrl={row.poster_url}
                              title={row.title}
                              aspectRatio={row.primary_aspect_ratio}
                            />
                            <div className="min-w-0 space-y-1">
                              <Link
                                href={`/series/${row.slug}`}
                                className="block font-serif text-base font-medium leading-snug text-[#191817] hover:text-[#C84B31] transition-colors"
                              >
                                {row.title}
                              </Link>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6A63]">
                                <span className="text-[11px]">/{row.slug}</span>
                                <span aria-hidden="true">·</span>
                                <Link
                                  href={`/creator/${row.creator_handle}`}
                                  className="font-medium text-[#191817] hover:text-[#C84B31] transition-colors"
                                >
                                  @{row.creator_handle}
                                </Link>
                                <span>({row.creator_display_name})</span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-4 px-4 align-top">
                          <div className="flex flex-col items-start gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] tabular-nums">
                                {row.episode_count}{' '}
                                {row.episode_count === 1 ? 'ep' : 'eps'}
                              </span>
                              <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] text-[#6E6A63] tabular-nums">
                                {row.primary_aspect_ratio}
                              </span>
                              <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] text-[#6E6A63]">
                                {FORMAT_LABELS[row.format_type]}
                              </span>
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                row.creator_is_claimed
                                  ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                                  : 'bg-[#ECE9E1] text-[#6E6A63]'
                              }`}
                            >
                              {row.creator_is_claimed
                                ? 'Claimed Auteur'
                                : 'Concierge Unclaimed'}
                            </span>
                          </div>
                        </td>

                        <td className="py-4 px-4 align-top">
                          <SeriesModerationPills
                            row={row}
                            pendingKeys={pendingSeriesOps}
                            onToggle={handleToggleSeriesField}
                          />
                        </td>

                        <td className="py-4 pl-4 pr-5 align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Link
                              href={`/series/${row.slug}`}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#191817] hover:border-[#191817] transition-colors"
                            >
                              <span>Theater</span>
                              <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                            </Link>
                            <Link
                              href={`/series/${row.slug}/certificate`}
                              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-medium text-[#191817] hover:border-[#191817] transition-colors"
                            >
                              Dossier
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile & Tablet Card Stack */}
              <div className="lg:hidden space-y-3">
                {filteredSeries.map((row) => (
                  <article
                    key={row.id}
                    className="rounded-2xl border border-[#E2DFD7] bg-white p-4 shadow-[0_2px_10px_rgba(25,24,23,0.04)] space-y-4"
                  >
                    <div className="flex items-start gap-3">
                      <SeriesPosterThumb
                        posterUrl={row.poster_url}
                        title={row.title}
                        aspectRatio={row.primary_aspect_ratio}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <Link
                          href={`/series/${row.slug}`}
                          className="block font-serif text-lg font-medium leading-snug text-[#191817] hover:text-[#C84B31]"
                        >
                          {row.title}
                        </Link>
                        <p className="text-[11px] text-[#6E6A63] break-all">
                          /{row.slug}
                        </p>
                        <p className="text-xs text-[#6E6A63]">
                          <Link
                            href={`/creator/${row.creator_handle}`}
                            className="font-semibold text-[#191817] hover:text-[#C84B31]"
                          >
                            @{row.creator_handle}
                          </Link>{' '}
                          · {row.creator_display_name}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-medium text-[#191817] tabular-nums">
                        {row.episode_count} {row.episode_count === 1 ? 'ep' : 'eps'}
                      </span>
                      <span className="rounded-full border border-[#E2DFD7] px-2.5 py-1 text-[11px] text-[#6E6A63] tabular-nums">
                        {row.primary_aspect_ratio}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          row.creator_is_claimed
                            ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'bg-[#ECE9E1] text-[#6E6A63]'
                        }`}
                      >
                        {row.creator_is_claimed ? 'Claimed Auteur' : 'Concierge Unclaimed'}
                      </span>
                    </div>

                    <SeriesModerationPills
                      row={row}
                      pendingKeys={pendingSeriesOps}
                      onToggle={handleToggleSeriesField}
                    />

                    <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DFD7] pt-3">
                      <Link
                        href={`/series/${row.slug}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817]"
                      >
                        <span>Open Theater</span>
                        <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                      </Link>
                      <Link
                        href={`/series/${row.slug}/certificate`}
                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817]"
                      >
                        USCO Dossier
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 2: PEOPLE & CLASS REGISTRY */}
      {activeTab === 'people' && (
        <section aria-label="People & Class Registry" className="space-y-4">
          {filteredProfiles.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#6E6A63]">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  {profilesList.length === 0
                    ? 'No profiles or auth accounts loaded yet'
                    : 'No profiles match this filter'}
                </h2>
                <p className="mx-auto max-w-md text-xs text-[#6E6A63]">
                  {profilesList.length === 0
                    ? 'Signed-in members and concierge-seeded creators appear here once Supabase Auth or creators are populated.'
                    : 'Clear your search query or reset class filter chips to inspect all members.'}
                </p>
              </div>
              {profilesList.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPeopleFilter('all');
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:border-[#191817]"
                >
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredProfiles.map((profile) => {
                const rowKey = getProfileRowKey(profile);
                const isExpanded = expandedProfileKeys.has(rowKey);
                const isSaving = savingProfileKeys.has(rowKey);
                const draft = profileDrafts[rowKey] ?? buildDraftFromProfile(profile);
                const feedback = rowFeedbackByKey[rowKey];
                const initials = (profile.displayName || profile.email || 'FF')
                  .slice(0, 2)
                  .toUpperCase();

                return (
                  <article
                    key={rowKey}
                    className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(25,24,23,0.04)] space-y-4"
                  >
                    {/* Profile Summary Header */}
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-sm font-semibold text-[#191817]">
                          <SafeImage
                            src={profile.avatarUrl}
                            alt={profile.displayName}
                            className="h-full w-full object-cover"
                            fallback={<span>{initials}</span>}
                          />
                        </div>

                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-serif text-lg font-medium text-[#191817]">
                              {profile.displayName}
                            </h2>

                            {profile.isCurator && <ClassBadgePill isCurator size="sm" />}

                            <ClassBadgePill
                              profileClass={profile.profileClass}
                              makerLevel={profile.makerLevel}
                              makerBadgeActive={profile.makerBadgeActive}
                              isCurator={false}
                              size="sm"
                            />

                            {profile.studioBridgeEligible && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#C84B31]">
                                <Briefcase className="h-3 w-3" aria-hidden="true" />
                                Althing
                              </span>
                            )}

                            {profile.makerCriteriaExempt && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                                <Award className="h-3 w-3" aria-hidden="true" />
                                Exempt
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E6A63]">
                            {profile.handle ? (
                              <Link
                                href={`/creator/${profile.handle}`}
                                className="font-medium text-[#191817] hover:text-[#C84B31] transition-colors"
                              >
                                @{profile.handle}
                              </Link>
                            ) : (
                              <span className="rounded-full bg-[#F1EFEA] px-2 py-0.5 text-[11px] text-[#6E6A63]">
                                Auth account (no creator row yet)
                              </span>
                            )}

                            {profile.email && (
                              <span className="break-all text-[#6E6A63]">{profile.email}</span>
                            )}

                            <span className="rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[11px] font-semibold text-[#191817]">
                              {TIER_LABELS[profile.tier]}
                            </span>

                            <span className="text-[11px] text-[#6E6A63] tabular-nums">
                              {profile.seriesCount} published{' '}
                              {profile.seriesCount === 1 ? 'series' : 'series'}
                            </span>

                            <span className="text-[11px] text-[#6E6A63] tabular-nums">
                              Joined {formatUtcShortDate(profile.createdAt)}
                            </span>
                          </div>

                          {profile.curatorNotes && !isExpanded && (
                            <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1.5 text-xs text-[#6E6A63]">
                              <span className="font-semibold text-[#191817]">Note:</span>{' '}
                              {profile.curatorNotes}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {profile.handle && (
                          <Link
                            href={`/creator/${profile.handle}`}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
                          >
                            <span>Channel</span>
                            <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                          </Link>
                        )}

                        <button
                          type="button"
                          onClick={() => toggleProfileEditor(profile)}
                          aria-expanded={isExpanded}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors ${
                            isExpanded
                              ? 'bg-[#191817] text-[#FAF9F6]'
                              : 'border border-[#E2DFD7] bg-white text-[#191817] hover:border-[#191817]'
                          }`}
                        >
                          <span>{isExpanded ? 'Close Governance' : 'Manage Class'}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Quick 1-Click Presets */}
                    <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DFD7] pt-3">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] mr-1">
                        Quick Presets:
                      </span>
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => applyGovernancePreset(profile, 'artisan')}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 text-xs font-semibold text-[#3B6E5C] hover:bg-[#3B6E5C]/15 disabled:opacity-60 transition-colors"
                      >
                        <Award className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Grant Artisan Badge (Lv.2)</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => applyGovernancePreset(profile, 'director')}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:border-[#191817] disabled:opacity-60 transition-colors"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                        <span>Promote to Director (Lv.3)</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => applyGovernancePreset(profile, 'patron')}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-3.5 text-xs font-semibold text-[#C84B31] hover:bg-[#C84B31]/15 disabled:opacity-60 transition-colors"
                      >
                        <span>Set Patron</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => applyGovernancePreset(profile, 'collector')}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#6E6A63] hover:border-[#191817] hover:text-[#191817] disabled:opacity-60 transition-colors"
                      >
                        <span>Reset to Collector</span>
                      </button>

                      {isSaving && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-[#6E6A63]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Saving...</span>
                        </span>
                      )}
                    </div>

                    {/* Inline Toast Feedback */}
                    {feedback && (
                      <div
                        role={feedback.kind === 'error' ? 'alert' : 'status'}
                        className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                          feedback.kind === 'success'
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
                        }`}
                      >
                        {feedback.kind === 'success' ? (
                          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{feedback.message}</span>
                      </div>
                    )}

                    {/* Expandable Full Governance Editor */}
                    {isExpanded && (
                      <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 sm:p-5 space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DFD7] pb-3">
                          <div>
                            <h3 className="font-serif text-base font-medium text-[#191817]">
                              Full Class &amp; Governance Controls
                            </h3>
                            <p className="text-xs text-[#6E6A63]">
                              {profile.creatorId
                                ? 'Directly overrides class, Maker rank, badge access, Althing eligibility, and tier.'
                                : 'Saving governance will provision a claimed Creator profile for this authenticated user.'}
                            </p>
                          </div>
                          <ClassBadgePill
                            profileClass={draft.profileClass}
                            makerLevel={draft.makerLevel}
                            makerBadgeActive={
                              draft.profileClass === 'maker' ? draft.makerBadgeActive : false
                            }
                            size="md"
                          />
                        </div>

                        {/* Profile Class Selector */}
                        <div className="space-y-2">
                          <span className="block text-xs font-semibold text-[#191817]">
                            Profile Class
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            {PROFILE_CLASSES.map((cls) => {
                              const meta = PROFILE_CLASS_META[cls];
                              const selected = draft.profileClass === cls;
                              return (
                                <button
                                  key={cls}
                                  type="button"
                                  onClick={() => {
                                    if (cls === 'maker') {
                                      updateProfileDraft(profile, {
                                        profileClass: 'maker',
                                        makerBadgeActive: draft.makerLevel >= 2,
                                      });
                                    } else {
                                      updateProfileDraft(profile, {
                                        profileClass: cls,
                                        makerBadgeActive: false,
                                      });
                                    }
                                  }}
                                  aria-pressed={selected}
                                  className={`min-h-[44px] rounded-xl border p-3 text-left transition-colors ${
                                    selected
                                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                      : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                  }`}
                                >
                                  <span className="block text-xs font-semibold">{meta.label}</span>
                                  <span
                                    className={`mt-0.5 block text-[11px] ${
                                      selected ? 'text-[#FAF9F6]/75' : 'text-[#6E6A63]'
                                    }`}
                                  >
                                    {meta.tagline}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Maker Level 1..5 Selector */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#191817]">
                              Maker Level (1–5)
                            </span>
                            {draft.profileClass !== 'maker' && (
                              <span className="text-[11px] text-[#6E6A63]">
                                Switch class to Maker to activate level progression
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            {MAKER_LEVEL_NUMBERS.map((lvl) => {
                              const levelMeta = MAKER_LEVELS[lvl];
                              const selected = draft.makerLevel === lvl;
                              const disabled = draft.profileClass !== 'maker';
                              return (
                                <button
                                  key={lvl}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() =>
                                    updateProfileDraft(profile, {
                                      makerLevel: lvl,
                                      makerBadgeActive: lvl >= 2,
                                      studioBridgeEligible:
                                        lvl >= 4 ? true : draft.studioBridgeEligible,
                                    })
                                  }
                                  aria-pressed={selected}
                                  className={`min-h-[44px] rounded-xl border px-3 py-2 text-left transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                                    selected && !disabled
                                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                      : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                  }`}
                                >
                                  <span className="block text-xs font-semibold tabular-nums">
                                    Lv. {lvl}
                                  </span>
                                  <span
                                    className={`block text-[11px] ${
                                      selected && !disabled ? 'text-[#FAF9F6]/80' : 'text-[#6E6A63]'
                                    }`}
                                  >
                                    {levelMeta.shortLabel}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Governance Toggles */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <label className="flex min-h-[44px] items-start justify-between gap-3 rounded-xl border border-[#DCD9D0] bg-white px-3.5 py-3 cursor-pointer">
                            <div className="space-y-0.5">
                              <span className="block text-xs font-semibold text-[#191817]">
                                Maker Badge Active
                              </span>
                              <span className="block text-[11px] text-[#6E6A63]">
                                Unlocks Advanced Forge &amp; Provenance Badge
                              </span>
                            </div>
                            <input
                              type="checkbox"
                              disabled={draft.profileClass !== 'maker'}
                              checked={
                                draft.profileClass === 'maker' ? draft.makerBadgeActive : false
                              }
                              onChange={(e) =>
                                updateProfileDraft(profile, {
                                  makerBadgeActive: e.target.checked,
                                })
                              }
                              className="mt-0.5 h-5 w-5 accent-[#3B6E5C] disabled:opacity-40"
                            />
                          </label>

                          <label className="flex min-h-[44px] items-start justify-between gap-3 rounded-xl border border-[#DCD9D0] bg-white px-3.5 py-3 cursor-pointer">
                            <div className="space-y-0.5">
                              <span className="block text-xs font-semibold text-[#191817]">
                                Criteria Exempt
                              </span>
                              <span className="block text-[11px] text-[#6E6A63]">
                                Waives activity &amp; published series thresholds
                              </span>
                            </div>
                            <input
                              type="checkbox"
                              checked={draft.makerCriteriaExempt}
                              onChange={(e) =>
                                updateProfileDraft(profile, {
                                  makerCriteriaExempt: e.target.checked,
                                })
                              }
                              className="mt-0.5 h-5 w-5 accent-[#3B6E5C]"
                            />
                          </label>

                          <label className="flex min-h-[44px] items-start justify-between gap-3 rounded-xl border border-[#DCD9D0] bg-white px-3.5 py-3 cursor-pointer">
                            <div className="space-y-0.5">
                              <span className="block text-xs font-semibold text-[#191817]">
                                Althing Eligible
                              </span>
                              <span className="block text-[11px] text-[#6E6A63]">
                                Production House Hiring Roster placement
                              </span>
                            </div>
                            <input
                              type="checkbox"
                              checked={draft.studioBridgeEligible}
                              onChange={(e) =>
                                updateProfileDraft(profile, {
                                  studioBridgeEligible: e.target.checked,
                                })
                              }
                              className="mt-0.5 h-5 w-5 accent-[#C84B31]"
                            />
                          </label>
                        </div>

                        {/* Tier + Curator Notes */}
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                          <label className="md:col-span-4 block space-y-1.5">
                            <span className="block text-xs font-semibold text-[#191817]">
                              Creator Tier
                            </span>
                            <select
                              value={draft.tier}
                              onChange={(e) =>
                                updateProfileDraft(profile, {
                                  tier: e.target.value as CreatorTier,
                                })
                              }
                              className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
                            >
                              {TIER_OPTIONS.map((tierOption) => (
                                <option key={tierOption} value={tierOption}>
                                  {TIER_LABELS[tierOption]}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="md:col-span-8 block space-y-1.5">
                            <span className="block text-xs font-semibold text-[#191817]">
                              Curator Notes (Internal Governance Log)
                            </span>
                            <textarea
                              rows={2}
                              value={draft.curatorNotes}
                              onChange={(e) =>
                                updateProfileDraft(profile, { curatorNotes: e.target.value })
                              }
                              placeholder="Festival accreditation, Althing referral notes, or exemption rationale..."
                              className="w-full rounded-xl border border-[#DCD9D0] bg-white p-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                            />
                          </label>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E2DFD7] pt-3">
                          <button
                            type="button"
                            onClick={() =>
                              setProfileDrafts((prev) => ({
                                ...prev,
                                [rowKey]: buildDraftFromProfile(profile),
                              }))
                            }
                            className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#6E6A63] hover:border-[#191817] hover:text-[#191817] transition-colors"
                          >
                            Reset Draft
                          </button>

                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() => void handleSaveGovernance(profile)}
                            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60 transition-opacity"
                          >
                            {isSaving ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                              <Save className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span>Save Governance</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: CREATOR CLAIM LEDGER */}
      {activeTab === 'ledger' && (
        <section aria-label="Creator Claim Ledger" className="space-y-4">
          {filteredCreators.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#6E6A63]">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  {creatorList.length === 0
                    ? 'No creators seeded yet'
                    : 'No creators match this filter'}
                </h2>
                <p className="mx-auto max-w-md text-xs text-[#6E6A63]">
                  {creatorList.length === 0
                    ? 'Seed an unclaimed creator channel in the Concierge Studio to mint an invitation link.'
                    : 'Clear your search or switch claim status chips to inspect all creators.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {creatorList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setLedgerFilter('all');
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:border-[#191817]"
                  >
                    Reset Filters
                  </button>
                )}
                <Link
                  href="/curator/concierge"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  New Concierge Series
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredCreators.map((creator) => {
                const claimStatus = resolveClaimStatus(creator, referenceNowMs);
                const isMinting = mintingCreatorIds.has(creator.id);
                const xSlug = sanitizeSocialSlug(creator.x_handle);
                const redditSlug = sanitizeSocialSlug(creator.reddit_handle);
                const hasValidYoutube = isSafeExternalHttpUrl(creator.youtube_channel_url);
                const leadSeriesTitle = leadSeriesTitleByCreator.get(creator.id) ?? null;
                const urlCopyKey = `url:${creator.id}`;
                const dmCopyKey = `dm:${creator.id}`;
                const initials = creator.display_name.slice(0, 2).toUpperCase();

                return (
                  <article
                    key={creator.id}
                    className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(25,24,23,0.04)] space-y-4"
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      {/* Creator Identity & Social Handles */}
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-sm font-semibold text-[#191817]">
                          <SafeImage
                            src={creator.avatar_url}
                            alt={creator.display_name}
                            className="h-full w-full object-cover"
                            fallback={<span>{initials}</span>}
                          />
                        </div>

                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-serif text-lg font-medium text-[#191817]">
                              {creator.display_name}
                            </h2>
                            <Link
                              href={`/creator/${creator.handle}`}
                              className="text-xs font-medium text-[#6E6A63] hover:text-[#C84B31] transition-colors"
                            >
                              @{creator.handle}
                            </Link>
                            <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                              {TIER_LABELS[creator.tier]}
                            </span>
                            {creator.usco_verified && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                                <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                                USCO
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E6A63]">
                            <span className="text-[11px] font-medium text-[#191817] tabular-nums">
                              {creator.series_count}{' '}
                              {creator.series_count === 1 ? 'series' : 'series'}
                            </span>
                            {xSlug && (
                              <a
                                href={`https://x.com/${encodeURIComponent(xSlug)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 hover:text-[#191817] underline decoration-[#E2DFD7] underline-offset-2"
                              >
                                X: @{xSlug}
                              </a>
                            )}
                            {redditSlug && (
                              <a
                                href={`https://www.reddit.com/user/${encodeURIComponent(redditSlug)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 hover:text-[#191817] underline decoration-[#E2DFD7] underline-offset-2"
                              >
                                Reddit: u/{redditSlug}
                              </a>
                            )}
                            {hasValidYoutube && creator.youtube_channel_url && (
                              <a
                                href={creator.youtube_channel_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 hover:text-[#191817] underline decoration-[#E2DFD7] underline-offset-2"
                              >
                                YouTube
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            )}
                            {!xSlug && !redditSlug && !hasValidYoutube && (
                              <span>No social handles recorded</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Claim Status Pill */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {claimStatus === 'claimed' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-xs font-semibold text-[#3B6E5C] tabular-nums">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Claimed
                            {creator.claim_claimed_at
                              ? ` · ${formatUtcShortDate(creator.claim_claimed_at)}`
                              : ''}
                          </span>
                        )}

                        {claimStatus === 'active_link' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#191817] px-3 py-1 text-xs font-semibold text-[#FAF9F6] tabular-nums">
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Active Link · Exp {formatUtcShortDate(creator.claim_expires_at)}
                          </span>
                        )}

                        {claimStatus === 'expired' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#C84B31]/10 px-3 py-1 text-xs font-semibold text-[#C84B31] tabular-nums">
                            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            Expired · {formatUtcShortDate(creator.claim_expires_at)}
                          </span>
                        )}

                        {claimStatus === 'no_link' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#6E6A63]">
                            No Claim Link Yet
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Claim Token URL Preview + Outreach Controls */}
                    <div className="flex flex-col gap-3 border-t border-[#E2DFD7] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                      {creator.is_claimed ? (
                        <>
                          <p className="text-xs text-[#6E6A63]">
                            Creator has verified ownership and can manage episodes &amp; Show Bibles directly in Creator Studio.
                          </p>
                          <Link
                            href={`/creator/${creator.handle}`}
                            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors shrink-0"
                          >
                            <span>View Channel</span>
                            <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                          </Link>
                        </>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1">
                            {creator.claim_url ? (
                              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-[11px] font-medium text-[#191817] break-all tabular-nums">
                                {creator.claim_url}
                              </div>
                            ) : (
                              <p className="text-xs text-[#6E6A63]">
                                Mint a 30-day single-use claim link to invite @{creator.handle} on X or Reddit.
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={isMinting}
                              onClick={() => handleMintOrRotateToken(creator)}
                              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity disabled:opacity-60"
                            >
                              {isMinting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>
                                {creator.claim_token
                                  ? 'Rotate Claim Link'
                                  : 'Mint 30-Day Claim Link'}
                              </span>
                            </button>

                            {creator.claim_url && creator.claim_token && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyToClipboard(
                                      creator.claim_url ?? '',
                                      urlCopyKey,
                                      'Claim URL'
                                    )
                                  }
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
                                >
                                  {copiedKey === urlCopyKey ? (
                                    <>
                                      <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                                      <span className="text-[#3B6E5C]">Copied!</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                                      <span>Copy Claim URL</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    copyToClipboard(
                                      buildOutreachDm(creator, leadSeriesTitle),
                                      dmCopyKey,
                                      'Outreach DM'
                                    )
                                  }
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:border-[#C84B31] hover:text-[#C84B31] transition-colors"
                                >
                                  {copiedKey === dmCopyKey ? (
                                    <>
                                      <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                                      <span className="text-[#3B6E5C]">DM Copied!</span>
                                    </>
                                  ) : (
                                    <>
                                      <MessageSquare className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                                      <span>Copy Outreach DM</span>
                                    </>
                                  )}
                                </button>

                                <Link
                                  href={`/claim/${creator.claim_token}`}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#6E6A63] hover:border-[#191817] hover:text-[#191817] transition-colors"
                                >
                                  <span>Preview</span>
                                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                </Link>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: ALTHING · OATHRING TRIAGE DESK */}
      {activeTab === 'briefs' && (
        <section aria-label="Althing · Oathring Desk" className="space-y-4">
          {filteredBriefs.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center space-y-4 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                <Briefcase className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  {!schema0009Applied
                    ? 'Migration 0009 required for Althing · Oathrings'
                    : briefsList.length === 0
                      ? 'No Althing Oathrings submitted yet'
                      : 'No Oathrings match this filter'}
                </h2>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-[#6E6A63]">
                  {!schema0009Applied
                    ? 'Apply 0009_studio_bridge_and_briefs.sql in Supabase SQL Editor to store incoming studio, agency, and private patron Oathrings and route them to verified Makers.'
                    : briefsList.length === 0
                      ? 'Incoming Oathring proposals from /roster (The Althing) and Director Pitch Sheets will appear here for Curator vetting, direct Maker dispatch, or Open Althing Board publication.'
                      : 'Adjust your search query or reset status filter chips to review all Oathrings.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {!schema0009Applied && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        MIGRATION_0009_SQL,
                        'migration-0009',
                        '0009 SQL Migration'
                      )
                    }
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    {copiedKey === 'migration-0009' ? (
                      <>
                        <Check className="h-4 w-4 text-[#E6EFEA]" aria-hidden="true" />
                        <span>Copied 0009 SQL!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" aria-hidden="true" />
                        <span>Copy 0009 SQL (Studio Bridge &amp; Briefs)</span>
                      </>
                    )}
                  </button>
                )}
                {briefsList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setBriefFilter('all');
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:border-[#191817]"
                  >
                    Reset Filters
                  </button>
                )}
                <Link
                  href="/roster"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:border-[#191817]"
                >
                  <span>Preview Director Roster</span>
                  <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredBriefs.map((brief) => {
                const baseStatusMeta = BRIEF_STATUS_LABELS[brief.status];
                const statusMeta = baseStatusMeta
                  ? {
                      ...baseStatusMeta,
                      label: OATHRING_STATUS_COPY[brief.status] ?? baseStatusMeta.label,
                    }
                  : {
                      label: brief.status,
                      badgeClass: 'border-[#E2DFD7] bg-[#F1EFEA] text-[#6E6A63]',
                    };
                const budgetLabel =
                  BUDGET_BAND_LABELS[brief.budget_band] ?? brief.budget_band;
                const timelineLabel =
                  TIMELINE_WINDOW_LABELS[brief.timeline_window] ?? brief.timeline_window;
                const draft = getBriefDraft(brief);
                const isPending = triagePendingIds.has(brief.id);
                const feedback = briefFeedbackById[brief.id];
                const safeWebsiteUrl =
                  brief.company_website && isSafeExternalHttpUrl(brief.company_website)
                    ? brief.company_website
                    : null;
                const emailCopyKey = `brief-email:${brief.id}`;
                const hasCompliancePills =
                  brief.requires_usco_dossier ||
                  brief.requires_eu_art50_manifest ||
                  brief.requires_nle_otio_stems;

                return (
                  <article
                    key={brief.id}
                    className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_2px_12px_rgba(25,24,23,0.04)] space-y-5"
                  >
                    {/* Header Row: Ref Code, Status, Category, Timestamp */}
                    <div className="flex flex-col gap-3 border-b border-[#E2DFD7] pb-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#191817] tabular-nums">
                            {brief.reference_code}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          <span className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                            {brief.project_category}
                          </span>
                          <span className="text-[11px] text-[#6E6A63] tabular-nums">
                            Received {formatUtcTimestamp(brief.created_at)}
                          </span>
                        </div>

                        <h2 className="font-serif text-xl sm:text-2xl font-medium leading-snug text-[#191817]">
                          {brief.project_title}
                        </h2>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span className="rounded-full bg-[#191817] px-3 py-1 text-xs font-semibold text-[#FAF9F6] tabular-nums">
                          {budgetLabel}
                        </span>
                        <span className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-xs font-medium text-[#191817] tabular-nums">
                          {timelineLabel}
                        </span>
                      </div>
                    </div>

                    {/* Agency & Curator-Only Contact Grid */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                          Company &amp; Contact
                        </span>
                        <p className="truncate text-sm font-semibold text-[#191817]">
                          {brief.company_name}
                        </p>
                        <p className="truncate text-xs text-[#6E6A63]">{brief.contact_name}</p>
                        {safeWebsiteUrl && (
                          <a
                            href={safeWebsiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[28px] max-w-full items-center gap-1 text-xs font-medium text-[#C84B31] hover:underline"
                          >
                            <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{safeWebsiteUrl}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                        )}
                      </div>

                      <div className="min-w-0 rounded-xl border border-[#C84B31]/25 bg-[#F9ECE8]/60 p-3.5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#C84B31]">
                            <Mail className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Work Email · Curator-Only
                          </span>
                        </div>
                        <p className="break-all text-xs font-semibold text-[#191817]">
                          {brief.work_email}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            copyToClipboard(
                              brief.work_email,
                              emailCopyKey,
                              `Work email for ${brief.company_name}`
                            )
                          }
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-white px-3.5 text-[11px] font-semibold text-[#191817] hover:border-[#191817] transition-colors"
                        >
                          {copiedKey === emailCopyKey ? (
                            <>
                              <Check className="h-3 w-3 text-[#3B6E5C]" aria-hidden="true" />
                              <span className="text-[#3B6E5C]">Copied Email</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3 text-[#6E6A63]" aria-hidden="true" />
                              <span>Copy Email</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2 sm:col-span-2 lg:col-span-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                          Compliance &amp; Routing
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {brief.requires_usco_dossier && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                              USCO
                            </span>
                          )}
                          {brief.requires_eu_art50_manifest && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                              <BadgeCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                              EU Art. 50
                            </span>
                          )}
                          {brief.requires_nle_otio_stems && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                              .OTIO Stems
                            </span>
                          )}
                          {!hasCompliancePills && (
                            <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                              Standard Clearance
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#6E6A63]">
                          Assigned:{' '}
                          <span className="font-semibold text-[#191817]">
                            {brief.target_creator_handle
                              ? `@${brief.target_creator_handle}${
                                  brief.target_creator_name
                                    ? ` (${brief.target_creator_name})`
                                    : ''
                                }`
                              : brief.status === 'open_guild_board'
                                ? 'Open Guild Board'
                                : 'Unassigned'}
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Brief Summary, Deliverables & Preferred Tools */}
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      <div className="min-w-0 space-y-2 lg:col-span-7">
                        <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                          Brief Summary
                        </span>
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#191817]">
                          {brief.brief_summary}
                        </p>
                      </div>

                      <div className="min-w-0 space-y-3 lg:col-span-5">
                        <div className="space-y-1.5">
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                            Deliverables Spec
                          </span>
                          <p className="whitespace-pre-wrap rounded-xl border border-[#E2DFD7] bg-[#F1EFEA] px-3.5 py-2.5 text-xs leading-relaxed text-[#191817]">
                            {brief.deliverables_spec.trim() || 'No deliverable specs listed.'}
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                            Preferred Tools
                          </span>
                          {brief.preferred_tools.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {brief.preferred_tools.map((tool) => (
                                <span
                                  key={tool}
                                  className="rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]"
                                >
                                  {tool}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-[#6E6A63]">Tool-agnostic</p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Maker Response Note (if present) */}
                    {brief.maker_response_note && brief.maker_response_note.trim().length > 0 && (
                      <div className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 py-3 space-y-1">
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#3B6E5C]">
                          Maker Response Note
                        </span>
                        <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#191817]">
                          {brief.maker_response_note}
                        </p>
                      </div>
                    )}

                    {/* Curator Triage Controls */}
                    <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 sm:p-5 space-y-4">
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                        <label className="min-w-0 space-y-1.5 lg:col-span-5">
                          <span className="block text-xs font-semibold text-[#191817]">
                            Target Maker
                          </span>
                          <select
                            value={draft.targetCreatorId}
                            disabled={isPending}
                            onChange={(e) =>
                              updateBriefDraft(brief, {
                                targetCreatorId: e.target.value,
                              })
                            }
                            className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:outline-none disabled:opacity-60"
                          >
                            <option value="">Select a creator for dispatch...</option>
                            {eligibleCreatorOptions.map((opt) => (
                              <option key={opt.creatorId} value={opt.creatorId}>
                                {opt.displayName}
                                {opt.handle ? ` (@${opt.handle})` : ''}
                                {opt.studioBridgeEligible ? ' · Althing' : ''}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="min-w-0 space-y-1.5 lg:col-span-7">
                          <span className="block text-xs font-semibold text-[#191817]">
                            Curator Triage Notes
                          </span>
                          <textarea
                            rows={2}
                            value={draft.triageNotes}
                            disabled={isPending}
                            onChange={(e) =>
                              updateBriefDraft(brief, {
                                triageNotes: e.target.value,
                              })
                            }
                            placeholder="Internal vetting notes, budget verification, or dispatch context..."
                            className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 py-2.5 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none disabled:opacity-60"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleTriageBrief(brief, 'dispatched_to_maker')}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60 transition-opacity"
                        >
                          {isPending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Dispatch to Maker</span>
                        </button>

                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleTriageBrief(brief, 'open_guild_board')}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/35 bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C] hover:bg-[#DCE9E2] disabled:opacity-60 transition-colors"
                        >
                          <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Post to Open Guild Board</span>
                        </button>

                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleTriageBrief(brief, 'awarded')}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-4 text-xs font-semibold text-[#C84B31] hover:bg-[#C84B31]/15 disabled:opacity-60 transition-colors"
                        >
                          <Award className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Mark Awarded</span>
                        </button>

                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleTriageBrief(brief, 'spam_archived')}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-medium text-[#6E6A63] hover:border-[#191817] hover:text-[#191817] disabled:opacity-60 transition-colors"
                        >
                          <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Archive</span>
                        </button>

                        {isPending && (
                          <span className="inline-flex items-center gap-1.5 text-xs text-[#6E6A63]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>Updating brief...</span>
                          </span>
                        )}
                      </div>

                      {feedback && (
                        <div
                          role={feedback.kind === 'error' ? 'alert' : 'status'}
                          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                            feedback.kind === 'success'
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
                          }`}
                        >
                          {feedback.kind === 'success' ? (
                            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                          ) : (
                            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          <span>{feedback.message}</span>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 5: AFFILIATE TELEMETRY */}
      {activeTab === 'telemetry' && (
        <section aria-label="Affiliate Tool Telemetry" className="space-y-4">
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_2px_12px_rgba(25,24,23,0.04)] space-y-5">
            <div className="flex flex-col gap-3 border-b border-[#E2DFD7] pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                  <h2 className="font-serif text-xl font-medium text-[#191817]">
                    Outbound Tool Telemetry
                  </h2>
                </div>
                <p className="text-xs text-[#6E6A63]">
                  Aggregated referral clicks logged via <span className="font-semibold text-[#191817]">/api/out</span> across Show Bibles and creator channels.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#ECE9E1] px-3.5 py-1.5 text-xs font-semibold text-[#191817] tabular-nums">
                  {totalTelemetryClicks} total clicks
                </span>
                <span className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-1.5 text-xs font-medium text-[#6E6A63] tabular-nums">
                  {telemetryTools.length} active tools
                </span>
              </div>
            </div>

            {filteredTelemetryTools.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-8 text-center space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white border border-[#E2DFD7] text-[#6E6A63]">
                  <BarChart3 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-serif text-lg font-medium text-[#191817]">
                    {telemetryTools.length === 0
                      ? 'No outbound tool clicks recorded yet'
                      : 'No tool telemetry matches your search'}
                  </h3>
                  <p className="mx-auto max-w-md text-xs text-[#6E6A63]">
                    {telemetryTools.length === 0
                      ? 'When viewers click Production Stack tool links in Show Bibles, /api/out records each outbound redirect into affiliate_clicks.'
                      : 'Clear the search field to inspect all recorded tool click counts.'}
                  </p>
                </div>
                {telemetryTools.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:border-[#191817]"
                  >
                    Clear Search
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {filteredTelemetryTools.map((toolRow) => {
                  const pct =
                    maxTelemetryClicks > 0
                      ? Math.max(4, Math.round((toolRow.clicks / maxTelemetryClicks) * 100))
                      : 0;
                  const sharePct =
                    totalTelemetryClicks > 0
                      ? Math.round((toolRow.clicks / totalTelemetryClicks) * 100)
                      : 0;
                  const displayName = formatToolDisplayName(toolRow.toolSlug);

                  return (
                    <div
                      key={toolRow.toolSlug}
                      className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-serif text-base font-medium text-[#191817]">
                            {displayName}
                          </span>
                          <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                            {toolRow.toolSlug}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-xs tabular-nums">
                          <span className="text-[#6E6A63]">{sharePct}% share</span>
                          <span className="rounded-full bg-[#191817] px-3 py-1 font-semibold text-[#FAF9F6]">
                            {toolRow.clicks} {toolRow.clicks === 1 ? 'click' : 'clicks'}
                          </span>
                        </div>
                      </div>

                      <div
                        aria-hidden="true"
                        className="h-2.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]"
                      >
                        <div
                          className="h-full rounded-full bg-[#C84B31] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Registered Affiliate Catalog Reference */}
            <div className="border-t border-[#E2DFD7] pt-4 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                Registered /api/out Tool Slugs
              </p>
              <div className="flex flex-wrap gap-2">
                {Object.values(AFFILIATE_TOOLS).map((tool) => {
                  const matched = telemetryTools.find((row) => row.toolSlug === tool.slug);
                  return (
                    <span
                      key={tool.slug}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-[11px] text-[#191817] tabular-nums"
                    >
                      <span className="font-semibold">{tool.name}</span>
                      <span className="text-[#6E6A63]">· {tool.slug}</span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#191817]">
                        {matched?.clicks ?? 0}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Phase 10: Weekly Hooked Digest Dry Run Preview */}
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_2px_12px_rgba(25,24,23,0.04)] space-y-4">
            <div className="flex flex-col gap-3 border-b border-[#E2DFD7] pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Mail className="h-4 w-4 text-[#C84B31] shrink-0" aria-hidden="true" />
                  <h2 className="font-serif text-xl font-medium text-[#191817]">
                    Weekly Hooked Telemetry Digest
                  </h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                      schema0010Applied
                        ? 'border border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'bg-[#ECE9E1] text-[#6E6A63]'
                    }`}
                  >
                    {schema0010Applied ? '0010 Ready' : 'Pre-0010 Preview'}
                  </span>
                </div>
                <p className="text-xs text-[#6E6A63] leading-relaxed">
                  Trigger a non-sending dry run of <span className="font-semibold text-[#191817]">/api/cron/hooked-digest?dryRun=true</span> to inspect evaluated creators, 7-day metrics, and email subjects before scheduling Resend delivery.
                </p>
              </div>

              <button
                type="button"
                disabled={runningDigestPreview}
                onClick={() => void handlePreviewHookedDigest()}
                className="inline-flex min-h-[44px] w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity"
              >
                {runningDigestPreview ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                )}
                <span>
                  {runningDigestPreview
                    ? 'Running Dry Run...'
                    : 'Preview Weekly Hooked Digest (Dry Run)'}
                </span>
              </button>
            </div>

            {digestPreviewError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] px-4 py-3 text-xs font-medium text-[#C84B31]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0">{digestPreviewError}</span>
              </div>
            )}

            {digestPreviewReport && (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 sm:p-5 space-y-4 min-w-0">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
                  <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-white p-3 space-y-0.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Evaluated Creators
                    </p>
                    <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                      {digestPreviewReport.evaluatedCreators}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-white p-3 space-y-0.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Queued / Sent
                    </p>
                    <p className="font-serif text-2xl font-medium text-[#3B6E5C] tabular-nums">
                      {digestPreviewReport.queuedOrSentCount}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-white p-3 space-y-0.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Skipped
                    </p>
                    <p className="font-serif text-2xl font-medium text-[#6E6A63] tabular-nums">
                      {digestPreviewReport.skippedCount}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-white p-3 space-y-0.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      Delivery Mode
                    </p>
                    <p className="text-xs font-semibold text-[#191817] pt-1">
                      {digestPreviewReport.dryRun ? 'Dry Run (No Email Sent)' : 'Live Resend'}
                      {' · '}
                      <span className="text-[#6E6A63]">
                        {digestPreviewReport.resendConfigured
                          ? 'Resend configured'
                          : 'Resend not configured'}
                      </span>
                    </p>
                  </div>
                </div>

                {!digestPreviewReport.schema0010Applied && (
                  <p className="rounded-lg border border-[#DCD9D0] bg-[#ECE9E1] px-3 py-2 text-xs text-[#6E6A63]">
                    Note: Migration 0010 is not yet applied in Postgres; digest log rows and opt-in filters activate once 0010 is installed.
                  </p>
                )}

                {digestPreviewReport.previews.length === 0 ? (
                  <div className="rounded-xl border border-[#E2DFD7] bg-white px-4 py-6 text-center text-xs text-[#6E6A63]">
                    No eligible creator previews returned for this dry run.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] tabular-nums">
                      Digest Previews ({digestPreviewReport.previews.length})
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 min-w-0">
                      {digestPreviewReport.previews.map((preview, idx) => (
                        <article
                          key={`${preview.creatorHandle}-${idx}`}
                          className="min-w-0 rounded-xl border border-[#E2DFD7] bg-white p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                              <p className="truncate font-serif text-base font-medium text-[#191817]">
                                {preview.creatorDisplayName}
                              </p>
                              <p className="truncate text-xs text-[#6E6A63]">
                                @{preview.creatorHandle}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#6E6A63]">
                              {preview.deliveryMode === 'resend_live'
                                ? 'Live Resend'
                                : 'Dry Run Logged'}
                            </span>
                          </div>

                          <p className="rounded-lg border border-[#E2DFD7]/80 bg-[#F6F4EF] px-3 py-2 text-xs font-medium text-[#191817] break-words">
                            {preview.subject}
                          </p>

                          <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                            <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[#191817]">
                              {preview.metrics.affiliateClicks7d} clicks
                            </span>
                            <span className="rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[#3B6E5C]">
                              {preview.metrics.endorsements7d} endorsements
                            </span>
                            <span className="rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[#C84B31]">
                              {preview.metrics.newSubscribers7d} new alerts
                            </span>
                            <span className="rounded-full bg-[#F1EFEA] px-2.5 py-0.5 text-[#6E6A63]">
                              {preview.metrics.lorePosts7d} lore
                            </span>
                            <span className="rounded-full bg-[#F1EFEA] px-2.5 py-0.5 text-[#6E6A63]">
                              {preview.metrics.pilotGreenlights7d} greenlights
                            </span>
                          </div>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
