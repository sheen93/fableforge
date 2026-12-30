'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  Loader2,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { SELECTABLE_GENRES } from '@/lib/constants/genres';
import {
  BUDGET_BAND_LABELS,
  TIMELINE_WINDOW_LABELS,
  VERIFIED_TOOL_OPTIONS,
  isValidWorkEmail,
} from '@/lib/studio-bridge/roster-compiler';
import type {
  BriefBudgetBand,
  BriefTimelineWindow,
  StudioBriefCreatePayload,
  StudioBriefModalProps,
} from '@/lib/types/phase9-studio-bridge.types';

const BUDGET_OPTIONS = Object.entries(BUDGET_BAND_LABELS) as Array<
  [BriefBudgetBand, string]
>;
const TIMELINE_OPTIONS = Object.entries(TIMELINE_WINDOW_LABELS) as Array<
  [BriefTimelineWindow, string]
>;

interface ParsedBriefResponse {
  ok: boolean;
  referenceCode: string | null;
  status: string | null;
  errorMessage: string | null;
  migration0009Required: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function extractBriefResponse(raw: unknown): ParsedBriefResponse {
  const root = asRecord(raw);
  if (!root) {
    return {
      ok: false,
      referenceCode: null,
      status: null,
      errorMessage: null,
      migration0009Required: false,
    };
  }

  const migration0009Required =
    root.migration0009Required === true || root.migrationRequired === true;

  const briefObj = asRecord(root.brief) ?? asRecord(root.data);
  const referenceCandidates = [
    root.reference_code,
    root.referenceCode,
    briefObj?.reference_code,
    briefObj?.referenceCode,
  ];
  const referenceCode =
    referenceCandidates.find(
      (candidate): candidate is string =>
        typeof candidate === 'string' && candidate.trim().length > 0
    )?.trim() ?? null;

  const statusCandidates = [root.status, briefObj?.status];
  const status =
    statusCandidates.find(
      (candidate): candidate is string =>
        typeof candidate === 'string' && candidate.trim().length > 0
    )?.trim() ?? null;

  const errorCandidates = [root.error, root.message];
  const errorMessage =
    errorCandidates.find(
      (candidate): candidate is string =>
        typeof candidate === 'string' && candidate.trim().length > 0
    )?.trim() ?? null;

  return {
    ok: root.ok === true,
    referenceCode,
    status,
    errorMessage,
    migration0009Required,
  };
}

function normalizeOptionalWebsite(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

interface StudioBriefModalDialogProps {
  onClose: () => void;
  isCurator: boolean;
  targetCreator: NonNullable<StudioBriefModalProps['targetCreator']> | null;
}

function StudioBriefModalDialog({
  onClose,
  isCurator,
  targetCreator,
}: StudioBriefModalDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const honeypotId = useId();

  const clientRenderedAtMsRef = useRef<number>(0);
  const firstInputRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [senderPartyType, setSenderPartyType] = useState<
    'studio_agency' | 'private_patron'
  >('studio_agency');
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [projectTitle, setProjectTitle] = useState('');
  const [projectCategory, setProjectCategory] = useState<string>(
    'Spec Ad & Commercial'
  );
  const [budgetBand, setBudgetBand] =
    useState<BriefBudgetBand>('2500_to_5000');
  const [timelineWindow, setTimelineWindow] =
    useState<BriefTimelineWindow>('2_weeks');
  const [deliverablesSpec, setDeliverablesSpec] = useState('');
  const [preferredTools, setPreferredTools] = useState<string[]>([]);
  const [requiresUscoDossier, setRequiresUscoDossier] = useState(true);
  const [requiresEuArt50Manifest, setRequiresEuArt50Manifest] = useState(true);
  const [requiresNleOtioStems, setRequiresNleOtioStems] = useState(false);
  const [briefSummary, setBriefSummary] = useState('');
  const [websiteConfirmHp, setWebsiteConfirmHp] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [isFieldFocused, setIsFieldFocused] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [migrationNotice, setMigrationNotice] = useState(false);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const handleFieldFocus = (
    event: FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    setIsFieldFocused(true);
    const el = event.currentTarget;
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    window.setTimeout(() => {
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
    }, 50);
  };

  const handleFieldBlur = () => {
    setIsFieldFocused(false);
  };

  // Record mount timestamp, trap scroll, handle Escape, and restore focus on unmount
  useEffect(() => {
    clientRenderedAtMsRef.current = Date.now();
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const isDesktop = window.matchMedia('(min-width: 640px)').matches;
      if (isDesktop && firstInputRef.current) {
        firstInputRef.current.focus();
      } else {
        closeButtonRef.current?.focus();
      }
    }, 10);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus();
    };
  }, []);

  const togglePreferredTool = (tool: string) => {
    setPreferredTools((prev) =>
      prev.includes(tool) ? prev.filter((item) => item !== tool) : [...prev, tool]
    );
  };

  const handleCopyCode = async () => {
    if (!submittedCode) return;
    try {
      await navigator.clipboard.writeText(submittedCode);
      setCopiedCode(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedCode(false);
        copyTimerRef.current = null;
      }, 2400);
    } catch (err) {
      console.warn('[StudioBriefModal] Clipboard copy failed:', err);
      setCopiedCode(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    setErrorMessage(null);
    setMigrationNotice(false);

    const cleanCompany = companyName.trim();
    const cleanContact = contactName.trim();
    const cleanEmail = workEmail.trim();
    const cleanTitle = projectTitle.trim();
    const cleanSummary = briefSummary.trim();

    if (cleanCompany.length < 2) {
      setErrorMessage(
        senderPartyType === 'private_patron'
          ? 'Please enter your patron name or family office.'
          : 'Please enter your company or studio name.'
      );
      return;
    }
    if (cleanContact.length < 2) {
      setErrorMessage('Please enter a primary contact name.');
      return;
    }
    if (!isValidWorkEmail(cleanEmail)) {
      setErrorMessage(
        senderPartyType === 'private_patron'
          ? 'Please enter a valid contact email address.'
          : 'Please enter a valid work email address.'
      );
      return;
    }
    if (cleanTitle.length < 3) {
      setErrorMessage('Please enter a concise project title.');
      return;
    }
    if (cleanSummary.length < 20 || cleanSummary.length > 4000) {
      setErrorMessage(
        'Brief summary must be between 20 and 4,000 characters so directors can scope the work accurately.'
      );
      return;
    }

    const normalizedWebsite = normalizeOptionalWebsite(companyWebsite);
    if (normalizedWebsite) {
      try {
        const parsed = new URL(normalizedWebsite);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          setErrorMessage('Website URL must begin with https:// or http://.');
          return;
        }
      } catch (err) {
        console.warn('[StudioBriefModal] Invalid website URL:', err);
        setErrorMessage('Please enter a valid website URL or leave it blank.');
        return;
      }
    }

    const payload: StudioBriefCreatePayload = {
      target_creator_id: targetCreator?.id ?? null,
      company_name: cleanCompany,
      contact_name: cleanContact,
      work_email: cleanEmail,
      company_website: normalizedWebsite,
      project_title: cleanTitle,
      project_category: projectCategory,
      brief_summary: cleanSummary,
      deliverables_spec: deliverablesSpec.trim(),
      preferred_tools: preferredTools,
      budget_band: budgetBand,
      timeline_window: timelineWindow,
      requires_usco_dossier: requiresUscoDossier,
      requires_eu_art50_manifest: requiresEuArt50Manifest,
      requires_nle_otio_stems: requiresNleOtioStems,
      website_confirm_hp: websiteConfirmHp,
      clientRenderedAtMs: clientRenderedAtMsRef.current || Date.now(),
    };

    setSubmitting(true);

    try {
      const response = await fetch('/api/studio-bridge/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      let parsedBody: unknown = null;
      try {
        parsedBody = await response.json();
      } catch (jsonErr) {
        console.warn('[StudioBriefModal] Failed to parse API JSON response:', jsonErr);
      }

      const info = extractBriefResponse(parsedBody);

      if (info.migration0009Required) {
        setMigrationNotice(true);
        setErrorMessage(
          isCurator
            ? info.errorMessage ||
                'Oathring brief intake is waiting on database migration 0009_studio_bridge_and_briefs.sql. No brief was saved yet.'
            : 'Direct brief intake opening soon — please check back shortly.'
        );
        return;
      }

      if (response.status === 429) {
        setErrorMessage(
          info.errorMessage ||
            'You have submitted several project briefs recently. Please wait a few minutes and try again.'
        );
        return;
      }

      if (response.status === 400) {
        setErrorMessage(
          info.errorMessage ||
            'Please review the brief fields and ensure all required details and summary length (20–4,000 characters) are valid.'
        );
        return;
      }

      if (response.status === 503) {
        setErrorMessage(
          info.errorMessage ||
            'Brief intake is temporarily unavailable right now. Please try again shortly.'
        );
        return;
      }

      if (!response.ok) {
        setErrorMessage(
          info.errorMessage ||
            'Unable to submit your project brief right now. Please try again.'
        );
        return;
      }

      setSubmittedCode(info.referenceCode);
      setSubmittedSuccess(true);
    } catch (err) {
      console.warn('[StudioBriefModal] Brief submission network error:', err);
      setErrorMessage(
        'Network error while submitting your brief. Please check your connection and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const trimmedSummaryLength = briefSummary.trim().length;
  const isDirectBrief = Boolean(targetCreator);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#191817]/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative flex h-full max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden rounded-none border border-[#DCD9D0] bg-[#FAF9F6] shadow-[0_24px_64px_rgba(25,24,23,0.22)] sm:h-auto sm:max-h-[90dvh] sm:rounded-2xl"
      >
        {/* Header */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E2DFD7] bg-white px-4 py-2.5 sm:gap-4 sm:px-6 sm:py-5">
          <div className="min-w-0 space-y-0.5 sm:space-y-1">
            <span
              className={`items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A63A22] ${
                isFieldFocused ? 'sr-only sm:not-sr-only sm:inline-flex' : 'inline-flex'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Oathring Proposal ·{' '}
                {isDirectBrief ? 'Direct Commission' : 'Open Althing'}
              </span>
            </span>
            <h2
              id={titleId}
              className={`font-serif font-medium tracking-[-0.015em] text-[#191817] sm:text-2xl ${
                isFieldFocused
                  ? 'text-base truncate sm:whitespace-normal sm:break-words'
                  : 'text-lg break-words'
              }`}
            >
              {targetCreator
                ? `Commission ${targetCreator.displayName} · Oathring`
                : 'Post Open Project Brief · Oathring'}
            </h2>
            <p
              id={descriptionId}
              className={`text-xs leading-relaxed text-[#6E6A63] break-words ${
                isFieldFocused ? 'sr-only sm:not-sr-only' : ''
              }`}
            >
              Oathring Proposal · For studios, agencies, and private patrons · Verified IP &amp; Provenance
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close Oathring proposal modal"
            className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] transition-colors hover:bg-[#ECE9E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 scroll-pb-6 sm:px-6 sm:py-5">
          {submittedSuccess ? (
            <div className="space-y-5 rounded-2xl border border-[#3B6E5C]/30 bg-white p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] text-[#3B6E5C]">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h3 className="font-serif text-xl font-medium text-[#191817]">
                    Oathring Proposal Sent
                  </h3>
                  <p className="text-sm leading-relaxed text-[#6E6A63]">
                    {targetCreator
                      ? `Your Oathring proposal for ${targetCreator.displayName} (@${targetCreator.handle}) has entered the Curator dispatch queue. We confirm IP clearance and route directly with contact details protected until approved.`
                      : 'Your Open Althing project brief has entered the Curator dispatch queue. Once verified, it will match with eligible Lv. 4–5 Guild directors on The Althing.'}
                  </p>
                </div>
              </div>

              {submittedCode && (
                <div className="flex flex-col gap-3 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-0.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6E6A63]">
                      Oathring Reference Code
                    </span>
                    <p className="text-lg font-semibold tracking-wide text-[#191817] tabular-nums select-all break-all">
                      {submittedCode}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copied Code</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy Reference</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DFD7] pt-4">
                <span className="inline-flex items-center gap-1.5 text-xs text-[#3B6E5C]">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Keep this reference for agency procurement records</span>
                </span>

                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-5" noValidate>
              {/* Offscreen honeypot */}
              <div
                className="sr-only h-0 w-0 overflow-hidden p-0 m-0 border-0 opacity-0 pointer-events-none"
                aria-hidden="true"
              >
                <label htmlFor={honeypotId}>Leave this website confirmation blank</label>
                <input
                  id={honeypotId}
                  name="website_confirm_hp"
                  type="text"
                  autoComplete="off"
                  tabIndex={-1}
                  aria-hidden="true"
                  value={websiteConfirmHp}
                  onChange={(event) => setWebsiteConfirmHp(event.target.value)}
                  className="sr-only h-0 w-0 overflow-hidden p-0 m-0 border-0 opacity-0 pointer-events-none"
                />
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs leading-relaxed ${
                    migrationNotice
                      ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#191817]'
                      : 'border-[#C84B31]/35 bg-[#F9ECE8] text-[#191817]'
                  }`}
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-[#A63A22]">
                      {migrationNotice
                        ? isCurator
                          ? 'Schema Migration 0009 Required'
                          : 'Brief Intake Opening Soon'
                        : 'Unable to Submit Brief'}
                    </p>
                    <p className="break-words">{errorMessage}</p>
                  </div>
                </div>
              )}

              {/* Party & Contact Information */}
              <fieldset className="space-y-3 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-4">
                <legend className="px-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#6E6A63]">
                  Commissioning Party &amp; Contact
                </legend>

                <div
                  role="radiogroup"
                  aria-label="Commissioning party type"
                  className="inline-flex w-full sm:w-auto items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] p-1"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={senderPartyType === 'studio_agency'}
                    onClick={() => setSenderPartyType('studio_agency')}
                    className={`min-h-[44px] flex-1 sm:flex-none rounded-full px-4 text-xs font-semibold transition-colors ${
                      senderPartyType === 'studio_agency'
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'text-[#57534E] hover:text-[#191817]'
                    }`}
                  >
                    Studio / Agency
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={senderPartyType === 'private_patron'}
                    onClick={() => setSenderPartyType('private_patron')}
                    className={`min-h-[44px] flex-1 sm:flex-none rounded-full px-4 text-xs font-semibold transition-colors ${
                      senderPartyType === 'private_patron'
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'text-[#57534E] hover:text-[#191817]'
                    }`}
                  >
                    Private Patron
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1">
                    <label
                      htmlFor="brief-company-name"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      {senderPartyType === 'private_patron'
                        ? 'Patron Name / Collective'
                        : 'Company / Studio Name'}{' '}
                      <span className="text-[#A63A22]">*</span>
                    </label>
                    <input
                      ref={firstInputRef}
                      id="brief-company-name"
                      name="company_name"
                      type="text"
                      required
                      maxLength={120}
                      placeholder={
                        senderPartyType === 'private_patron'
                          ? 'e.g. Elena Vance Patronage'
                          : 'e.g. Northstar Creative Labs'
                      }
                      value={companyName}
                      onChange={(event) => setCompanyName(event.target.value)}
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0 space-y-1">
                    <label
                      htmlFor="brief-contact-name"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Contact Name <span className="text-[#A63A22]">*</span>
                    </label>
                    <input
                      id="brief-contact-name"
                      name="contact_name"
                      type="text"
                      required
                      maxLength={120}
                      placeholder={
                        senderPartyType === 'private_patron'
                          ? 'Patron / Representative'
                          : 'Executive Producer / CD'
                      }
                      value={contactName}
                      onChange={(event) => setContactName(event.target.value)}
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0 space-y-1">
                    <label
                      htmlFor="brief-work-email"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      {senderPartyType === 'private_patron'
                        ? 'Contact Email'
                        : 'Work Email'}{' '}
                      <span className="text-[#A63A22]">*</span>
                    </label>
                    <input
                      id="brief-work-email"
                      name="work_email"
                      type="email"
                      required
                      maxLength={180}
                      placeholder={
                        senderPartyType === 'private_patron'
                          ? 'name@domain.com'
                          : 'producer@agency.com'
                      }
                      value={workEmail}
                      onChange={(event) => setWorkEmail(event.target.value)}
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0 space-y-1">
                    <label
                      htmlFor="brief-company-website"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Website <span className="font-normal text-[#6E6A63]">(Optional)</span>
                    </label>
                    <input
                      id="brief-company-website"
                      name="company_website"
                      type="url"
                      maxLength={240}
                      placeholder={
                        senderPartyType === 'private_patron'
                          ? 'https://...'
                          : 'https://agency.com'
                      }
                      value={companyWebsite}
                      onChange={(event) => setCompanyWebsite(event.target.value)}
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </fieldset>

              {/* Project Scope */}
              <fieldset className="space-y-3 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-4">
                <legend className="px-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#6E6A63]">
                  Project Scope &amp; Schedule
                </legend>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="min-w-0 space-y-1 sm:col-span-2">
                    <label
                      htmlFor="brief-project-title"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Project Title <span className="text-[#A63A22]">*</span>
                    </label>
                    <input
                      id="brief-project-title"
                      name="project_title"
                      type="text"
                      required
                      maxLength={140}
                      placeholder="e.g. Autumn Watch Launch — 60s Hero Spec Film"
                      value={projectTitle}
                      onChange={(event) => setProjectTitle(event.target.value)}
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="min-w-0 space-y-1 sm:col-span-2">
                    <label
                      htmlFor="brief-category"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Category
                    </label>
                    <select
                      id="brief-category"
                      name="project_category"
                      value={projectCategory}
                      onChange={(event) => setProjectCategory(event.target.value)}
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                    >
                      {SELECTABLE_GENRES.map((genre) => (
                        <option key={genre} value={genre}>
                          {genre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0 space-y-1">
                    <label
                      htmlFor="brief-budget-band"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Budget Band
                    </label>
                    <select
                      id="brief-budget-band"
                      name="budget_band"
                      value={budgetBand}
                      onChange={(event) =>
                        setBudgetBand(event.target.value as BriefBudgetBand)
                      }
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                    >
                      {BUDGET_OPTIONS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0 space-y-1">
                    <label
                      htmlFor="brief-timeline-window"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Timeline Window
                    </label>
                    <select
                      id="brief-timeline-window"
                      name="timeline_window"
                      value={timelineWindow}
                      onChange={(event) =>
                        setTimelineWindow(
                          event.target.value as BriefTimelineWindow
                        )
                      }
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                    >
                      {TIMELINE_OPTIONS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0 space-y-1 sm:col-span-2">
                    <label
                      htmlFor="brief-deliverables"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Deliverables Spec
                    </label>
                    <input
                      id="brief-deliverables"
                      name="deliverables_spec"
                      type="text"
                      maxLength={320}
                      placeholder="e.g. 1× 60s 16:9 master, 2× 15s 9:16 social cuts, clean textless stems"
                      value={deliverablesSpec}
                      onChange={(event) => setDeliverablesSpec(event.target.value)}
                      onFocus={handleFieldFocus}
                      onBlur={handleFieldBlur}
                      className="min-h-[44px] w-full max-w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Preferred Tools chips */}
                <div className="space-y-2 pt-1">
                  <span className="block text-xs font-semibold text-[#191817]">
                    Preferred Tools{' '}
                    <span className="font-normal text-[#6E6A63]">
                      (Optional multi-select)
                    </span>
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {VERIFIED_TOOL_OPTIONS.map((tool) => {
                      const active = preferredTools.includes(tool);
                      return (
                        <button
                          key={tool}
                          type="button"
                          aria-pressed={active}
                          onClick={() => togglePreferredTool(tool)}
                          className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] ${
                            active
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          {tool}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </fieldset>

              {/* Compliance Requirements */}
              <fieldset className="space-y-2 rounded-2xl border border-[#E2DFD7] bg-white p-4">
                <legend className="flex items-center gap-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#3B6E5C]">
                  <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clearance &amp; Handoff Requirements</span>
                </legend>

                <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
                  <label className="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#191817] hover:bg-[#F1EFEA]">
                    <input
                      type="checkbox"
                      checked={requiresUscoDossier}
                      onChange={(event) =>
                        setRequiresUscoDossier(event.target.checked)
                      }
                      className="h-4 w-4 shrink-0 accent-[#3B6E5C]"
                    />
                    <span className="min-w-0 leading-snug">
                      Require USCO Dossier
                    </span>
                  </label>

                  <label className="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#191817] hover:bg-[#F1EFEA]">
                    <input
                      type="checkbox"
                      checked={requiresEuArt50Manifest}
                      onChange={(event) =>
                        setRequiresEuArt50Manifest(event.target.checked)
                      }
                      className="h-4 w-4 shrink-0 accent-[#3B6E5C]"
                    />
                    <span className="min-w-0 leading-snug">
                      Require EU AI Act Art. 50 Manifest
                    </span>
                  </label>

                  <label className="flex min-h-[44px] min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#191817] hover:bg-[#F1EFEA]">
                    <input
                      type="checkbox"
                      checked={requiresNleOtioStems}
                      onChange={(event) =>
                        setRequiresNleOtioStems(event.target.checked)
                      }
                      className="h-4 w-4 shrink-0 accent-[#3B6E5C]"
                    />
                    <span className="min-w-0 leading-snug">
                      Require .OTIO / Resolve NLE Stems
                    </span>
                  </label>
                </div>
              </fieldset>

              {/* Brief Summary */}
              <div className="space-y-1.5 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="brief-summary"
                    className="text-xs font-semibold text-[#191817]"
                  >
                    Brief Summary <span className="text-[#A63A22]">*</span>
                  </label>
                  <span
                    className={`text-[11px] font-medium tabular-nums ${
                      trimmedSummaryLength > 0 && trimmedSummaryLength < 20
                        ? 'text-[#A63A22]'
                        : 'text-[#6E6A63]'
                    }`}
                  >
                    {trimmedSummaryLength} / 4,000 chars (min 20)
                  </span>
                </div>

                <textarea
                  id="brief-summary"
                  name="brief_summary"
                  required
                  minLength={20}
                  maxLength={4000}
                  rows={4}
                  placeholder="Share creative direction, visual references, brand guardrails, target platforms, voice/music expectations, and key approval milestones..."
                  value={briefSummary}
                  onChange={(event) => setBriefSummary(event.target.value)}
                  onFocus={handleFieldFocus}
                  onBlur={handleFieldBlur}
                  className="min-h-[88px] w-full max-w-full min-w-0 resize-y rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] p-3.5 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Footer Actions */}
              <div className="flex flex-col-reverse gap-2.5 border-t border-[#E2DFD7] pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] leading-relaxed text-[#6E6A63]">
                  Protected intake: work email is masked until curator approval.
                </p>
                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={submitting}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-white px-5 text-xs font-medium text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:opacity-60"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Sending Project Brief…</span>
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Send Project Brief (Oathring)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function StudioBriefModal({
  open,
  onClose,
  isCurator = false,
  targetCreator = null,
}: StudioBriefModalProps) {
  if (!open) return null;

  const dialogKey = targetCreator ? `direct:${targetCreator.id}` : 'open-guild-call';

  return (
    <StudioBriefModalDialog
      key={dialogKey}
      onClose={onClose}
      isCurator={isCurator}
      targetCreator={targetCreator}
    />
  );
}

export default StudioBriefModal;
