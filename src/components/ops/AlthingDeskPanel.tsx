'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Database,
  ExternalLink,
  Handshake,
  Loader2,
  Lock,
  Save,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import {
  BRIEF_STATUS_LABELS,
  BUDGET_BAND_LABELS,
  MIGRATION_0009_SQL,
  TIMELINE_WINDOW_LABELS,
} from '@/lib/studio-bridge/roster-compiler';
import type { AlthingDeskPanelProps } from '@/lib/types/ops-rbac.types';
import type {
  CuratorBriefTriagePayload,
  StudioBriefStatus,
  StudioProjectBrief,
} from '@/lib/types/phase9-studio-bridge.types';

type AlthingTab = 'briefs' | 'roster';
type StatusFilter = 'all' | StudioBriefStatus;
type RosterFilter = 'all' | 'eligible' | 'pending' | 'with_channel';

interface BriefDraft {
  status: StudioBriefStatus;
  targetCreatorId: string;
  notes: string;
}

interface ActionBanner {
  tone: 'success' | 'error';
  message: string;
}

const BRIEF_STATUS_ORDER: readonly StudioBriefStatus[] = [
  'pending_curator',
  'dispatched_to_maker',
  'open_guild_board',
  'in_discussion',
  'awarded',
  'declined',
  'spam_archived',
];

const ACTIVE_OATHRING_STATUSES = new Set<StudioBriefStatus>([
  'dispatched_to_maker',
  'open_guild_board',
  'in_discussion',
]);

function buildInitialDrafts(
  briefs: readonly StudioProjectBrief[]
): Record<string, BriefDraft> {
  const drafts: Record<string, BriefDraft> = {};
  for (const brief of briefs) {
    drafts[brief.id] = {
      status: brief.status,
      targetCreatorId: brief.target_creator_id ?? '',
      notes: brief.curator_triage_notes ?? '',
    };
  }
  return drafts;
}

function formatUtcDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return 'Unknown date';
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsed);
}

function getSafeWebsiteUrl(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch (err) {
    console.warn('[AlthingDeskPanel] Invalid company website URL skipped:', err);
    return null;
  }
}

function getInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((segment) => segment.length > 0);
  if (parts.length === 0) return 'FF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function parseJsonRecord(text: string): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch (err) {
    console.warn('[AlthingDeskPanel] Non-JSON API response received:', err);
    return null;
  }
}

export function AlthingDeskPanel({
  session,
  initialBriefs,
  rosterCandidates,
  schema0009Applied,
}: AlthingDeskPanelProps) {
  const canTriageBriefs = hasCapability(session, 'althing:triage_briefs');
  const canToggleEligibility = hasCapability(session, 'althing:toggle_eligibility');

  const [activeTab, setActiveTab] = useState<AlthingTab>('briefs');
  const [briefs, setBriefs] = useState<StudioProjectBrief[]>(initialBriefs);
  const [briefDrafts, setBriefDrafts] = useState<Record<string, BriefDraft>>(() =>
    buildInitialDrafts(initialBriefs)
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [briefSearch, setBriefSearch] = useState('');
  const [savingBriefId, setSavingBriefId] = useState<string | null>(null);
  const [briefBanner, setBriefBanner] = useState<ActionBanner | null>(null);
  const [copied0009, setCopied0009] = useState(false);

  const [rosterRows, setRosterRows] = useState(rosterCandidates);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  const [togglingCreatorId, setTogglingCreatorId] = useState<string | null>(null);
  const [rosterBanner, setRosterBanner] = useState<ActionBanner | null>(null);

  const statusCounts = useMemo(() => {
    const counts: Record<StudioBriefStatus, number> = {
      pending_curator: 0,
      dispatched_to_maker: 0,
      open_guild_board: 0,
      in_discussion: 0,
      awarded: 0,
      declined: 0,
      spam_archived: 0,
    };
    for (const brief of briefs) {
      counts[brief.status] = (counts[brief.status] ?? 0) + 1;
    }
    return counts;
  }, [briefs]);

  const activeOathringCount = useMemo(
    () => briefs.filter((brief) => ACTIVE_OATHRING_STATUSES.has(brief.status)).length,
    [briefs]
  );

  const eligibleDirectorCount = useMemo(
    () =>
      rosterRows.filter(
        (row) => row.creatorId !== null && row.studioBridgeEligible
      ).length,
    [rosterRows]
  );

  const assignableDirectors = useMemo(
    () =>
      rosterRows
        .filter((row): row is typeof row & { creatorId: string } => row.creatorId !== null)
        .slice()
        .sort((a, b) => {
          if (a.studioBridgeEligible !== b.studioBridgeEligible) {
            return a.studioBridgeEligible ? -1 : 1;
          }
          return a.displayName.localeCompare(b.displayName);
        }),
    [rosterRows]
  );

  const filteredBriefs = useMemo(() => {
    const needle = briefSearch.trim().toLowerCase();
    return briefs.filter((brief) => {
      if (statusFilter !== 'all' && brief.status !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      return (
        brief.company_name.toLowerCase().includes(needle) ||
        brief.project_title.toLowerCase().includes(needle) ||
        brief.reference_code.toLowerCase().includes(needle) ||
        brief.contact_name.toLowerCase().includes(needle)
      );
    });
  }, [briefs, briefSearch, statusFilter]);

  const filteredRoster = useMemo(() => {
    const needle = rosterSearch.trim().toLowerCase();
    return rosterRows
      .filter((row) => {
        if (rosterFilter === 'eligible' && !(row.creatorId && row.studioBridgeEligible)) {
          return false;
        }
        if (rosterFilter === 'pending' && !(row.creatorId && !row.studioBridgeEligible)) {
          return false;
        }
        if (rosterFilter === 'with_channel' && !row.creatorId) {
          return false;
        }
        if (!needle) return true;
        return (
          row.displayName.toLowerCase().includes(needle) ||
          (row.handle ?? '').toLowerCase().includes(needle) ||
          (row.email ?? '').toLowerCase().includes(needle)
        );
      })
      .slice()
      .sort((a, b) => {
        const aHasChannel = a.creatorId !== null;
        const bHasChannel = b.creatorId !== null;
        if (aHasChannel !== bHasChannel) return aHasChannel ? -1 : 1;
        if (a.studioBridgeEligible !== b.studioBridgeEligible) {
          return a.studioBridgeEligible ? -1 : 1;
        }
        if (a.seriesCount !== b.seriesCount) {
          return b.seriesCount - a.seriesCount;
        }
        return a.displayName.localeCompare(b.displayName);
      });
  }, [rosterRows, rosterSearch, rosterFilter]);

  function getDraftForBrief(brief: StudioProjectBrief): BriefDraft {
    return (
      briefDrafts[brief.id] ?? {
        status: brief.status,
        targetCreatorId: brief.target_creator_id ?? '',
        notes: brief.curator_triage_notes ?? '',
      }
    );
  }

  function updateDraft(brief: StudioProjectBrief, patch: Partial<BriefDraft>) {
    setBriefDrafts((prev) => {
      const current = prev[brief.id] ?? {
        status: brief.status,
        targetCreatorId: brief.target_creator_id ?? '',
        notes: brief.curator_triage_notes ?? '',
      };
      return {
        ...prev,
        [brief.id]: {
          ...current,
          ...patch,
        },
      };
    });
  }

  async function handleCopy0009Sql() {
    if (!session.canViewSchemaNotices) return;
    try {
      await navigator.clipboard.writeText(MIGRATION_0009_SQL);
      setCopied0009(true);
      setBriefBanner({
        tone: 'success',
        message: 'Copied migration 0009 SQL to clipboard.',
      });
      window.setTimeout(() => setCopied0009(false), 2400);
    } catch (err) {
      console.warn('[AlthingDeskPanel] Failed to copy 0009 SQL:', err);
      setBriefBanner({
        tone: 'error',
        message: 'Clipboard access was denied. Please try copying again.',
      });
    }
  }

  async function handleSaveTriage(brief: StudioProjectBrief) {
    if (!canTriageBriefs || savingBriefId) return;
    const draft = getDraftForBrief(brief);

    if (draft.status === 'dispatched_to_maker' && !draft.targetCreatorId) {
      setBriefBanner({
        tone: 'error',
        message: `Assign a director before dispatching ${brief.reference_code} as a Direct Oathring.`,
      });
      return;
    }

    setSavingBriefId(brief.id);
    setBriefBanner(null);

    const payload: CuratorBriefTriagePayload = {
      id: brief.id,
      status: draft.status,
      target_creator_id: draft.targetCreatorId.trim() ? draft.targetCreatorId.trim() : null,
      curator_triage_notes: draft.notes.trim().length > 0 ? draft.notes.trim() : null,
    };

    try {
      const res = await fetch('/api/curator/briefs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok !== true) {
        const errorMessage =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : `Unable to save triage for ${brief.reference_code}.`;
        setBriefBanner({ tone: 'error', message: errorMessage });
        return;
      }

      const updatedBrief = parsed.brief as StudioProjectBrief | undefined;
      if (updatedBrief && typeof updatedBrief.id === 'string') {
        setBriefs((prev) =>
          prev.map((row) => (row.id === updatedBrief.id ? updatedBrief : row))
        );
        setBriefDrafts((prev) => ({
          ...prev,
          [updatedBrief.id]: {
            status: updatedBrief.status,
            targetCreatorId: updatedBrief.target_creator_id ?? '',
            notes: updatedBrief.curator_triage_notes ?? '',
          },
        }));
      }

      setBriefBanner({
        tone: 'success',
        message: `Saved triage for ${brief.reference_code} (${BRIEF_STATUS_LABELS[draft.status].label}).`,
      });
    } catch (err) {
      console.error('[AlthingDeskPanel] Brief triage save failed:', err);
      setBriefBanner({
        tone: 'error',
        message: 'Network error while saving brief triage. Please retry.',
      });
    } finally {
      setSavingBriefId(null);
    }
  }

  async function handleToggleEligibility(row: (typeof rosterRows)[number]) {
    if (!canToggleEligibility || !row.creatorId || togglingCreatorId) return;

    const nextEligible = !row.studioBridgeEligible;
    setTogglingCreatorId(row.creatorId);
    setRosterBanner(null);

    try {
      const res = await fetch('/api/curator/profiles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creatorId: row.creatorId,
          studio_bridge_eligible: nextEligible,
        }),
      });
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok !== true) {
        const errorMessage =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : `Unable to update Althing eligibility for ${row.displayName}.`;
        setRosterBanner({ tone: 'error', message: errorMessage });
        return;
      }

      const updatedProfile = parsed.profile as
        | { studioBridgeEligible?: boolean }
        | undefined;
      const committedEligible =
        typeof updatedProfile?.studioBridgeEligible === 'boolean'
          ? updatedProfile.studioBridgeEligible
          : nextEligible;

      setRosterRows((prev) =>
        prev.map((candidate) =>
          candidate.creatorId === row.creatorId
            ? { ...candidate, studioBridgeEligible: committedEligible }
            : candidate
        )
      );

      setRosterBanner({
        tone: 'success',
        message: committedEligible
          ? `${row.displayName} is now approved for Althing commissions.`
          : `${row.displayName} was removed from Althing eligibility.`,
      });
    } catch (err) {
      console.error('[AlthingDeskPanel] Eligibility toggle failed:', err);
      setRosterBanner({
        tone: 'error',
        message: 'Network error while updating Althing eligibility. Please retry.',
      });
    } finally {
      setTogglingCreatorId(null);
    }
  }

  return (
    <div className="space-y-3 sm:space-y-6 min-w-0">
      <section
        aria-label="Althing Deal Desk Summary"
        data-primary-work-stage="true"
        className="grid grid-cols-3 gap-1.5 sm:gap-3 min-w-0"
      >
        <div className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-4">
          <div className="flex items-center justify-between gap-1.5">
            <p className="text-[10px] leading-tight sm:text-xs font-medium uppercase tracking-[0.06em] sm:tracking-[0.08em] text-[#57534E]">
              Pending Briefs
            </p>
            {statusCounts.pending_curator > 0 && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[#C84B31]"
                aria-hidden="true"
              />
            )}
          </div>
          <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-[#191817] tabular-nums">
            {statusCounts.pending_curator}
          </p>
          <p className="hidden sm:block mt-1 text-xs text-[#57534E]">
            Awaiting producer review and routing
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-4">
          <p className="text-[10px] leading-tight sm:text-xs font-medium uppercase tracking-[0.06em] sm:tracking-[0.08em] text-[#57534E]">
            Active Oathrings
          </p>
          <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-[#191817] tabular-nums">
            {activeOathringCount}
          </p>
          <p className="hidden sm:block mt-1 text-xs text-[#57534E]">
            Direct, Open Althing, and in-discussion briefs
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/60 p-2.5 sm:p-4">
          <p className="text-[10px] leading-tight sm:text-xs font-medium uppercase tracking-[0.06em] sm:tracking-[0.08em] text-[#3B6E5C]">
            Eligible Directors
          </p>
          <p className="mt-1 sm:mt-2 text-lg sm:text-3xl font-semibold text-[#191817] tabular-nums">
            {eligibleDirectorCount}
          </p>
          <p className="hidden sm:block mt-1 text-xs text-[#3B6E5C]">
            Vetted creators cleared for Althing rosters
          </p>
        </div>
      </section>

      <div
        role="tablist"
        aria-label="Althing Desk Views"
        className="no-scrollbar flex items-center gap-2 overflow-x-auto rounded-2xl border border-[#E2DFD7] bg-white p-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'briefs'}
          onClick={() => setActiveTab('briefs')}
          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 sm:px-4 text-xs sm:text-sm font-medium leading-none transition ${
            activeTab === 'briefs'
              ? 'bg-[#191817] text-[#FAF9F6]'
              : 'bg-transparent text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]'
          }`}
        >
          <Handshake className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap leading-none">Inbound Oathring Briefs</span>
          <span
            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${
              activeTab === 'briefs'
                ? 'bg-white/15 text-[#FAF9F6]'
                : 'bg-[#ECE9E1] text-[#191817]'
            }`}
          >
            {briefs.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'roster'}
          onClick={() => setActiveTab('roster')}
          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 sm:px-4 text-xs sm:text-sm font-medium leading-none transition ${
            activeTab === 'roster'
              ? 'bg-[#191817] text-[#FAF9F6]'
              : 'bg-transparent text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]'
          }`}
        >
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap leading-none">Althing Roster Vetting</span>
          <span
            className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none tabular-nums ${
              activeTab === 'roster'
                ? 'bg-white/15 text-[#FAF9F6]'
                : 'bg-[#ECE9E1] text-[#191817]'
            }`}
          >
            {eligibleDirectorCount}
          </span>
        </button>
      </div>

      {activeTab === 'briefs' && (
        <section
          role="tabpanel"
          aria-label="Inbound Oathring Briefs"
          className="space-y-3 sm:space-y-4 min-w-0"
        >
          {!schema0009Applied && (
            <div className="rounded-2xl border border-[#C84B31]/25 bg-[#FBF1EE] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3 min-w-0">
                  <Database className="mt-0.5 h-5 w-5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#191817]">
                      Althing brief storage is pending database migration 0009
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                      Once the Althing and Oathring schema migration is applied, inbound commercial briefs and triage notes will appear here.
                    </p>
                  </div>
                </div>
                {session.canViewSchemaNotices && (
                  <button
                    type="button"
                    onClick={handleCopy0009Sql}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-4 py-2 text-xs font-semibold leading-none text-[#FAF9F6] transition hover:bg-[#2E2C29]"
                  >
                    {copied0009 ? (
                      <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="whitespace-nowrap leading-none">
                      {copied0009 ? 'Copied 0009 SQL' : 'Copy 0009 SQL'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {briefBanner && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
                briefBanner.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
              }`}
            >
              {briefBanner.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">{briefBanner.message}</span>
            </div>
          )}

          {!canTriageBriefs && (
            <div className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1]/60 px-4 py-3 text-xs text-[#57534E]">
              <Lock className="h-4 w-4 shrink-0 text-[#57534E]" aria-hidden="true" />
              <span>
                Read-only view. Your staff role can inspect Oathring briefs but cannot save triage updates.
              </span>
            </div>
          )}

          <div className="space-y-3 rounded-2xl border border-[#E2DFD7] bg-white p-3 sm:p-4">
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={briefSearch}
                onChange={(event) => setBriefSearch(event.target.value)}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                placeholder="Search company, project title, reference code, or contact..."
                aria-label="Search inbound Oathring briefs"
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-10 pr-4 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter briefs by status">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium leading-none transition ${
                  statusFilter === 'all'
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                    : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                }`}
              >
                <span className="whitespace-nowrap leading-none">All</span>
                <span className="whitespace-nowrap leading-none tabular-nums opacity-80">
                  {briefs.length}
                </span>
              </button>

              {BRIEF_STATUS_ORDER.map((statusKey) => {
                const isSelected = statusFilter === statusKey;
                return (
                  <button
                    key={statusKey}
                    type="button"
                    onClick={() => setStatusFilter(statusKey)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium leading-none transition ${
                      isSelected
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                    }`}
                  >
                    <span className="whitespace-nowrap leading-none">
                      {BRIEF_STATUS_LABELS[statusKey].label}
                    </span>
                    <span className="whitespace-nowrap leading-none tabular-nums opacity-80">
                      {statusCounts[statusKey]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {filteredBriefs.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white px-6 py-12 text-center">
              <Handshake className="mx-auto h-7 w-7 text-[#57534E]" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-[#191817]">
                No Oathring briefs match this view
              </p>
              <p className="mt-1 text-xs text-[#57534E]">
                {briefs.length === 0
                  ? 'Inbound commercial briefs submitted from the Althing roster will appear here.'
                  : 'Try clearing your search term or switching status filters.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredBriefs.map((brief) => {
                const draft = getDraftForBrief(brief);
                const statusMeta = BRIEF_STATUS_LABELS[brief.status];
                const isSaving = savingBriefId === brief.id;
                const safeWebsite = getSafeWebsiteUrl(brief.company_website);
                const missingDirectorForDirect =
                  draft.status === 'dispatched_to_maker' && !draft.targetCreatorId;
                const directorInList = assignableDirectors.some(
                  (d) => d.creatorId === draft.targetCreatorId
                );

                return (
                  <article
                    key={brief.id}
                    className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-white p-5 shadow-[0_1px_2px_rgba(25,24,23,0.04)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DFD7] pb-4">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#191817] tabular-nums">
                            {brief.reference_code}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          <span className="text-xs text-[#57534E] tabular-nums">
                            Submitted {formatUtcDate(brief.created_at)}
                          </span>
                        </div>
                        <h3 className="text-lg font-semibold text-[#191817] break-words">
                          {brief.project_title}
                        </h3>
                        <p className="text-sm text-[#57534E] break-words">
                          <span className="font-medium text-[#191817]">{brief.company_name}</span>
                          {' · '}
                          <span>{brief.contact_name}</span>
                          {' · '}
                          <span className="break-all">{brief.work_email}</span>
                        </p>
                        {safeWebsite && (
                          <div className="pt-1">
                            <a
                              href={safeWebsite}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-xs font-medium text-[#191817] transition hover:bg-[#E2DFD7]"
                            >
                              <span>Website</span>
                              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            </a>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 min-w-0">
                      <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                          Budget Band
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-[#191817] tabular-nums">
                          {BUDGET_BAND_LABELS[brief.budget_band] ?? brief.budget_band}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                          Timeline
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-[#191817]">
                          {TIMELINE_WINDOW_LABELS[brief.timeline_window] ?? brief.timeline_window}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#57534E]">
                          Category
                        </p>
                        <p className="mt-0.5 truncate text-sm font-semibold text-[#191817]">
                          {brief.project_category}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 space-y-2">
                      <p className="text-sm leading-relaxed text-[#191817] break-words">
                        {brief.brief_summary}
                      </p>
                      {brief.deliverables_spec && (
                        <p className="text-xs leading-relaxed text-[#57534E] break-words">
                          <span className="font-semibold text-[#191817]">Deliverables:</span>{' '}
                          {brief.deliverables_spec}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          brief.requires_usco_dossier
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#57534E]'
                        }`}
                      >
                        {brief.requires_usco_dossier ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>USCO</span>
                        <span className="sr-only">
                          {brief.requires_usco_dossier ? ' required' : ' not required'}
                        </span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          brief.requires_eu_art50_manifest
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#57534E]'
                        }`}
                      >
                        {brief.requires_eu_art50_manifest ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>EU Art. 50</span>
                        <span className="sr-only">
                          {brief.requires_eu_art50_manifest ? ' required' : ' not required'}
                        </span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          brief.requires_nle_otio_stems
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#57534E]'
                        }`}
                      >
                        {brief.requires_nle_otio_stems ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>NLE Stems</span>
                        <span className="sr-only">
                          {brief.requires_nle_otio_stems ? ' required' : ' not required'}
                        </span>
                      </span>
                      {brief.preferred_tools.map((tool) => (
                        <span
                          key={tool}
                          className="rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-medium text-[#57534E]"
                        >
                          {tool}
                        </span>
                      ))}
                    </div>

                    {brief.maker_response_note && (
                      <div className="mt-4 rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/60 px-3.5 py-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#3B6E5C]">
                          Director Response
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-[#191817] break-words">
                          {brief.maker_response_note}
                        </p>
                      </div>
                    )}

                    <div className="mt-5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3">
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 min-w-0">
                        <label className="block min-w-0 space-y-1">
                          <span className="text-xs font-semibold text-[#191817]">
                            Assigned Director
                          </span>
                          <select
                            value={draft.targetCreatorId}
                            onChange={(event) =>
                              updateDraft(brief, { targetCreatorId: event.target.value })
                            }
                            disabled={!canTriageBriefs || isSaving}
                            className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <option value="">Unassigned (Open Althing / Triage)</option>
                            {draft.targetCreatorId && !directorInList && (
                              <option value={draft.targetCreatorId}>
                                {brief.target_creator_name ?? 'Assigned Creator'}
                                {brief.target_creator_handle
                                  ? ` (@${brief.target_creator_handle})`
                                  : ''}
                              </option>
                            )}
                            {assignableDirectors.map((director) => (
                              <option key={director.creatorId} value={director.creatorId}>
                                {director.displayName}
                                {director.handle ? ` (@${director.handle})` : ''}
                                {director.studioBridgeEligible ? '' : ' · Pending Vetting'}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block min-w-0 space-y-1">
                          <span className="text-xs font-semibold text-[#191817]">
                            Brief Status
                          </span>
                          <select
                            value={draft.status}
                            onChange={(event) =>
                              updateDraft(brief, {
                                status: event.target.value as StudioBriefStatus,
                              })
                            }
                            disabled={!canTriageBriefs || isSaving}
                            className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {BRIEF_STATUS_ORDER.map((statusOption) => (
                              <option key={statusOption} value={statusOption}>
                                {BRIEF_STATUS_LABELS[statusOption].label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <label className="block min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#191817]">
                            Producer Triage Notes
                          </span>
                          <span className="text-[11px] text-[#57534E] tabular-nums">
                            {draft.notes.length}/2000
                          </span>
                        </div>
                        <textarea
                          value={draft.notes}
                          maxLength={2000}
                          rows={2}
                          onChange={(event) =>
                            updateDraft(brief, { notes: event.target.value })
                          }
                          disabled={!canTriageBriefs || isSaving}
                          placeholder="Internal routing rationale, scope verification, or follow-up notes..."
                          className="min-h-[72px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3 py-2.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                        />
                      </label>

                      {missingDirectorForDirect && (
                        <p className="text-xs text-[#A63A22]">
                          Select an assigned director before saving a Direct Oathring status.
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <p className="text-xs text-[#57534E]">
                          Last updated {formatUtcDate(brief.updated_at)}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleSaveTriage(brief)}
                          disabled={!canTriageBriefs || isSaving}
                          className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-5 py-2 text-sm font-semibold leading-none text-[#FAF9F6] transition hover:bg-[#2E2C29] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {isSaving ? (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                          ) : (
                            <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                          )}
                          <span className="whitespace-nowrap leading-none">
                            {isSaving ? 'Saving...' : 'Save Triage'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === 'roster' && (
        <section
          role="tabpanel"
          aria-label="Althing Roster Vetting"
          className="space-y-3 sm:space-y-4 min-w-0"
        >
          {rosterBanner && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
                rosterBanner.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
              }`}
            >
              {rosterBanner.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">{rosterBanner.message}</span>
            </div>
          )}

          {!canToggleEligibility && (
            <div className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1]/60 px-4 py-3 text-xs text-[#57534E]">
              <Lock className="h-4 w-4 shrink-0 text-[#57534E]" aria-hidden="true" />
              <span>
                Read-only view. Your staff role cannot modify Althing roster eligibility.
              </span>
            </div>
          )}

          <div className="space-y-3 rounded-2xl border border-[#E2DFD7] bg-white p-3 sm:p-4">
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={rosterSearch}
                onChange={(event) => setRosterSearch(event.target.value)}
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                placeholder="Search creators by name, handle, or email..."
                aria-label="Search Althing roster candidates"
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-10 pr-4 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter roster candidates">
              {(
                [
                  { id: 'all', label: 'All Members' },
                  { id: 'eligible', label: 'Approved for Althing' },
                  { id: 'pending', label: 'Pending Vetting' },
                  { id: 'with_channel', label: 'Has Channel' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setRosterFilter(option.id)}
                  className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-medium leading-none transition ${
                    rosterFilter === option.id
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {filteredRoster.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white px-6 py-12 text-center">
              <Users className="mx-auto h-7 w-7 text-[#57534E]" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-[#191817]">
                No roster candidates match your filters
              </p>
              <p className="mt-1 text-xs text-[#57534E]">
                Adjust your search or status filter to inspect guild members.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRoster.map((row) => {
                const rowKey = row.creatorId ?? row.authUserId ?? row.displayName;
                const isToggling = row.creatorId !== null && togglingCreatorId === row.creatorId;
                const hasChannel = row.creatorId !== null;
                const disableToggle = !canToggleEligibility || !hasChannel || isToggling;

                return (
                  <article
                    key={rowKey}
                    className="grid grid-cols-1 gap-4 rounded-2xl border border-[#E2DFD7] bg-white p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center min-w-0"
                  >
                    <div className="flex min-w-0 items-start gap-3.5">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] text-xs font-semibold text-[#191817]"
                        aria-hidden="true"
                      >
                        {getInitials(row.displayName)}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-[#191817] break-words">
                            {row.displayName}
                          </h3>
                          <ClassBadgePill
                            profileClass={row.profileClass}
                            makerLevel={row.makerLevel}
                            makerBadgeActive={row.makerBadgeActive}
                            isCurator={row.isCurator}
                            size="sm"
                          />
                          {hasChannel ? (
                            row.studioBridgeEligible ? (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                                <UserCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>Althing Eligible</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                                Not Listed
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#C84B31]/25 bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] font-medium text-[#A63A22]">
                              No Channel Yet
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#57534E]">
                          {row.handle ? (
                            <Link
                              href={`/creator/${row.handle}`}
                              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap font-medium text-[#191817] underline decoration-[#E2DFD7] underline-offset-2 hover:text-[#3B6E5C]"
                            >
                              <span>@{row.handle}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </Link>
                          ) : (
                            <span>Channel required before Althing vetting</span>
                          )}
                          <span className="tabular-nums">
                            {row.seriesCount} published {row.seriesCount === 1 ? 'series' : 'series'}
                          </span>
                          {row.email && <span className="break-all">{row.email}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => handleToggleEligibility(row)}
                        disabled={disableToggle}
                        className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold leading-none transition md:w-auto disabled:cursor-not-allowed disabled:opacity-45 ${
                          row.studioBridgeEligible
                            ? 'border border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                            : 'bg-[#191817] text-[#FAF9F6] hover:bg-[#2E2C29]'
                        }`}
                      >
                        {isToggling ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span className="whitespace-nowrap leading-none">
                          {!hasChannel
                            ? 'Channel Required'
                            : row.studioBridgeEligible
                              ? 'Remove from Althing'
                              : 'Approve for Althing'}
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

      <section
        data-slot="OathringEscrowSlot"
        aria-label="Oathring Escrow Plug-In Adapter"
        className="rounded-2xl border border-dashed border-[#D8D3C8] bg-[#FAF9F6] p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#C84B31]" aria-hidden="true" />
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#57534E]">
                Ready Plug-In · Adapter Slot
              </p>
            </div>
            <h3 className="text-base font-semibold text-[#191817]">
              Ready Plug-In · Stripe Connect Milestone Escrow &amp; IP Release Gate
            </h3>
            <p className="max-w-3xl text-sm leading-relaxed text-[#57534E]">
              Reserved integration surface for Oathring milestone payout holds, multi-stage client sign-off escrow releases, and automated USCO IP release verification hooks before final stem delivery.
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center self-start whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold text-[#57534E]">
            Standby Slot
          </span>
        </div>
      </section>
    </div>
  );
}
