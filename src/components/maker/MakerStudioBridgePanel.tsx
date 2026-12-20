'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Briefcase,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCheck2,
  Inbox,
  Info,
  Lock,
  Mail,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  AVAILABILITY_LABELS,
  BRIEF_STATUS_LABELS,
  BUDGET_BAND_LABELS,
  COMMERCIAL_SPECIALTY_OPTIONS,
  DELIVERABLE_FORMAT_OPTIONS,
  TIMELINE_WINDOW_LABELS,
  TURNAROUND_LABELS,
  VERIFIED_TOOL_OPTIONS,
  formatUsdAmount,
} from '@/lib/studio-bridge/roster-compiler';
import type {
  BriefBudgetBand,
  BriefTimelineWindow,
  MakerStudioBridgePanelProps,
  MakerVisibleBrief,
  RosterAvailabilityStatus,
  RosterProfileUpsertPayload,
  RosterTurnaroundWindow,
  StudioBriefStatus,
  StudioRosterProfile,
} from '@/lib/types/phase9-studio-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

interface RosterFormState {
  headline: string;
  availability_status: RosterAvailabilityStatus;
  project_min_budget_usd: string;
  day_rate_min_usd: string;
  turnaround_window: RosterTurnaroundWindow;
  location_timezone: string;
  commercial_specialties: string[];
  verified_tool_stack: string[];
  deliverable_formats: string[];
  flagship_series_id: string;
  reel_episode_id: string;
  notable_credits_text: string;
  pitch_bio_markdown: string;
  is_listed: boolean;
  offers_nle_stems: boolean;
  eu_ai_act_art50_ready: boolean;
  likeness_ip_clean_attested: boolean;
}

const AVAILABILITY_KEYS: readonly RosterAvailabilityStatus[] = [
  'open_for_briefs',
  'limited_availability',
  'booked',
  'hidden',
];

const TURNAROUND_KEYS: readonly RosterTurnaroundWindow[] = [
  '48_to_72_hours',
  '5_to_10_days',
  '2_to_4_weeks',
  'custom_retainer',
];

const DEFAULT_FORM_STATE: RosterFormState = {
  headline: '',
  availability_status: 'open_for_briefs',
  project_min_budget_usd: '2500',
  day_rate_min_usd: '',
  turnaround_window: '5_to_10_days',
  location_timezone: 'Remote · Global',
  commercial_specialties: [],
  verified_tool_stack: [],
  deliverable_formats: ['16:9', '9:16', '2.35:1'],
  flagship_series_id: '',
  reel_episode_id: '',
  notable_credits_text: '',
  pitch_bio_markdown: '',
  is_listed: true,
  offers_nle_stems: true,
  eu_ai_act_art50_ready: true,
  likeness_ip_clean_attested: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function asAvailabilityStatus(value: unknown): RosterAvailabilityStatus {
  if (
    value === 'open_for_briefs' ||
    value === 'limited_availability' ||
    value === 'booked' ||
    value === 'hidden'
  ) {
    return value;
  }
  return 'open_for_briefs';
}

function asTurnaroundWindow(value: unknown): RosterTurnaroundWindow {
  if (
    value === '48_to_72_hours' ||
    value === '5_to_10_days' ||
    value === '2_to_4_weeks' ||
    value === 'custom_retainer'
  ) {
    return value;
  }
  return '5_to_10_days';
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

function asBudgetBand(value: unknown): BriefBudgetBand {
  if (
    value === '1000_to_2500' ||
    value === '2500_to_5000' ||
    value === '5000_to_15000' ||
    value === '15000_plus' ||
    value === 'retainer_tbd'
  ) {
    return value;
  }
  return 'retainer_tbd';
}

function asTimelineWindow(value: unknown): BriefTimelineWindow {
  if (
    value === 'rush_72h' ||
    value === '1_week' ||
    value === '2_weeks' ||
    value === '1_month_plus' ||
    value === 'flexible'
  ) {
    return value;
  }
  return 'flexible';
}

function asBriefStatus(value: unknown): StudioBriefStatus {
  if (
    value === 'pending_curator' ||
    value === 'dispatched_to_maker' ||
    value === 'open_guild_board' ||
    value === 'in_discussion' ||
    value === 'awarded' ||
    value === 'declined' ||
    value === 'spam_archived'
  ) {
    return value;
  }
  return 'pending_curator';
}

function parseRosterProfile(raw: unknown): StudioRosterProfile | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.creator_id !== 'string') {
    return null;
  }
  return {
    id: raw.id,
    creator_id: raw.creator_id,
    headline: typeof raw.headline === 'string' ? raw.headline : '',
    availability_status: asAvailabilityStatus(raw.availability_status),
    day_rate_min_usd:
      typeof raw.day_rate_min_usd === 'number' && Number.isFinite(raw.day_rate_min_usd)
        ? raw.day_rate_min_usd
        : null,
    project_min_budget_usd:
      typeof raw.project_min_budget_usd === 'number' &&
      Number.isFinite(raw.project_min_budget_usd)
        ? raw.project_min_budget_usd
        : 2500,
    turnaround_window: asTurnaroundWindow(raw.turnaround_window),
    commercial_specialties: asStringArray(raw.commercial_specialties),
    verified_tool_stack: asStringArray(raw.verified_tool_stack),
    flagship_series_id:
      typeof raw.flagship_series_id === 'string' ? raw.flagship_series_id : null,
    reel_episode_id: typeof raw.reel_episode_id === 'string' ? raw.reel_episode_id : null,
    location_timezone:
      typeof raw.location_timezone === 'string' && raw.location_timezone.trim()
        ? raw.location_timezone
        : 'Remote · Global',
    deliverable_formats: asStringArray(raw.deliverable_formats),
    offers_nle_stems: Boolean(raw.offers_nle_stems ?? true),
    likeness_ip_clean_attested: Boolean(raw.likeness_ip_clean_attested ?? true),
    eu_ai_act_art50_ready: Boolean(raw.eu_ai_act_art50_ready ?? true),
    pitch_bio_markdown:
      typeof raw.pitch_bio_markdown === 'string' ? raw.pitch_bio_markdown : '',
    notable_credits: asStringArray(raw.notable_credits),
    is_listed: Boolean(raw.is_listed ?? true),
    created_at: typeof raw.created_at === 'string' ? raw.created_at : '',
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : '',
  };
}

function parseMakerBrief(raw: unknown, fallbackAudience?: 'direct' | 'open_guild_board'): MakerVisibleBrief | null {
  if (!isRecord(raw) || typeof raw.id !== 'string') {
    return null;
  }
  const status = asBriefStatus(raw.status);
  const audience: 'direct' | 'open_guild_board' =
    raw.audience === 'direct' || raw.audience === 'open_guild_board'
      ? raw.audience
      : fallbackAudience ?? (status === 'open_guild_board' ? 'open_guild_board' : 'direct');
  const emailMasked =
    typeof raw.email_masked === 'boolean' ? raw.email_masked : audience === 'open_guild_board';
  const rawEmail =
    typeof raw.contact_email_display === 'string'
      ? raw.contact_email_display
      : typeof raw.work_email === 'string'
        ? raw.work_email
        : '';

  return {
    id: raw.id,
    reference_code: typeof raw.reference_code === 'string' ? raw.reference_code : 'FF-BRIEF',
    audience,
    company_name: typeof raw.company_name === 'string' ? raw.company_name : 'Production Partner',
    contact_name: typeof raw.contact_name === 'string' ? raw.contact_name : 'Producer',
    contact_email_display: rawEmail,
    email_masked: emailMasked,
    company_website: typeof raw.company_website === 'string' ? raw.company_website : null,
    project_title: typeof raw.project_title === 'string' ? raw.project_title : 'Untitled Brief',
    project_category:
      typeof raw.project_category === 'string' ? raw.project_category : 'Commercial',
    brief_summary: typeof raw.brief_summary === 'string' ? raw.brief_summary : '',
    deliverables_spec: typeof raw.deliverables_spec === 'string' ? raw.deliverables_spec : '',
    preferred_tools: asStringArray(raw.preferred_tools),
    budget_band: asBudgetBand(raw.budget_band),
    timeline_window: asTimelineWindow(raw.timeline_window),
    requires_usco_dossier: Boolean(raw.requires_usco_dossier),
    requires_eu_art50_manifest: Boolean(raw.requires_eu_art50_manifest),
    requires_nle_otio_stems: Boolean(raw.requires_nle_otio_stems),
    status,
    maker_response_note:
      typeof raw.maker_response_note === 'string' ? raw.maker_response_note : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : '',
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : '',
  };
}

function profileToFormState(profile: StudioRosterProfile): RosterFormState {
  return {
    headline: profile.headline,
    availability_status: profile.availability_status,
    project_min_budget_usd: String(profile.project_min_budget_usd),
    day_rate_min_usd: profile.day_rate_min_usd !== null ? String(profile.day_rate_min_usd) : '',
    turnaround_window: profile.turnaround_window,
    location_timezone: profile.location_timezone,
    commercial_specialties: profile.commercial_specialties,
    verified_tool_stack: profile.verified_tool_stack,
    deliverable_formats: profile.deliverable_formats,
    flagship_series_id: profile.flagship_series_id ?? '',
    reel_episode_id: profile.reel_episode_id ?? '',
    notable_credits_text: profile.notable_credits.join('\n'),
    pitch_bio_markdown: profile.pitch_bio_markdown,
    is_listed: profile.is_listed,
    offers_nle_stems: profile.offers_nle_stems,
    eu_ai_act_art50_ready: profile.eu_ai_act_art50_ready,
    likeness_ip_clean_attested: profile.likeness_ip_clean_attested,
  };
}

function parseCreditsList(raw: string): string[] {
  const seen = new Set<string>();
  const credits: string[] = [];
  for (const part of raw.split(/[\n,]+/)) {
    const clean = part.trim().slice(0, 120);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    credits.push(clean);
    if (credits.length >= 12) break;
  }
  return credits;
}

function toggleOption(list: string[], value: string): string[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

function formatShortDate(isoDate: string): string {
  if (!isoDate) return '';
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

export function MakerStudioBridgePanel({
  creatorHandle,
  creatorDisplayName,
  isEligible,
  isCurator,
  makerLevel,
  seriesOptions,
  episodeOptions,
}: MakerStudioBridgePanelProps) {
  const hasAccess = isCurator || isEligible;

  const [loading, setLoading] = useState(hasAccess);
  const [schema0009Applied, setSchema0009Applied] = useState(true);
  const [loadNotice, setLoadNotice] = useState<string | null>(null);
  const [form, setForm] = useState<RosterFormState>(DEFAULT_FORM_STATE);
  const [savingProfile, setSavingProfile] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [directBriefs, setDirectBriefs] = useState<MakerVisibleBrief[]>([]);
  const [openGuildBriefs, setOpenGuildBriefs] = useState<MakerVisibleBrief[]>([]);
  const [responseDrafts, setResponseDrafts] = useState<Record<string, string>>({});
  const [savingBriefId, setSavingBriefId] = useState<string | null>(null);
  const [briefNoticeById, setBriefNoticeById] = useState<
    Record<string, { tone: 'success' | 'info' | 'error'; text: string }>
  >({});

  const [copiedPitchLink, setCopiedPitchLink] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const pitchPath = creatorHandle
    ? `/creator/${encodeURIComponent(creatorHandle)}/pitch`
    : null;

  const filteredEpisodeOptions = useMemo(() => {
    if (!form.flagship_series_id) return episodeOptions;
    return episodeOptions.filter((ep) => ep.seriesId === form.flagship_series_id);
  }, [episodeOptions, form.flagship_series_id]);

  const loadStudioBridgeData = useCallback(async (signal?: AbortSignal) => {
    if (!hasAccess) return;
    setLoading(true);
    setLoadNotice(null);

    try {
      const [rosterRes, briefsRes] = await Promise.all([
        fetch('/api/studio-bridge/roster?mine=1', {
          cache: 'no-store',
          signal,
        }),
        fetch('/api/studio-bridge/briefs', {
          cache: 'no-store',
          signal,
        }),
      ]);

      let nextSchemaApplied = true;
      const notices: string[] = [];

      if (rosterRes.ok) {
        const rawRoster: unknown = await rosterRes.json();
        if (isRecord(rawRoster)) {
          if (rawRoster.schema0009Applied === false) {
            nextSchemaApplied = false;
          }
          const parsedProfile = parseRosterProfile(
            rawRoster.profile ?? rawRoster.rosterProfile ?? null
          );
          if (parsedProfile) {
            setForm(profileToFormState(parsedProfile));
          }
        }
      } else {
        const errPayload: unknown = await rosterRes.json().catch(() => null);
        if (isRecord(errPayload) && errPayload.schema0009Applied === false) {
          nextSchemaApplied = false;
        } else if (isRecord(errPayload) && typeof errPayload.error === 'string') {
          notices.push(errPayload.error);
        } else {
          notices.push('Roster settings are currently using defaults until saved.');
        }
      }

      if (briefsRes.ok) {
        const rawBriefs: unknown = await briefsRes.json();
        if (isRecord(rawBriefs)) {
          if (rawBriefs.schema0009Applied === false) {
            nextSchemaApplied = false;
          }

          let parsedDirect: MakerVisibleBrief[] = [];
          let parsedOpen: MakerVisibleBrief[] = [];

          if (Array.isArray(rawBriefs.briefs)) {
            const allParsed = rawBriefs.briefs
              .map((item) => parseMakerBrief(item))
              .filter((item): item is MakerVisibleBrief => item !== null);
            parsedDirect = allParsed.filter((b) => b.audience === 'direct');
            parsedOpen = allParsed.filter((b) => b.audience === 'open_guild_board');
          } else {
            const rawDirect = Array.isArray(rawBriefs.directBriefs)
              ? rawBriefs.directBriefs
              : [];
            const rawOpen = Array.isArray(rawBriefs.openGuildBriefs)
              ? rawBriefs.openGuildBriefs
              : Array.isArray(rawBriefs.openBriefs)
                ? rawBriefs.openBriefs
                : [];
            parsedDirect = rawDirect
              .map((item) => parseMakerBrief(item, 'direct'))
              .filter((item): item is MakerVisibleBrief => item !== null);
            parsedOpen = rawOpen
              .map((item) => parseMakerBrief(item, 'open_guild_board'))
              .filter((item): item is MakerVisibleBrief => item !== null);
          }

          setDirectBriefs(parsedDirect);
          setOpenGuildBriefs(parsedOpen);

          const initialDrafts: Record<string, string> = {};
          for (const brief of [...parsedDirect, ...parsedOpen]) {
            initialDrafts[brief.id] = brief.maker_response_note ?? '';
          }
          setResponseDrafts(initialDrafts);
        }
      } else {
        const errPayload: unknown = await briefsRes.json().catch(() => null);
        if (isRecord(errPayload) && errPayload.schema0009Applied === false) {
          nextSchemaApplied = false;
        } else if (isRecord(errPayload) && typeof errPayload.error === 'string') {
          notices.push(errPayload.error);
        } else {
          notices.push('Brief inbox could not be refreshed right now.');
        }
      }

      setSchema0009Applied(nextSchemaApplied);
      if (notices.length > 0 && nextSchemaApplied) {
        setLoadNotice(notices[0]);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      console.warn('[MakerStudioBridgePanel] load error:', err);
      setLoadNotice('Unable to reach Studio Bridge right now. Please try refreshing.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [hasAccess]);

  useEffect(() => {
    if (!hasAccess) return;
    const controller = new AbortController();
    void loadStudioBridgeData(controller.signal);
    return () => {
      controller.abort();
    };
  }, [hasAccess, loadStudioBridgeData]);

  const handleCopyPitchLink = async () => {
    if (!pitchPath) return;
    const shareUrl = `${window.location.origin}${pitchPath}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedPitchLink(true);
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopiedPitchLink(false);
        copyTimerRef.current = null;
      }, 2500);
    } catch (err) {
      console.warn('[MakerStudioBridgePanel] clipboard copy failed:', err);
      setSaveError(`Copy failed — share this link manually: ${shareUrl}`);
    }
  };

  const handleSaveRosterProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingProfile) return;

    setSaveError(null);
    setSaveMessage(null);

    const parsedProjectMin = Number(form.project_min_budget_usd);
    if (
      !Number.isFinite(parsedProjectMin) ||
      parsedProjectMin < 250 ||
      parsedProjectMin > 500000
    ) {
      setSaveError('Project minimum budget must be between $250 and $500,000 USD.');
      return;
    }

    let parsedDayRate: number | null = null;
    if (form.day_rate_min_usd.trim().length > 0) {
      const candidate = Number(form.day_rate_min_usd);
      if (!Number.isFinite(candidate) || candidate < 100 || candidate > 50000) {
        setSaveError('Optional day rate must be between $100 and $50,000 USD.');
        return;
      }
      parsedDayRate = Math.round(candidate);
    }

    const payload: RosterProfileUpsertPayload = {
      headline: form.headline.trim().slice(0, 160),
      availability_status: form.availability_status,
      day_rate_min_usd: parsedDayRate,
      project_min_budget_usd: Math.round(parsedProjectMin),
      turnaround_window: form.turnaround_window,
      commercial_specialties: form.commercial_specialties,
      verified_tool_stack: form.verified_tool_stack,
      flagship_series_id: form.flagship_series_id || null,
      reel_episode_id: form.reel_episode_id || null,
      location_timezone: form.location_timezone.trim().slice(0, 120) || 'Remote · Global',
      deliverable_formats: form.deliverable_formats,
      offers_nle_stems: form.offers_nle_stems,
      likeness_ip_clean_attested: form.likeness_ip_clean_attested,
      eu_ai_act_art50_ready: form.eu_ai_act_art50_ready,
      pitch_bio_markdown: form.pitch_bio_markdown.trim().slice(0, 2000),
      notable_credits: parseCreditsList(form.notable_credits_text),
      is_listed: form.is_listed,
    };

    setSavingProfile(true);
    try {
      const response = await fetch('/api/studio-bridge/roster', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data: unknown = await response.json().catch(() => null);
      const record = isRecord(data) ? data : {};

      if (record.schema0009Applied === false) {
        setSchema0009Applied(false);
        setSaveMessage(
          'Studio Bridge database migration 0009 is not applied yet. Your pitch sheet continues rendering automatically from your live series catalog.'
        );
        return;
      }

      if (!response.ok) {
        setSaveError(
          typeof record.error === 'string'
            ? record.error
            : 'Unable to save your Studio Roster profile right now.'
        );
        return;
      }

      const savedProfile = parseRosterProfile(
        record.profile ?? record.rosterProfile ?? null
      );
      if (savedProfile) {
        setForm(profileToFormState(savedProfile));
      }
      setSchema0009Applied(true);
      setSaveMessage('Roster profile saved and synced with /roster and your 1-page pitch sheet.');
    } catch (err) {
      console.warn('[MakerStudioBridgePanel] save roster failed:', err);
      setSaveError('Network error while saving roster profile. Please try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveBriefResponse = async (brief: MakerVisibleBrief) => {
    if (savingBriefId) return;
    const note = (responseDrafts[brief.id] ?? '').trim();
    if (!note) {
      setBriefNoticeById((prev) => ({
        ...prev,
        [brief.id]: {
          tone: 'error',
          text:
            brief.audience === 'direct'
              ? 'Write a short response note before saving.'
              : 'Write a brief pitch interest note before sending.',
        },
      }));
      return;
    }

    setSavingBriefId(brief.id);
    setBriefNoticeById((prev) => {
      const next = { ...prev };
      delete next[brief.id];
      return next;
    });

    try {
      const response = await fetch('/api/studio-bridge/briefs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: brief.id,
          maker_response_note: note.slice(0, 1500),
        }),
      });

      const data: unknown = await response.json().catch(() => null);
      const record = isRecord(data) ? data : {};

      if (record.schema0009Applied === false) {
        setSchema0009Applied(false);
        setBriefNoticeById((prev) => ({
          ...prev,
          [brief.id]: {
            tone: 'info',
            text: 'Brief responses activate once database migration 0009 is applied.',
          },
        }));
        return;
      }

      if (!response.ok) {
        setBriefNoticeById((prev) => ({
          ...prev,
          [brief.id]: {
            tone: 'error',
            text:
              typeof record.error === 'string'
                ? record.error
                : 'Unable to save response note right now.',
          },
        }));
        return;
      }

      const updatedStatus = record.brief && isRecord(record.brief)
        ? asBriefStatus(record.brief.status)
        : brief.status;

      const updater = (list: MakerVisibleBrief[]) =>
        list.map((item) =>
          item.id === brief.id
            ? {
                ...item,
                maker_response_note: note.slice(0, 1500),
                status: updatedStatus,
                updated_at: new Date().toISOString(),
              }
            : item
        );

      if (brief.audience === 'direct') {
        setDirectBriefs(updater);
      } else {
        setOpenGuildBriefs(updater);
      }

      setBriefNoticeById((prev) => ({
        ...prev,
        [brief.id]: {
          tone: 'success',
          text:
            brief.audience === 'direct'
              ? 'Response note saved for Curator and producer review.'
              : 'Pitch interest sent to Curators for contact introduction.',
        },
      }));
    } catch (err) {
      console.warn('[MakerStudioBridgePanel] brief patch failed:', err);
      setBriefNoticeById((prev) => ({
        ...prev,
        [brief.id]: {
          tone: 'error',
          text: 'Network error saving your response note. Please try again.',
        },
      }));
    } finally {
      setSavingBriefId(null);
    }
  };

  if (!hasAccess) {
    const safeLevel = Math.max(1, Math.min(5, makerLevel));
    const levelsAway = Math.max(0, 4 - safeLevel);

    return (
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6 min-w-0 overflow-hidden">
        <div className="max-w-2xl space-y-3 min-w-0">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#C84B31]">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>The Althing · Commercial Hiring Assembly</span>
          </div>
          <h2 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.01em] text-[#191817]">
            Unlock Althing Commissions at Maker Lv. 4 (Auteur)
          </h2>
          <p className="text-sm leading-relaxed text-[#6E6A63]">
            The Althing connects clearance-verified directors with studios, agencies,
            and private patrons seeking AI-assisted films backed by documented human authorship.
            Reach <span className="font-semibold text-[#191817]">Maker Lv. 4 (Auteur)</span> or
            receive Curator approval to activate your hiring seat.
          </p>
          <p className="inline-flex items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-xs font-semibold text-[#191817] tabular-nums">
            <Award className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
            <span>
              Current Standing: Lv. {safeLevel}
              {levelsAway > 0
                ? ` · ${levelsAway} ${levelsAway === 1 ? 'level' : 'levels'} to Auteur`
                : ' · Ready for Curator Approval'}
            </span>
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 min-w-0">
          <article className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 p-5 space-y-2.5 min-w-0 overflow-hidden">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2DFD7] bg-white text-[#191817]">
              <Briefcase className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
            </div>
            <h3 className="font-serif text-lg font-medium text-[#191817]">
              Public /roster Seat
            </h3>
            <p className="text-xs leading-relaxed text-[#6E6A63]">
              Appear on the verified hiring directory with live availability status, minimum
              project budget, turnaround window, and verified tool stack filters.
            </p>
          </article>

          <article className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 p-5 space-y-2.5 min-w-0 overflow-hidden">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2DFD7] bg-white text-[#191817]">
              <FileCheck2 className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
            </div>
            <h3 className="font-serif text-lg font-medium text-[#191817]">
              1-Page Agency Pitch Sheet
            </h3>
            <p className="text-xs leading-relaxed text-[#6E6A63]">
              Share a print-ready dossier at <span className="font-medium text-[#191817]">/creator/[handle]/pitch</span>{' '}
              bundling your flagship reel, Show Bible summary, and clearance score.
            </p>
          </article>

          <article className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/55 p-5 space-y-2.5 min-w-0 overflow-hidden">
            <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#3B6E5C]/25 bg-white text-[#3B6E5C]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <h3 className="font-serif text-lg font-medium text-[#191817]">
              Vetted Inbound Briefs
            </h3>
            <p className="text-xs leading-relaxed text-[#6E6A63]">
              Receive Curator-screened commercial briefs specifying OpenTimelineIO (.otio) /
              Resolve stems, EU AI Act Art. 50 readiness, and USCO clearance proof.
            </p>
          </article>
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-1">
          <Link
            href="/roster"
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <span>Preview Verified Roster</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </Link>
          <Link
            href="/bounties"
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-5 text-xs font-semibold text-[#C84B31] hover:bg-[#F9ECE8]/80 transition-colors"
          >
            <Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Earn Guild XP</span>
          </Link>
        </div>
      </section>
    );
  }

  const availabilityMeta = AVAILABILITY_LABELS[form.availability_status];

  const renderBriefCard = (brief: MakerVisibleBrief) => {
    const baseStatusMeta = BRIEF_STATUS_LABELS[brief.status];
    const statusMeta = {
      ...baseStatusMeta,
      label: OATHRING_STATUS_COPY[brief.status] ?? baseStatusMeta.label,
    };
    const safeWebsite = isSafeExternalHttpUrl(brief.company_website)
      ? brief.company_website
      : null;
    const isDirect = brief.audience === 'direct';
    const noteValue = responseDrafts[brief.id] ?? '';
    const notice = briefNoticeById[brief.id];
    const isSaving = savingBriefId === brief.id;

    return (
      <article
        key={brief.id}
        className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 sm:p-5 space-y-4 min-w-0 overflow-hidden"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 min-w-0">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
              <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#6E6A63] tabular-nums">
                {brief.reference_code}
              </span>
              <span className="rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-medium text-[#191817]">
                {brief.project_category}
              </span>
            </div>
            <h4 className="font-serif text-lg font-medium text-[#191817] break-words">
              {brief.project_title}
            </h4>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6A63]">
              <span className="font-semibold text-[#191817]">{brief.company_name}</span>
              <span>· {brief.contact_name}</span>
              {safeWebsite && (
                <a
                  href={safeWebsite}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#C84B31] hover:underline"
                >
                  <span>Website</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              )}
              {brief.created_at && (
                <span className="tabular-nums">· {formatShortDate(brief.created_at)}</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <span className="rounded-full border border-[#E2DFD7] bg-white px-3 py-1 text-[11px] font-semibold text-[#191817] tabular-nums">
              {BUDGET_BAND_LABELS[brief.budget_band]}
            </span>
            <span className="rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-[11px] font-medium text-[#6E6A63]">
              {TIMELINE_WINDOW_LABELS[brief.timeline_window]}
            </span>
          </div>
        </div>

        {/* Contact Email Strip */}
        <div
          className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs min-w-0 ${
            isDirect && !brief.email_masked
              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70 text-[#191817]'
              : 'border-[#DCD9D0] bg-[#ECE9E1]/65 text-[#6E6A63]'
          }`}
        >
          <Mail className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
          {isDirect && !brief.email_masked ? (
            <div className="flex flex-wrap items-center gap-1.5 min-w-0 break-all">
              <span className="font-semibold text-[#3B6E5C]">Producer Contact:</span>
              {brief.contact_email_display ? (
                <a
                  href={`mailto:${brief.contact_email_display}`}
                  className="font-medium text-[#191817] underline underline-offset-2 hover:text-[#C84B31]"
                >
                  {brief.contact_email_display}
                </a>
              ) : (
                <span className="text-[#6E6A63]">Available via Curator thread</span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span className="font-semibold text-[#191817] break-all">
                {brief.contact_email_display || 'Masked contact'}
              </span>
              <span>· Curator reveals full contact after match.</span>
            </div>
          )}
        </div>

        {brief.brief_summary && (
          <p className="text-xs sm:text-sm leading-relaxed text-[#191817] break-words">
            {brief.brief_summary}
          </p>
        )}

        {brief.deliverables_spec && (
          <div className="rounded-lg border border-[#E2DFD7] bg-white px-3 py-2.5 space-y-1 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Deliverables Spec
            </p>
            <p className="text-xs leading-relaxed text-[#191817] break-words">
              {brief.deliverables_spec}
            </p>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {brief.requires_usco_dossier && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>USCO Dossier</span>
            </span>
          )}
          {brief.requires_eu_art50_manifest && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
              <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>EU Art. 50 Manifest</span>
            </span>
          )}
          {brief.requires_nle_otio_stems && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#191817]/20 bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold text-[#191817]">
              <span>.OTIO / Resolve Stems</span>
            </span>
          )}
          {brief.preferred_tools.map((tool) => (
            <span
              key={tool}
              className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[10px] font-medium text-[#6E6A63]"
            >
              {tool}
            </span>
          ))}
        </div>

        {/* Maker Response / Pitch Interest Composer */}
        <div className="border-t border-[#E2DFD7] pt-3 space-y-2.5">
          <label
            htmlFor={`brief-note-${brief.id}`}
            className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]"
          >
            {isDirect ? 'Your Response Note' : 'Pitch Interest Note (Sent to Curator)'}
          </label>
          <textarea
            id={`brief-note-${brief.id}`}
            rows={2}
            maxLength={1500}
            value={noteValue}
            onChange={(e) =>
              setResponseDrafts((prev) => ({ ...prev, [brief.id]: e.target.value }))
            }
            placeholder={
              isDirect
                ? 'Share availability window, treatment angle, or questions for the producer...'
                : 'Explain your relevant reel, tool stack, and estimated turnaround to request a match...'
            }
            className="w-full min-h-[76px] rounded-xl border border-[#DCD9D0] bg-white px-3.5 py-2.5 text-xs sm:text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:outline-none"
          />

          {notice && (
            <div
              role={notice.tone === 'error' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                notice.tone === 'error'
                  ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
                  : notice.tone === 'success'
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
              }`}
            >
              {notice.tone === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : notice.tone === 'error' ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
              )}
              <span>{notice.text}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-[11px] text-[#6E6A63]">
              {brief.maker_response_note
                ? 'Saved note on file — update anytime.'
                : isDirect
                  ? 'Visible to Curators and matched producer.'
                  : 'Curators review pitches before releasing contact info.'}
            </span>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSaveBriefResponse(brief)}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60 transition-opacity"
            >
              <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {isSaving
                  ? 'Saving...'
                  : isDirect
                    ? 'Save Response Note'
                    : 'Send Pitch Interest'}
              </span>
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* Quick Pitch Share Bar */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4 min-w-0 overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Althing Active</span>
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-3 py-0.5 text-[11px] font-semibold ${availabilityMeta.badgeClass}`}
              >
                {availabilityMeta.label}
              </span>
            </div>
            <h2 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
              Althing · Commercial Hiring Assembly
            </h2>
            <p className="text-xs sm:text-sm text-[#6E6A63] break-words">
              {pitchPath ? (
                <>
                  Public agency dossier for{' '}
                  <span className="font-semibold text-[#191817]">
                    {creatorDisplayName || `@${creatorHandle}`}
                  </span>
                  :{' '}
                  <span className="font-medium text-[#191817] break-all">{pitchPath}</span>
                </>
              ) : (
                'Set your @handle inside Maker Settings to activate your shareable 1-page pitch sheet link.'
              )}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!pitchPath}
              onClick={() => void handleCopyPitchLink()}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
            >
              {copiedPitchLink ? (
                <>
                  <Check className="h-4 w-4 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                  <span className="text-[#3B6E5C]">Pitch Link Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 shrink-0 text-[#6E6A63]" aria-hidden="true" />
                  <span>Copy Pitch Sheet Link</span>
                </>
              )}
            </button>

            {pitchPath && (
              <Link
                href={pitchPath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <span>Preview 1-Page Pitch Sheet ↗</span>
              </Link>
            )}
          </div>
        </div>

        {!schema0009Applied && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/75 px-4 py-3 text-xs text-[#191817]"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
            <p className="leading-relaxed">
              Pre-Migration 0009 Mode: Your public pitch sheet and{' '}
              <Link href="/roster" className="font-semibold underline underline-offset-2">
                /roster
              </Link>{' '}
              card are currently synthesized from your live series catalog and Show Bibles. Custom
              roster persistence and brief dispatch activate as soon as migration{' '}
              <span className="font-semibold">0009_studio_bridge_and_briefs.sql</span> is applied.
            </p>
          </div>
        )}

        {loadNotice && (
          <div
            role="status"
            className="flex items-start justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F1EFEA] px-4 py-3 text-xs text-[#6E6A63]"
          >
            <div className="flex items-start gap-2 min-w-0">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
              <span className="break-words">{loadNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadStudioBridgeData()}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        )}
      </section>

      {/* Roster Profile & Commercial Availability Editor */}
      <form
        onSubmit={(e) => void handleSaveRosterProfile(e)}
        className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6 min-w-0 overflow-hidden"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Public Directory Profile
            </p>
            <h3 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
              Roster Profile &amp; Commercial Availability
            </h3>
          </div>
          <span className="inline-flex self-start sm:self-auto items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-xs font-semibold text-[#191817] tabular-nums">
            Floor:{' '}
            {Number.isFinite(Number(form.project_min_budget_usd))
              ? formatUsdAmount(Number(form.project_min_budget_usd))
              : '$2,500'}
          </span>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-w-0" aria-busy="true">
            <div className="h-12 rounded-xl bg-[#F6F4EF] animate-pulse sm:col-span-2" />
            <div className="h-12 rounded-xl bg-[#F6F4EF] animate-pulse" />
            <div className="h-12 rounded-xl bg-[#F6F4EF] animate-pulse" />
            <div className="h-24 rounded-xl bg-[#F6F4EF] animate-pulse sm:col-span-2" />
          </div>
        ) : (
          <div className="space-y-5 min-w-0">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-w-0">
              <div className="space-y-1.5 sm:col-span-2 min-w-0">
                <label
                  htmlFor="roster-headline"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Commercial Headline
                </label>
                <input
                  id="roster-headline"
                  type="text"
                  maxLength={160}
                  value={form.headline}
                  onChange={(e) => setForm((prev) => ({ ...prev, headline: e.target.value }))}
                  placeholder="Commercial Neo-Noir & Spec Brand Films · USCO Dossiers & Resolve Stems"
                  className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="roster-availability"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Availability Status
                </label>
                <select
                  id="roster-availability"
                  value={form.availability_status}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      availability_status: asAvailabilityStatus(e.target.value),
                    }))
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                >
                  {AVAILABILITY_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {AVAILABILITY_LABELS[key].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="roster-turnaround"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Turnaround Window
                </label>
                <select
                  id="roster-turnaround"
                  value={form.turnaround_window}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      turnaround_window: asTurnaroundWindow(e.target.value),
                    }))
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                >
                  {TURNAROUND_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {TURNAROUND_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="roster-project-min"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Project Minimum (USD)
                </label>
                <input
                  id="roster-project-min"
                  type="number"
                  min={250}
                  max={500000}
                  step={50}
                  required
                  value={form.project_min_budget_usd}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, project_min_budget_usd: e.target.value }))
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                />
                <p className="text-[11px] text-[#6E6A63] tabular-nums">$250 – $500,000 USD</p>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="roster-day-rate"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Optional Day Rate (USD)
                </label>
                <input
                  id="roster-day-rate"
                  type="number"
                  min={100}
                  max={50000}
                  step={50}
                  value={form.day_rate_min_usd}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, day_rate_min_usd: e.target.value }))
                  }
                  placeholder="Optional (e.g. 1400)"
                  className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-sm text-[#191817] tabular-nums placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
                <p className="text-[11px] text-[#6E6A63] tabular-nums">$100 – $50,000 USD</p>
              </div>

              <div className="space-y-1.5 sm:col-span-2 min-w-0">
                <label
                  htmlFor="roster-location"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Location / Timezone
                </label>
                <input
                  id="roster-location"
                  type="text"
                  maxLength={120}
                  value={form.location_timezone}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, location_timezone: e.target.value }))
                  }
                  placeholder="Remote · EST / Global"
                  className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="roster-flagship-series"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Flagship Series
                </label>
                <select
                  id="roster-flagship-series"
                  value={form.flagship_series_id}
                  onChange={(e) => {
                    const nextSeriesId = e.target.value;
                    setForm((prev) => {
                      const episodeStillValid =
                        !prev.reel_episode_id ||
                        !nextSeriesId ||
                        episodeOptions.some(
                          (ep) => ep.id === prev.reel_episode_id && ep.seriesId === nextSeriesId
                        );
                      return {
                        ...prev,
                        flagship_series_id: nextSeriesId,
                        reel_episode_id: episodeStillValid ? prev.reel_episode_id : '',
                      };
                    });
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                >
                  <option value="">Auto-select best verified series</option>
                  {seriesOptions.map((series) => (
                    <option key={series.id} value={series.id}>
                      {series.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="roster-reel-episode"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Reel Episode
                </label>
                <select
                  id="roster-reel-episode"
                  value={form.reel_episode_id}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, reel_episode_id: e.target.value }))
                  }
                  className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                >
                  <option value="">
                    {form.flagship_series_id
                      ? 'Auto-select first episode of flagship series'
                      : 'Auto-select flagship reel episode'}
                  </option>
                  {filteredEpisodeOptions.map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      S{ep.seasonNumber} · E{ep.episodeNumber} — {ep.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Commercial Specialties */}
            <fieldset className="space-y-2 min-w-0">
              <legend className="text-xs font-semibold text-[#191817]">
                Commercial Specialties
              </legend>
              <div className="flex flex-wrap gap-2">
                {COMMERCIAL_SPECIALTY_OPTIONS.map((specialty) => {
                  const selected = form.commercial_specialties.includes(specialty);
                  return (
                    <button
                      key={specialty}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          commercial_specialties: toggleOption(
                            prev.commercial_specialties,
                            specialty
                          ),
                        }))
                      }
                      className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                          : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {specialty}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* Verified Tool Stack */}
            <fieldset className="space-y-2 min-w-0">
              <legend className="text-xs font-semibold text-[#191817]">
                Verified Tool Stack
              </legend>
              <div className="flex flex-wrap gap-2">
                {VERIFIED_TOOL_OPTIONS.map((tool) => {
                  const selected = form.verified_tool_stack.includes(tool);
                  return (
                    <button
                      key={tool}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          verified_tool_stack: toggleOption(prev.verified_tool_stack, tool),
                        }))
                      }
                      className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-[#3B6E5C] bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {tool}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {/* Deliverable Formats */}
            <fieldset className="space-y-2 min-w-0">
              <legend className="text-xs font-semibold text-[#191817]">
                Deliverable Formats
              </legend>
              <div className="flex flex-wrap gap-2">
                {DELIVERABLE_FORMAT_OPTIONS.map((ratio) => {
                  const selected = form.deliverable_formats.includes(ratio);
                  return (
                    <button
                      key={ratio}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          deliverable_formats: toggleOption(prev.deliverable_formats, ratio),
                        }))
                      }
                      className={`inline-flex min-h-[44px] items-center rounded-full border px-4 text-xs font-semibold tabular-nums transition-colors ${
                        selected
                          ? 'border-[#C84B31] bg-[#F9ECE8] text-[#C84B31]'
                          : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {ratio}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-w-0">
              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="roster-credits"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Notable Credits
                </label>
                <textarea
                  id="roster-credits"
                  rows={4}
                  value={form.notable_credits_text}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, notable_credits_text: e.target.value }))
                  }
                  placeholder={'One credit per line or comma-separated\nChronicles of Synthetica (Flagship)'}
                  className="w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="roster-pitch-bio"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Pitch Bio
                </label>
                <textarea
                  id="roster-pitch-bio"
                  rows={4}
                  maxLength={2000}
                  value={form.pitch_bio_markdown}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, pitch_bio_markdown: e.target.value }))
                  }
                  placeholder="Summarize your directing voice, turnaround process, Show Bible discipline, and commercial deliverables."
                  className="w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 py-2.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {/* Listing & Clearance Checkboxes */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 min-w-0">
              {(
                [
                  {
                    key: 'is_listed',
                    label: 'Listed on Public /roster',
                    hint: 'Visible to agencies and producers browsing verified directors.',
                  },
                  {
                    key: 'offers_nle_stems',
                    label: 'Offers .OTIO / Resolve NLE Stems',
                    hint: 'Delivers editable timeline stems alongside final master exports.',
                  },
                  {
                    key: 'eu_ai_act_art50_ready',
                    label: 'EU AI Act Art. 50 Ready',
                    hint: 'Provides disclosure manifests for regulated commercial campaigns.',
                  },
                  {
                    key: 'likeness_ip_clean_attested',
                    label: 'Clean IP & Likeness Attested',
                    hint: 'Confirms no unauthorized third-party likenesses or cloned voices.',
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-3 hover:bg-[#F1EFEA] transition-colors min-w-0"
                >
                  <input
                    type="checkbox"
                    checked={form[item.key]}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#191817]"
                  />
                  <span className="min-w-0 space-y-0.5">
                    <span className="block text-xs font-semibold text-[#191817]">
                      {item.label}
                    </span>
                    <span className="block text-[11px] leading-snug text-[#6E6A63]">
                      {item.hint}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            {saveError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-4 py-3 text-xs text-[#C84B31]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{saveError}</span>
              </div>
            )}

            {saveMessage && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs ${
                  schema0009Applied
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                }`}
              >
                {schema0009Applied ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                )}
                <span>{saveMessage}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#E2DFD7] pt-4">
              <Link
                href="/roster"
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <span>View Public /roster</span>
                <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
              </Link>

              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{savingProfile ? 'Saving Profile...' : 'Save Roster Profile'}</span>
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Inbound Oathrings & Open Althing Board Inbox */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6 min-w-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Oathring Inbox
            </p>
            <h3 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
              Inbound Oathrings &amp; Open Althing Board
            </h3>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStudioBridgeData()}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Inbox</span>
          </button>
        </div>

        {/* Direct Oathrings */}
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-serif text-lg font-medium text-[#191817]">
              Direct Oathrings
            </h4>
            <span className="rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
              {directBriefs.length} {directBriefs.length === 1 ? 'oathring' : 'oathrings'}
            </span>
          </div>

          {directBriefs.length === 0 ? (
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-5 text-xs text-[#6E6A63]">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#191817]">
                <Inbox className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <p className="font-semibold text-[#191817]">No direct Oathrings dispatched yet</p>
                <p className="leading-relaxed">
                  Keep your roster availability current and share your 1-page pitch sheet so
                  studios, agencies, and private patrons can submit proposals straight through Curators.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 min-w-0">
              {directBriefs.map(renderBriefCard)}
            </div>
          )}
        </div>

        {/* Open Althing Board */}
        <div className="space-y-3 border-t border-[#E2DFD7] pt-5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <h4 className="font-serif text-lg font-medium text-[#191817]">
                Open Althing Board
              </h4>
              <p className="text-xs text-[#6E6A63]">
                Unassigned Oathring calls cleared by Curators. Contact emails remain masked until a match
                is confirmed.
              </p>
            </div>
            <span className="rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
              {openGuildBriefs.length} open
            </span>
          </div>

          {openGuildBriefs.length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-5 text-xs text-[#6E6A63]">
              No open Althing Board calls right now. Check back after Curator triage updates.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 min-w-0">
              {openGuildBriefs.map(renderBriefCard)}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
