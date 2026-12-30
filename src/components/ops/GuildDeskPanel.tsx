'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  KeyRound,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import {
  MAKER_LEVELS,
  MAKER_LEVEL_NUMBERS,
  PROFILE_CLASS_META,
  type MakerLevel,
  type ProfileClass,
} from '@/lib/constants/classes';
import type { CreatorTier } from '@/lib/types/database.types';
import type { GuildDeskPanelProps } from '@/lib/types/ops-rbac.types';
import type {
  AdminCreatorRow,
  AdminMintTokenResult,
  AdminSeriesPatchResponse,
  AdminSeriesRow,
} from '@/lib/types/phase1-admin-claim.types';
import type {
  CuratorManagedProfileRow,
  CuratorProfileUpdatePayload,
  CuratorProfileUpdateResponse,
} from '@/lib/types/phase3-class-curator.types';

type GuildTab = 'people' | 'editorial' | 'tokens';
type ClassFilter = 'all' | ProfileClass;
type EditorialFilter = 'all' | 'featured' | 'usco_verified' | 'unverified';
type TokenFilter = 'unclaimed' | 'all';

interface ProfileDraft {
  profile_class: ProfileClass;
  maker_level: MakerLevel;
  maker_badge_active: boolean;
  maker_criteria_exempt: boolean;
  studio_bridge_eligible: boolean;
  tier: CreatorTier;
  curator_notes: string;
}

const CREATOR_TIERS: readonly { value: CreatorTier; label: string }[] = [
  { value: 'free', label: 'Free' },
  { value: 'founding_15', label: 'Founding 15' },
  { value: 'pro_auteur', label: 'Pro Auteur' },
  { value: 'studio', label: 'Studio' },
];

function getProfileRowKey(row: CuratorManagedProfileRow): string {
  return row.creatorId ?? row.authUserId ?? row.email ?? row.displayName;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function resolveClaimUrl(creator: AdminCreatorRow, canonicalOrigin: string): string {
  if (creator.claim_url && creator.claim_url.trim().length > 0) {
    return creator.claim_url.trim();
  }
  if (creator.claim_token && creator.claim_token.trim().length > 0) {
    const cleanOrigin = canonicalOrigin.replace(/\/+$/, '');
    return `${cleanOrigin}/claim/${creator.claim_token.trim()}`;
  }
  return '';
}

function buildOutreachDm(
  creator: AdminCreatorRow,
  leadSeriesTitle: string | null,
  claimUrl: string
): string {
  const workMention = leadSeriesTitle
    ? `"${leadSeriesTitle}"`
    : 'your synthetic cinema work';
  return [
    `Hey ${creator.display_name} (@${creator.handle}) — we featured ${workMention} on FableForge, a warm editorial showcase for serialized AI cinema with full Show Bible and USCO human-authorship provenance. Your external video links always stay yours.`,
    '',
    'Claim and manage your Founding channel in one step here:',
    claimUrl,
  ].join('\n');
}

function readApiError(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const maybeErr = (payload as { error?: unknown }).error;
    if (typeof maybeErr === 'string' && maybeErr.trim().length > 0) {
      return maybeErr;
    }
  }
  return fallback;
}

export function GuildDeskPanel({
  session,
  dashboardSnapshot,
  profilesSnapshot,
  openBountiesCount,
  schema0003Applied,
}: GuildDeskPanelProps) {
  const canPromoteMaker = hasCapability(session, 'guild:promote_maker');
  const canFeature = hasCapability(session, 'guild:feature_series');
  const canVerifyUsco = hasCapability(session, 'guild:verify_usco');
  const canMintTokens = hasCapability(session, 'guild:claim_tokens_write');
  const canConciergeCreate = hasCapability(session, 'guild:concierge_create');
  const isReadOnly =
    !canPromoteMaker && !canFeature && !canVerifyUsco && !canMintTokens;

  const [activeTab, setActiveTab] = useState<GuildTab>('people');
  const [profiles, setProfiles] = useState<CuratorManagedProfileRow[]>(
    profilesSnapshot.profiles
  );
  const [seriesRows, setSeriesRows] = useState<AdminSeriesRow[]>(
    dashboardSnapshot.series
  );
  const [creators, setCreators] = useState<AdminCreatorRow[]>(
    dashboardSnapshot.creators
  );

  const [profileSearch, setProfileSearch] = useState('');
  const [classFilter, setClassFilter] = useState<ClassFilter>('all');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [profileDraft, setProfileDraft] = useState<ProfileDraft | null>(null);
  const [savingProfileKey, setSavingProfileKey] = useState<string | null>(null);

  const [editorialSearch, setEditorialSearch] = useState('');
  const [editorialFilter, setEditorialFilter] =
    useState<EditorialFilter>('all');
  const [busySeriesKey, setBusySeriesKey] = useState<string | null>(null);

  const [tokenSearch, setTokenSearch] = useState('');
  const [tokenFilter, setTokenFilter] = useState<TokenFilter>('unclaimed');
  const [mintingCreatorId, setMintingCreatorId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const leadSeriesByCreator = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of seriesRows) {
      if (!map.has(s.creator_id)) {
        map.set(s.creator_id, s.title);
      }
    }
    return map;
  }, [seriesRows]);

  const filteredProfiles = useMemo(() => {
    const query = profileSearch.trim().toLowerCase();
    return profiles.filter((row) => {
      if (classFilter !== 'all' && row.profileClass !== classFilter) {
        return false;
      }
      if (!query) return true;
      return (
        row.displayName.toLowerCase().includes(query) ||
        (row.handle ?? '').toLowerCase().includes(query) ||
        (row.email ?? '').toLowerCase().includes(query)
      );
    });
  }, [profiles, profileSearch, classFilter]);

  const filteredSeries = useMemo(() => {
    const query = editorialSearch.trim().toLowerCase();
    return seriesRows.filter((row) => {
      if (editorialFilter === 'featured' && !row.is_featured) return false;
      if (editorialFilter === 'usco_verified' && !row.usco_verified) return false;
      if (editorialFilter === 'unverified' && row.usco_verified) return false;
      if (!query) return true;
      return (
        row.title.toLowerCase().includes(query) ||
        row.creator_handle.toLowerCase().includes(query) ||
        row.creator_display_name.toLowerCase().includes(query)
      );
    });
  }, [seriesRows, editorialSearch, editorialFilter]);

  const filteredCreators = useMemo(() => {
    const query = tokenSearch.trim().toLowerCase();
    return creators.filter((row) => {
      if (tokenFilter === 'unclaimed' && row.is_claimed) return false;
      if (!query) return true;
      return (
        row.display_name.toLowerCase().includes(query) ||
        row.handle.toLowerCase().includes(query)
      );
    });
  }, [creators, tokenSearch, tokenFilter]);

  const featuredCount = useMemo(
    () => seriesRows.filter((row) => row.is_featured).length,
    [seriesRows]
  );

  const unclaimedCount = useMemo(
    () => creators.filter((row) => !row.is_claimed).length,
    [creators]
  );

  const clearBanners = () => {
    setNoticeBanner(null);
    setErrorBanner(null);
  };

  const openProfileEditor = (row: CuratorManagedProfileRow) => {
    const key = getProfileRowKey(row);
    if (editingKey === key) {
      setEditingKey(null);
      setProfileDraft(null);
      return;
    }
    setEditingKey(key);
    setProfileDraft({
      profile_class: row.profileClass,
      maker_level: row.makerLevel,
      maker_badge_active: row.makerBadgeActive,
      maker_criteria_exempt: row.makerCriteriaExempt,
      studio_bridge_eligible: row.studioBridgeEligible,
      tier: row.tier,
      curator_notes: row.curatorNotes ?? '',
    });
  };

  const handleSaveProfile = async (row: CuratorManagedProfileRow) => {
    if (!canPromoteMaker || !profileDraft) return;
    const key = getProfileRowKey(row);
    clearBanners();
    setSavingProfileKey(key);

    try {
      const payload: CuratorProfileUpdatePayload = {
        creatorId: row.creatorId,
        authUserId: row.authUserId,
        email: row.email,
        displayName: row.displayName,
        profile_class: profileDraft.profile_class,
        maker_level: profileDraft.maker_level,
        maker_badge_active:
          profileDraft.profile_class === 'maker'
            ? profileDraft.maker_badge_active
            : false,
        maker_criteria_exempt: profileDraft.maker_criteria_exempt,
        studio_bridge_eligible: profileDraft.studio_bridge_eligible,
        tier: profileDraft.tier,
        curator_notes: profileDraft.curator_notes.trim() || null,
      };

      const res = await fetch('/api/curator/profiles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(
          readApiError(data, 'Unable to save profile governance updates.')
        );
        return;
      }

      const typed = data as CuratorProfileUpdateResponse;
      setProfiles((prev) =>
        prev.map((item) =>
          getProfileRowKey(item) === key ? typed.profile : item
        )
      );
      setEditingKey(null);
      setProfileDraft(null);
      setNoticeBanner(`Updated class governance for ${typed.profile.displayName}.`);
    } catch (err) {
      console.error('[GuildDeskPanel] profile update failed:', err);
      setErrorBanner('Network error while saving profile changes.');
    } finally {
      setSavingProfileKey(null);
    }
  };

  const handleToggleSeriesFlag = async (
    series: AdminSeriesRow,
    field: 'is_featured' | 'usco_verified'
  ) => {
    if (field === 'is_featured' && !canFeature) return;
    if (field === 'usco_verified' && !canVerifyUsco) return;

    clearBanners();
    const busyKey = `${series.id}:${field}`;
    setBusySeriesKey(busyKey);

    try {
      const nextValue = !series[field];
      const res = await fetch(`/api/admin/series/${series.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: nextValue }),
      });

      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(
          readApiError(data, 'Unable to update series editorial status.')
        );
        return;
      }

      const typed = data as AdminSeriesPatchResponse;
      setSeriesRows((prev) =>
        prev.map((item) =>
          item.id === series.id
            ? {
                ...item,
                is_published: typed.series.is_published,
                is_featured: typed.series.is_featured,
                usco_verified: typed.series.usco_verified,
                updated_at: typed.series.updated_at,
              }
            : item
        )
      );

      setNoticeBanner(
        field === 'is_featured'
          ? `"${series.title}" ${typed.series.is_featured ? 'featured in showcase' : 'removed from featured showcase'}.`
          : `"${series.title}" marked ${typed.series.usco_verified ? 'USCO Verified' : 'Unverified'}.`
      );
    } catch (err) {
      console.error('[GuildDeskPanel] series patch failed:', err);
      setErrorBanner('Network error while updating series flag.');
    } finally {
      setBusySeriesKey(null);
    }
  };

  const handleMintToken = async (creator: AdminCreatorRow) => {
    if (!canMintTokens || creator.is_claimed) return;
    clearBanners();
    setMintingCreatorId(creator.id);

    try {
      const res = await fetch('/api/admin/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creatorId: creator.id,
          expiresInDays: 30,
          rotate: Boolean(creator.claim_token),
        }),
      });

      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(readApiError(data, 'Unable to mint claim token.'));
        return;
      }

      const typed = data as AdminMintTokenResult;
      setCreators((prev) =>
        prev.map((item) =>
          item.id === creator.id
            ? {
                ...item,
                claim_token: typed.claimToken,
                claim_url: typed.claimUrl,
                claim_expires_at: typed.expiresAt,
                claim_claimed_at: typed.claimedAt,
              }
            : item
        )
      );
      setNoticeBanner(
        `Claim link ready for @${creator.handle}. Copy the URL or outreach DM below.`
      );
    } catch (err) {
      console.error('[GuildDeskPanel] token mint failed:', err);
      setErrorBanner('Network error while minting claim token.');
    } finally {
      setMintingCreatorId(null);
    }
  };

  const handleCopy = async (text: string, key: string, label: string) => {
    clearBanners();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setNoticeBanner(`${label} copied to clipboard.`);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2200);
    } catch (err) {
      console.error('[GuildDeskPanel] clipboard copy failed:', err);
      setErrorBanner(
        'Clipboard access was blocked by your browser. Please copy manually.'
      );
    }
  };

  const kpiItems = [
    {
      label: 'Creators',
      mobileLabel: 'Creators',
      value: creators.length,
      valueClass: 'text-[#191817]',
    },
    {
      label: 'Unclaimed',
      mobileLabel: 'Unclaimed',
      value: unclaimedCount,
      valueClass: 'text-[#A63A22]',
    },
    {
      label: 'Featured',
      mobileLabel: 'Featured',
      value: featuredCount,
      valueClass: 'text-[#3B6E5C]',
    },
    {
      label: 'Open Bounties',
      mobileLabel: 'Bounties',
      value: openBountiesCount,
      valueClass: 'text-[#191817]',
    },
  ] as const;

  return (
    <div className="space-y-2 sm:space-y-6">
      <header className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-2.5 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:p-6">
        <div className="flex items-center justify-between gap-2 sm:items-start sm:gap-4">
          <div className="min-w-0">
            <div className="hidden items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#57534E] sm:flex sm:gap-2 sm:text-[11px]">
              <span
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                aria-hidden="true"
              />
              <span>Guild &amp; Concierge</span>
            </div>
            <h1 className="mt-0 font-serif text-lg font-normal leading-tight tracking-tight text-[#191817] sm:mt-2 sm:text-3xl">
              Guild Operations Desk
            </h1>
            <p className="mt-1.5 hidden max-w-2xl text-sm text-[#57534E] sm:block">
              Govern Collector, Patron, and 5-level Maker classes, editorial
              featuring, USCO verification badges, and 1-click channel claim links.
            </p>
          </div>

          {canConciergeCreate ? (
            <Link
              href="/curator/concierge"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-3.5 text-xs font-medium text-[#FAF9F6] transition-colors hover:bg-[#2F2D2A] sm:gap-2 sm:px-5 sm:text-sm"
            >
              <span className="sm:hidden">Concierge</span>
              <span className="hidden sm:inline">Open Concierge Desk</span>
              <ArrowRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3.5 text-xs font-medium text-[#57534E] sm:gap-2 sm:px-5 sm:text-sm"
            >
              <span className="sm:hidden">Concierge</span>
              <span className="hidden sm:inline">Concierge Desk (Locked)</span>
            </span>
          )}
        </div>

        <dl className="mt-1.5 hidden min-w-0 grid-cols-4 gap-1.5 border-t border-[#E2DFD7] pt-1.5 sm:mt-5 sm:grid sm:grid-cols-2 sm:gap-3 sm:pt-4 lg:grid-cols-4">
          {kpiItems.map((item) => (
            <div
              key={item.label}
              className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1 sm:px-3.5 sm:py-2.5"
            >
              <dt className="truncate text-[10px] font-medium text-[#57534E] sm:text-[11px]">
                <span className="sm:hidden">{item.mobileLabel}</span>
                <span className="hidden sm:inline">{item.label}</span>
              </dt>
              <dd
                className={`mt-0.5 text-sm font-semibold tabular-nums sm:text-xl ${item.valueClass}`}
              >
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </header>

      {isReadOnly && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-2.5 text-xs text-[#191817] sm:gap-3 sm:px-4 sm:py-3.5 sm:text-sm"
        >
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[#57534E]" aria-hidden="true" />
          <div>
            <p className="font-semibold">Read-Only Assist Mode</p>
            <p className="mt-0.5 text-[#57534E]">
              Your current staff role can inspect directory records and active
              claim links. Mutation actions are disabled.
            </p>
          </div>
        </div>
      )}

      {noticeBanner && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-2.5 text-sm text-[#3B6E5C] sm:px-4 sm:py-3"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{noticeBanner}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-2xl border border-[#C84B31]/25 bg-[#FBF1EE] px-3 py-2.5 text-sm text-[#A63A22] sm:px-4 sm:py-3"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{errorBanner}</span>
        </div>
      )}

      {/* 3-Tab Navigation */}
      <div
        role="tablist"
        aria-label="Guild desk sections"
        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:gap-2 sm:pb-1"
      >
        {(
          [
            { id: 'people', label: 'People & Classes', count: profiles.length },
            { id: 'editorial', label: 'Editorial & USCO', count: seriesRows.length },
            { id: 'tokens', label: 'Claim Tokens', count: unclaimedCount },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium leading-none transition-colors sm:px-4 sm:text-sm ${
                active
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                  : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
              }`}
            >
              <span className="whitespace-nowrap leading-none">{tab.label}</span>
              <span
                className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none tabular-nums sm:px-2 ${
                  active
                    ? 'bg-[#FAF9F6]/20 text-[#FAF9F6]'
                    : 'bg-[#FFFFFF] text-[#57534E]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PEOPLE & CLASSES */}
      {activeTab === 'people' && (
        <section
          data-primary-work-stage="true"
          aria-label="People and classes"
          className="space-y-3 sm:space-y-4"
        >
          {!schema0003Applied && session.canViewSchemaNotices && (
            <div className="flex flex-col gap-3 rounded-2xl border border-[#C84B31]/25 bg-[#FBF1EE] p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
              <div className="flex items-start gap-2.5 text-sm">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]"
                  aria-hidden="true"
                />
                <p className="text-[#191817]">
                  Migration 0003 is pending. Profile class and Maker level updates
                  are read-only until applied.
                </p>
              </div>
              <Link
                href="/curator/system"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-4 text-xs font-medium text-[#FAF9F6] hover:bg-[#2F2D2A]"
              >
                <span>View Schema Health</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}

          <div className="flex flex-col gap-2 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={profileSearch}
                onChange={(e) => setProfileSearch(e.target.value)}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                placeholder="Search by name, @handle, or email..."
                aria-label="Search profiles"
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-10 pr-4 text-base text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none sm:text-sm"
              />
            </div>

            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {(['all', 'collector', 'patron', 'maker'] as const).map((item) => {
                const active = classFilter === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setClassFilter(item)}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold capitalize transition-colors ${
                      active
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                    }`}
                  >
                    {item === 'all' ? 'All Classes' : PROFILE_CLASS_META[item].label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredProfiles.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6A63]">
              No profiles match your current search and class filter.
            </div>
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-3">
              {filteredProfiles.map((row) => {
                const key = getProfileRowKey(row);
                const isEditing = editingKey === key && profileDraft !== null;
                const isSaving = savingProfileKey === key;

                return (
                  <article
                    key={key}
                    className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(25,24,23,0.03)]"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1]">
                          <SafeImage
                            src={row.avatarUrl}
                            alt={row.displayName}
                            className="h-full w-full object-cover"
                            fallback={
                              <div className="flex h-full w-full items-center justify-center text-xs font-semibold text-[#191817]">
                                {getInitials(row.displayName)}
                              </div>
                            }
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="truncate text-sm font-semibold text-[#191817]">
                              {row.displayName}
                            </h2>
                            <ClassBadgePill
                              profileClass={row.profileClass}
                              makerLevel={row.makerLevel}
                              makerBadgeActive={row.makerBadgeActive}
                              isCurator={row.isCurator}
                            />
                            {row.makerCriteriaExempt && (
                              <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[11px] font-medium text-[#3B6E5C]">
                                Criteria Exempt
                              </span>
                            )}
                            {row.studioBridgeEligible && (
                              <span className="inline-flex items-center rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2 py-0.5 text-[11px] font-medium text-[#A63A22]">
                                Althing Eligible
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E6A63]">
                            {row.handle && <span>@{row.handle}</span>}
                            {row.email && <span className="truncate">{row.email}</span>}
                            <span className="tabular-nums">
                              {row.seriesCount}{' '}
                              {row.seriesCount === 1 ? 'series' : 'series'}
                            </span>
                            <span>{row.isClaimed ? 'Claimed' : 'Unclaimed'}</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openProfileEditor(row)}
                        disabled={!canPromoteMaker && !row.curatorNotes}
                        className={`inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full border px-4 text-xs font-semibold transition-colors ${
                          isEditing
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7] disabled:cursor-not-allowed disabled:opacity-50'
                        }`}
                      >
                        {isEditing
                          ? 'Close Editor'
                          : canPromoteMaker
                            ? 'Edit Class'
                            : 'View Notes'}
                      </button>
                    </div>

                    {isEditing && profileDraft && (
                      <div className="mt-4 space-y-4 border-t border-[#E2DFD7] pt-4">
                        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
                          <label className="min-w-0 space-y-1.5">
                            <span className="block text-xs font-medium text-[#6E6A63]">
                              Profile Class
                            </span>
                            <select
                              value={profileDraft.profile_class}
                              disabled={!canPromoteMaker || !schema0003Applied}
                              onChange={(e) => {
                                const nextClass = e.target.value as ProfileClass;
                                setProfileDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        profile_class: nextClass,
                                        maker_badge_active:
                                          nextClass === 'maker'
                                            ? prev.maker_badge_active
                                            : false,
                                      }
                                    : prev
                                );
                              }}
                              className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-base text-[#191817] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                            >
                              <option value="collector">Collector</option>
                              <option value="patron">Patron</option>
                              <option value="maker">Maker</option>
                            </select>
                          </label>

                          <label className="min-w-0 space-y-1.5">
                            <span className="block text-xs font-medium text-[#6E6A63]">
                              Maker Level
                            </span>
                            <select
                              value={profileDraft.maker_level}
                              disabled={!canPromoteMaker || !schema0003Applied}
                              onChange={(e) => {
                                const nextLevel = Number(e.target.value) as MakerLevel;
                                setProfileDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        maker_level: nextLevel,
                                        maker_badge_active:
                                          prev.profile_class === 'maker' &&
                                          nextLevel >= 2
                                            ? true
                                            : prev.maker_badge_active,
                                      }
                                    : prev
                                );
                              }}
                              className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-base text-[#191817] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                            >
                              {MAKER_LEVEL_NUMBERS.map((lvl) => (
                                <option key={lvl} value={lvl}>
                                  Lv. {lvl} · {MAKER_LEVELS[lvl].title}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="min-w-0 space-y-1.5">
                            <span className="block text-xs font-medium text-[#6E6A63]">
                              Creator Tier
                            </span>
                            <select
                              value={profileDraft.tier}
                              disabled={!canPromoteMaker || !schema0003Applied}
                              onChange={(e) =>
                                setProfileDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        tier: e.target.value as CreatorTier,
                                      }
                                    : prev
                                )
                              }
                              className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-base text-[#191817] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                            >
                              {CREATOR_TIERS.map((t) => (
                                <option key={t.value} value={t.value}>
                                  {t.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-3">
                          <label
                            className={`relative flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-sm text-[#191817] ${
                              !canPromoteMaker ||
                              !schema0003Applied ||
                              profileDraft.profile_class !== 'maker'
                                ? 'cursor-not-allowed opacity-60'
                                : 'cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={profileDraft.maker_badge_active}
                              disabled={
                                !canPromoteMaker ||
                                !schema0003Applied ||
                                profileDraft.profile_class !== 'maker'
                              }
                              onChange={(e) =>
                                setProfileDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        maker_badge_active: e.target.checked,
                                      }
                                    : prev
                                )
                              }
                              className="absolute inset-0 min-h-[44px] w-full cursor-pointer appearance-none rounded-xl text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#191817] disabled:cursor-not-allowed sm:text-sm"
                            />
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                profileDraft.maker_badge_active
                                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                  : 'border-[#B8B2A6] bg-[#FFFFFF]'
                              }`}
                            >
                              {profileDraft.maker_badge_active && (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              )}
                            </span>
                            <span className="pointer-events-none">Maker Badge Active</span>
                          </label>

                          <label
                            className={`relative flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-sm text-[#191817] ${
                              !canPromoteMaker || !schema0003Applied
                                ? 'cursor-not-allowed opacity-60'
                                : 'cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={profileDraft.maker_criteria_exempt}
                              disabled={!canPromoteMaker || !schema0003Applied}
                              onChange={(e) =>
                                setProfileDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        maker_criteria_exempt: e.target.checked,
                                      }
                                    : prev
                                )
                              }
                              className="absolute inset-0 min-h-[44px] w-full cursor-pointer appearance-none rounded-xl text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#191817] disabled:cursor-not-allowed sm:text-sm"
                            />
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                profileDraft.maker_criteria_exempt
                                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                  : 'border-[#B8B2A6] bg-[#FFFFFF]'
                              }`}
                            >
                              {profileDraft.maker_criteria_exempt && (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              )}
                            </span>
                            <span className="pointer-events-none">Criteria Exempt</span>
                          </label>

                          <label
                            className={`relative flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-sm text-[#191817] ${
                              !canPromoteMaker || !schema0003Applied
                                ? 'cursor-not-allowed opacity-60'
                                : 'cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={profileDraft.studio_bridge_eligible}
                              disabled={!canPromoteMaker || !schema0003Applied}
                              onChange={(e) =>
                                setProfileDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        studio_bridge_eligible: e.target.checked,
                                      }
                                    : prev
                                )
                              }
                              className="absolute inset-0 min-h-[44px] w-full cursor-pointer appearance-none rounded-xl text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#191817] disabled:cursor-not-allowed sm:text-sm"
                            />
                            <span
                              aria-hidden="true"
                              className={`pointer-events-none flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                profileDraft.studio_bridge_eligible
                                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                  : 'border-[#B8B2A6] bg-[#FFFFFF]'
                              }`}
                            >
                              {profileDraft.studio_bridge_eligible && (
                                <Check className="h-3 w-3" aria-hidden="true" />
                              )}
                            </span>
                            <span className="pointer-events-none">Althing Eligible</span>
                          </label>
                        </div>

                        <label className="block space-y-1.5">
                          <span className="block text-xs font-medium text-[#6E6A63]">
                            Curator Notes
                          </span>
                          <textarea
                            rows={2}
                            value={profileDraft.curator_notes}
                            disabled={!canPromoteMaker || !schema0003Applied}
                            onChange={(e) =>
                              setProfileDraft((prev) =>
                                prev
                                  ? { ...prev, curator_notes: e.target.value }
                                  : prev
                              )
                            }
                            onFocus={(e) =>
                              e.currentTarget.scrollIntoView({ block: 'nearest' })
                            }
                            placeholder="Optional internal rationale for class promotion or exemption..."
                            className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 py-2.5 text-base text-[#191817] placeholder:text-[#57534E] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                          />
                        </label>

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingKey(null);
                              setProfileDraft(null);
                            }}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-sm font-medium text-[#191817] hover:bg-[#E2DFD7]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={
                              !canPromoteMaker || !schema0003Applied || isSaving
                            }
                            onClick={() => void handleSaveProfile(row)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2F2D2A] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Sparkles className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {isSaving ? 'Saving...' : 'Save Changes'}
                            </span>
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

      {/* TAB 2: EDITORIAL & USCO */}
      {activeTab === 'editorial' && (
        <section
          data-primary-work-stage="true"
          aria-label="Editorial featuring and USCO verification"
          className="space-y-3 sm:space-y-4"
        >
          <div className="flex flex-col gap-2 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={editorialSearch}
                onChange={(e) => setEditorialSearch(e.target.value)}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                placeholder="Search series title or creator @handle..."
                aria-label="Search series"
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-10 pr-4 text-base text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none sm:text-sm"
              />
            </div>

            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'featured', label: 'Featured' },
                  { id: 'usco_verified', label: 'USCO Verified' },
                  { id: 'unverified', label: 'Unverified' },
                ] as const
              ).map((item) => {
                const active = editorialFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setEditorialFilter(item.id)}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold leading-none transition-colors ${
                      active
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredSeries.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6A63]">
              No series match your current editorial filter.
            </div>
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-3">
              {filteredSeries.map((series) => {
                const featureBusy =
                  busySeriesKey === `${series.id}:is_featured`;
                const uscoBusy =
                  busySeriesKey === `${series.id}:usco_verified`;

                return (
                  <article
                    key={series.id}
                    className="flex min-w-0 flex-col gap-4 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(25,24,23,0.03)] lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="flex min-w-0 items-start gap-3.5">
                      <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#ECE9E1]">
                        <SafeImage
                          src={series.poster_url}
                          alt={series.title}
                          className="h-full w-full object-cover"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center text-[11px] font-medium text-[#57534E]">
                              No Poster
                            </div>
                          }
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/series/${series.slug}`}
                            className="inline-flex min-h-[44px] items-center gap-1 font-serif text-lg text-[#191817] hover:underline"
                          >
                            <span>{series.title}</span>
                            <ExternalLink
                              className="h-3.5 w-3.5 shrink-0 text-[#57534E]"
                              aria-hidden="true"
                            />
                          </Link>
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                              series.is_published
                                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#57534E]'
                            }`}
                          >
                            {series.is_published ? 'Published' : 'Unpublished'}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-1 text-xs text-[#6E6A63]">
                          @{series.creator_handle} · {series.episode_count}{' '}
                          {series.episode_count === 1 ? 'episode' : 'episodes'} ·{' '}
                          {series.primary_aspect_ratio}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!canFeature || featureBusy}
                        onClick={() =>
                          void handleToggleSeriesFlag(series, 'is_featured')
                        }
                        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          series.is_featured
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6] hover:bg-[#2F2D2A]'
                            : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                        }`}
                      >
                        <Star className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {featureBusy
                            ? 'Updating...'
                            : series.is_featured
                              ? 'Featured'
                              : 'Feature Series'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={!canVerifyUsco || uscoBusy}
                        onClick={() =>
                          void handleToggleSeriesFlag(series, 'usco_verified')
                        }
                        className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          series.usco_verified
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C] hover:bg-[#D8E7DF]'
                            : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {uscoBusy
                            ? 'Updating...'
                            : series.usco_verified
                              ? 'USCO Verified'
                              : 'Verify USCO'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: CLAIM TOKENS */}
      {activeTab === 'tokens' && (
        <section
          data-primary-work-stage="true"
          aria-label="Creator claim tokens"
          className="space-y-3 sm:space-y-4"
        >
          <div className="flex flex-col gap-2 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={tokenSearch}
                onChange={(e) => setTokenSearch(e.target.value)}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                placeholder="Search creators by name or @handle..."
                aria-label="Search claim token creators"
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-10 pr-4 text-base text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none sm:text-sm"
              />
            </div>

            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  { id: 'unclaimed', label: 'Unclaimed & Concierge' },
                  { id: 'all', label: 'All Creators' },
                ] as const
              ).map((item) => {
                const active = tokenFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTokenFilter(item.id)}
                    className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold leading-none transition-colors ${
                      active
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredCreators.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6A63]">
              No creators match this filter.
            </div>
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-3">
              {filteredCreators.map((creator) => {
                const claimUrl = resolveClaimUrl(
                  creator,
                  dashboardSnapshot.canonicalOrigin
                );
                const leadTitle = leadSeriesByCreator.get(creator.id) ?? null;
                const dmMessage = claimUrl
                  ? buildOutreachDm(creator, leadTitle, claimUrl)
                  : '';
                const urlCopyKey = `url:${creator.id}`;
                const dmCopyKey = `dm:${creator.id}`;
                const isMinting = mintingCreatorId === creator.id;

                return (
                  <article
                    key={creator.id}
                    className="flex min-w-0 flex-col gap-4 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(25,24,23,0.03)]"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1]">
                          <SafeImage
                            src={creator.avatar_url}
                            alt={creator.display_name}
                            className="h-full w-full object-cover"
                            fallback={
                              <div className="flex h-full w-full items-center justify-center text-xs font-semibold text-[#191817]">
                                {getInitials(creator.display_name)}
                              </div>
                            }
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="truncate text-sm font-semibold text-[#191817]">
                              {creator.display_name}
                            </h2>
                            <span className="text-xs text-[#6E6A63]">
                              @{creator.handle}
                            </span>
                            {creator.is_claimed ? (
                              <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                                Claimed
                              </span>
                            ) : claimUrl ? (
                              <span className="inline-flex items-center rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                                Token Ready
                              </span>
                            ) : (
                              <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                                No Active Token
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-[#6E6A63] tabular-nums">
                            {creator.series_count}{' '}
                            {creator.series_count === 1 ? 'series' : 'series'}
                            {creator.is_concierge_seeded
                              ? ' · Concierge-seeded'
                              : ''}
                            {creator.claim_expires_at
                              ? ` · Expires ${formatShortDate(creator.claim_expires_at)}`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!creator.is_claimed && (
                          <button
                            type="button"
                            disabled={!canMintTokens || isMinting}
                            onClick={() => void handleMintToken(creator)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-medium text-[#FAF9F6] transition-colors hover:bg-[#2F2D2A] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {isMinting
                                ? 'Minting...'
                                : claimUrl
                                  ? 'Rotate Token'
                                  : 'Mint Token'}
                            </span>
                          </button>
                        )}

                        {claimUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopy(
                                  claimUrl,
                                  urlCopyKey,
                                  `Claim URL for @${creator.handle}`
                                )
                              }
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
                            >
                              {copiedKey === urlCopyKey ? (
                                <Check
                                  className="h-3.5 w-3.5 text-[#3B6E5C]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>
                                {copiedKey === urlCopyKey
                                  ? 'Copied URL'
                                  : 'Copy Claim URL'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                void handleCopy(
                                  dmMessage,
                                  dmCopyKey,
                                  `Outreach DM for @${creator.handle}`
                                )
                              }
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                            >
                              {copiedKey === dmCopyKey ? (
                                <Check
                                  className="h-3.5 w-3.5 text-[#3B6E5C]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>
                                {copiedKey === dmCopyKey
                                  ? 'Copied DM'
                                  : 'Copy Outreach DM'}
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {claimUrl && (
                      <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2 text-xs text-[#57534E] break-all tabular-nums">
                        {claimUrl}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      <dl
        aria-label="Guild summary metrics"
        className="grid min-w-0 grid-cols-4 gap-1.5 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-2.5 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:hidden"
      >
        {kpiItems.map((item) => (
          <div
            key={item.label}
            className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1"
          >
            <dt className="truncate text-[10px] font-medium text-[#57534E]">
              {item.mobileLabel}
            </dt>
            <dd
              className={`mt-0.5 text-sm font-semibold tabular-nums ${item.valueClass}`}
            >
              {item.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
