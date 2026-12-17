'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Check,
  Clapperboard,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  X,
} from 'lucide-react';
import type { CreatorTier } from '@/lib/types/database.types';
import type {
  AdminCreatorRow,
  AdminDashboardSnapshot,
  AdminMintTokenResult,
  AdminSeriesPatchPayload,
  AdminSeriesPatchResponse,
  AdminSeriesRow,
  ApiErrorResponse,
} from '@/lib/types/phase1-admin-claim.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';

interface AdminControlRoomProps {
  initialSnapshot: AdminDashboardSnapshot;
  adminEmail: string;
}

type ActiveTab = 'queue' | 'ledger';
type QueueFilter = 'all' | 'published' | 'drafts' | 'featured' | 'unclaimed';
type LedgerFilter = 'all' | 'unclaimed' | 'active_link' | 'expired' | 'claimed';
type ModerationField = keyof AdminSeriesPatchPayload;
type ClaimStatusKind = 'claimed' | 'active_link' | 'expired' | 'no_link';

const TIER_LABELS: Record<CreatorTier, string> = {
  free: 'Free',
  founding_15: 'Founding 15',
  pro_auteur: 'Pro Auteur',
  studio: 'Studio',
};

const FORMAT_LABELS: Record<AdminSeriesRow['format_type'], string> = {
  serialized: 'Serialized',
  anthology: 'Anthology',
  character_hub: 'Character Hub',
};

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
            <span className="font-mono text-[9px] uppercase tracking-wider">
              {aspectRatio}
            </span>
          </div>
        }
      />
    </div>
  );
}

export function AdminControlRoom({
  initialSnapshot,
  adminEmail,
}: AdminControlRoomProps) {
  const router = useRouter();
  const [seriesList, setSeriesList] = useState<AdminSeriesRow[]>(initialSnapshot.series);
  const [creatorList, setCreatorList] = useState<AdminCreatorRow[]>(initialSnapshot.creators);
  const [activeTab, setActiveTab] = useState<ActiveTab>('queue');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingSeriesOps, setPendingSeriesOps] = useState<Set<string>>(() => new Set());
  const [mintingCreatorIds, setMintingCreatorIds] = useState<Set<string>>(() => new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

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

  const handleRefresh = () => {
    setIsRefreshing(true);
    setErrorBanner(null);
    router.refresh();
    window.setTimeout(() => {
      setIsRefreshing(false);
    }, 650);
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

    // Optimistic state flip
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
        'Could not access clipboard automatically. Please inspect and copy the link manually.'
      );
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

  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Editorial Header Bar */}
      <header className="flex flex-col gap-4 border-b border-[#E2DFD7] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 font-mono text-[11px] font-medium uppercase tracking-wider text-[#6E6A63]">
              <Sparkles className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
              Phase 1 · Concierge Ops
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3 py-1 text-[11px] font-semibold text-[#3B6E5C]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Founder: {adminEmail}
            </span>
          </div>

          <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
            Founder Control Room
          </h1>
          <p className="text-sm text-[#6E6A63]">
            Curate Showcase visibility, verify USCO authorship provenance, and mint 1-click concierge claim links.{' '}
            <span className="font-mono text-xs text-[#6E6A63]">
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
            href="/admin/concierge"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] shadow-[0_2px_8px_rgba(25,24,23,0.14)] hover:opacity-90 transition-opacity"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New Concierge Series
          </Link>
        </div>
      </header>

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

      {/* 4-Card KPI Strip */}
      <section aria-label="Control Room Summary Metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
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
          <p className="mt-1 font-mono text-[11px] text-[#6E6A63]">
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
          <p className="mt-1 font-mono text-[11px] text-[#6E6A63]">
            spotlighted on Home Folio
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Unclaimed Channels
            </span>
            <Users className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-serif text-3xl font-medium tabular-nums text-[#191817]">
            {liveKpis.unclaimedCreators}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#6E6A63]">
            {liveKpis.claimedCreators} claimed · {liveKpis.totalCreators} total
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
          <p className="mt-1 font-mono text-[11px] text-[#6E6A63]">
            {liveKpis.totalEpisodes} total episodes indexed
          </p>
        </div>
      </section>

      {/* Tabs + Search + Filter Toolbar */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)] space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div
            role="tablist"
            aria-label="Admin Workspaces"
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
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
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
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                  activeTab === 'ledger'
                    ? 'bg-white/15 text-[#FAF9F6]'
                    : 'bg-white text-[#191817]'
                }`}
              >
                {creatorList.length}
              </span>
            </button>
          </div>

          <div className="relative w-full md:w-80">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'queue'
                  ? 'Filter series, slug, @handle, genre...'
                  : 'Filter creator, @handle, X/Reddit...'
              }
              aria-label="Filter control room records"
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

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {activeTab === 'queue'
            ? queueFilterOptions.map((option) => {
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
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${
                          selected ? 'bg-[#C84B31]' : 'bg-[#C84B31]'
                        }`}
                      />
                    )}
                    <span>{option.label}</span>
                    <span className="font-mono text-[10px] opacity-80">
                      {option.count}
                    </span>
                  </button>
                );
              })
            : ledgerFilterOptions.map((option) => {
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
                    <span className="font-mono text-[10px] opacity-80">
                      {option.count}
                    </span>
                  </button>
                );
              })}
        </div>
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
                  href="/admin/concierge"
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
                                <span className="font-mono text-[11px]">
                                  /{row.slug}
                                </span>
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
                              <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#191817]">
                                {row.episode_count}{' '}
                                {row.episode_count === 1 ? 'ep' : 'eps'}
                              </span>
                              <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 font-mono text-[11px] text-[#6E6A63]">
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
                        <p className="font-mono text-[11px] text-[#6E6A63] break-all">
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
                      <span className="rounded-full bg-[#ECE9E1] px-2.5 py-1 font-mono text-[11px] font-medium text-[#191817]">
                        {row.episode_count} {row.episode_count === 1 ? 'ep' : 'eps'}
                      </span>
                      <span className="rounded-full border border-[#E2DFD7] px-2.5 py-1 font-mono text-[11px] text-[#6E6A63]">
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

      {/* TAB 2: CREATOR CLAIM LEDGER */}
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
                  href="/admin/concierge"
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
                              className="font-mono text-xs font-medium text-[#6E6A63] hover:text-[#C84B31] transition-colors"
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
                            <span className="font-mono text-[11px] text-[#191817]">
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
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-xs font-semibold text-[#3B6E5C]">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Claimed
                            {creator.claim_claimed_at
                              ? ` · ${formatUtcShortDate(creator.claim_claimed_at)}`
                              : ''}
                          </span>
                        )}

                        {claimStatus === 'active_link' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#191817] px-3 py-1 text-xs font-semibold text-[#FAF9F6]">
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Active Link · Exp {formatUtcShortDate(creator.claim_expires_at)}
                          </span>
                        )}

                        {claimStatus === 'expired' && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#C84B31]/10 px-3 py-1 text-xs font-semibold text-[#C84B31]">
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
                              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 font-mono text-[11px] text-[#191817] break-all">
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
    </div>
  );
}
