'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Coins,
  Loader2,
  Lock,
  Mail,
  Save,
  Sparkles,
} from 'lucide-react';
import {
  ALLOWED_AFFILIATE_OVERRIDE_SLUGS,
  sanitizeAffiliateReferralCode,
  type AffiliateOverrideSlug,
} from '@/lib/community/reels-and-digest-engine';
import type {
  CreatorAffiliateOverridesMap,
  MakerAffiliateOverridesCardProps,
} from '@/lib/types/phase10-community-pilots-hooks.types';

const TOOL_LABELS: Record<AffiliateOverrideSlug, { name: string; placeholder: string }> = {
  kling: { name: 'Kling AI', placeholder: 'e.g. your_kling_code' },
  higgsfield: { name: 'Higgsfield', placeholder: 'e.g. your_hf_code' },
  veo: { name: 'Google Veo / Flow', placeholder: 'e.g. your_veo_code' },
  runway: { name: 'Runway', placeholder: 'e.g. your_runway_ref' },
  luma: { name: 'Luma Dream Machine', placeholder: 'e.g. your_luma_code' },
  elevenlabs: { name: 'ElevenLabs', placeholder: 'e.g. your_11labs_id' },
  fal: { name: 'fal.ai', placeholder: 'e.g. your_fal_code' },
};

interface AffiliateOverridesApiResponse {
  ok?: boolean;
  error?: string;
  migration0010Required?: boolean;
  schema0010Applied?: boolean;
  overrides?: CreatorAffiliateOverridesMap;
  affiliate_overrides?: CreatorAffiliateOverridesMap;
  digestOptIn?: boolean;
  digest_opt_in?: boolean;
  canUseMonetization?: boolean;
  makerLevel?: number;
  isCurator?: boolean;
  creatorHandle?: string | null;
}

function buildInitialDraft(
  overrides?: CreatorAffiliateOverridesMap
): Record<AffiliateOverrideSlug, string> {
  const draft: Record<AffiliateOverrideSlug, string> = {
    kling: '',
    higgsfield: '',
    veo: '',
    runway: '',
    luma: '',
    elevenlabs: '',
    fal: '',
  };
  if (!overrides) return draft;
  for (const slug of ALLOWED_AFFILIATE_OVERRIDE_SLUGS) {
    const val = overrides[slug];
    if (typeof val === 'string') {
      draft[slug] = val;
    }
  }
  return draft;
}

function isClientReferralCodeValid(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return sanitizeAffiliateReferralCode(trimmed) !== null;
}

export function MakerAffiliateOverridesCard({
  creatorHandle,
  canUseMonetization,
  makerLevel,
  isCurator,
  initialOverrides,
  initialDigestOptIn,
}: MakerAffiliateOverridesCardProps) {
  const [effectiveHandle, setEffectiveHandle] = useState<string | null>(creatorHandle);
  const [effectiveCanMonetize, setEffectiveCanMonetize] = useState<boolean>(
    Boolean(canUseMonetization || isCurator)
  );
  const [effectiveMakerLevel, setEffectiveMakerLevel] = useState<number>(makerLevel);
  const [effectiveIsCurator, setEffectiveIsCurator] = useState<boolean>(isCurator);

  const [codes, setCodes] = useState<Record<AffiliateOverrideSlug, string>>(() =>
    buildInitialDraft(initialOverrides)
  );
  const [digestOptIn, setDigestOptIn] = useState<boolean>(
    typeof initialDigestOptIn === 'boolean' ? initialDigestOptIn : true
  );
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<AffiliateOverrideSlug, string>>
  >({});

  const [loading, setLoading] = useState<boolean>(
    initialOverrides === undefined || initialDigestOptIn === undefined
  );
  const [saving, setSaving] = useState(false);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setEffectiveHandle(creatorHandle);
    setEffectiveCanMonetize(Boolean(canUseMonetization || isCurator));
    setEffectiveMakerLevel(makerLevel);
    setEffectiveIsCurator(isCurator);
  }, [creatorHandle, canUseMonetization, makerLevel, isCurator]);

  useEffect(() => {
    if (initialOverrides !== undefined && initialDigestOptIn !== undefined) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    const loadSettings = async () => {
      try {
        const res = await fetch('/api/maker/affiliate-overrides', {
          method: 'GET',
          cache: 'no-store',
        });
        if (!res.ok) {
          return;
        }
        const data = (await res.json()) as AffiliateOverridesApiResponse;
        if (cancelled) return;

        if (data.migration0010Required || data.schema0010Applied === false) {
          setMigrationRequired(true);
        }

        const loadedOverrides = data.overrides ?? data.affiliate_overrides;
        if (loadedOverrides && typeof loadedOverrides === 'object') {
          setCodes(buildInitialDraft(loadedOverrides));
        }

        if (typeof data.digestOptIn === 'boolean') {
          setDigestOptIn(data.digestOptIn);
        } else if (typeof data.digest_opt_in === 'boolean') {
          setDigestOptIn(data.digest_opt_in);
        }

        if (typeof data.canUseMonetization === 'boolean') {
          setEffectiveCanMonetize(data.canUseMonetization);
        }
        if (typeof data.makerLevel === 'number' && Number.isFinite(data.makerLevel)) {
          setEffectiveMakerLevel(data.makerLevel);
        }
        if (typeof data.isCurator === 'boolean') {
          setEffectiveIsCurator(data.isCurator);
        }
        if (typeof data.creatorHandle === 'string' || data.creatorHandle === null) {
          setEffectiveHandle(data.creatorHandle);
        }
      } catch (err) {
        console.warn('[MakerAffiliateOverridesCard] failed loading settings:', err);
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [initialOverrides, initialDigestOptIn]);

  const isEligibleForSplits = effectiveCanMonetize || effectiveIsCurator;

  const handleCodeChange = (slug: AffiliateOverrideSlug, value: string) => {
    setCodes((prev) => ({ ...prev, [slug]: value }));
    setErrorMsg(null);
    setStatusMsg(null);
    setFieldErrors((prev) => {
      if (!prev[slug]) return prev;
      const next = { ...prev };
      if (isClientReferralCodeValid(value)) {
        delete next[slug];
      }
      return next;
    });
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (saving) return;

    setErrorMsg(null);
    setStatusMsg(null);

    const nextFieldErrors: Partial<Record<AffiliateOverrideSlug, string>> = {};
    const sanitizedOverrides: CreatorAffiliateOverridesMap = {};

    if (isEligibleForSplits) {
      for (const slug of ALLOWED_AFFILIATE_OVERRIDE_SLUGS) {
        const raw = codes[slug].trim();
        if (!raw) continue;
        const clean = sanitizeAffiliateReferralCode(raw);
        if (!clean) {
          nextFieldErrors[slug] =
            'Use 2–64 characters: A-Z, a-z, 0-9, _ or - only (no URLs, slashes, or dots).';
        } else {
          sanitizedOverrides[slug] = clean;
        }
      }
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setErrorMsg('Please fix the highlighted referral codes before saving.');
      return;
    }

    setFieldErrors({});
    setSaving(true);

    try {
      const response = await fetch('/api/maker/affiliate-overrides', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          affiliate_overrides: sanitizedOverrides,
          overrides: sanitizedOverrides,
          digest_opt_in: digestOptIn,
          digestOptIn,
        }),
      });

      let payload: AffiliateOverridesApiResponse | null = null;
      try {
        payload = (await response.json()) as AffiliateOverridesApiResponse;
      } catch (parseErr) {
        console.warn('[MakerAffiliateOverridesCard] non-JSON response:', parseErr);
      }

      if (!response.ok) {
        throw new Error(
          payload?.error ?? 'Unable to save affiliate and digest settings right now.'
        );
      }

      if (payload?.migration0010Required) {
        setMigrationRequired(true);
        setStatusMsg(
          'Settings validated. Cloud persistence activates once Migration 0010 is applied in Supabase.'
        );
      } else {
        setMigrationRequired(false);
        setStatusMsg('Affiliate overrides and weekly Hooked digest preferences saved.');
      }

      const returnedOverrides = payload?.overrides ?? payload?.affiliate_overrides;
      if (returnedOverrides && typeof returnedOverrides === 'object') {
        setCodes(buildInitialDraft(returnedOverrides));
      }
    } catch (err) {
      console.error('[MakerAffiliateOverridesCard] save failed:', err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to save affiliate and digest settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Creator-First Affiliate Splits and Weekly Hooked Digest"
      className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 sm:p-5 space-y-4 min-w-0 w-full overflow-hidden"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between min-w-0">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              <Coins className="h-3.5 w-3.5 text-[#C84B31] shrink-0" aria-hidden="true" />
              <span>Revenue Split &amp; Weekly Pulse</span>
            </span>
            {effectiveHandle && (
              <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] truncate max-w-full">
                @{effectiveHandle}
              </span>
            )}
          </div>
          <h3 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
            Creator-First Affiliate Overrides &amp; Hooked Digest
          </h3>
          <p className="text-xs leading-relaxed text-[#6E6A63] max-w-2xl">
            Manage your weekly creator telemetry digest and (at Lv. 3 Director+) attach your own referral codes to Show Bible tool links.
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-3 py-1 text-[11px] font-semibold tabular-nums ${
            isEligibleForSplits
              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
              : 'border-[#E2DFD7] bg-white text-[#6E6A63]'
          }`}
        >
          {isEligibleForSplits ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{effectiveIsCurator ? 'Curator Access' : `Lv. ${effectiveMakerLevel} Unlocked`}</span>
            </>
          ) : (
            <>
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Lv. 3 Director Required</span>
            </>
          )}
        </span>
      </div>

      {migrationRequired && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 py-2.5 text-xs text-[#6E6A63]">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
          <p className="leading-relaxed min-w-0">
            Migration <span className="font-semibold text-[#191817]">0010</span> is not detected yet. You can preview and validate referral codes here; cloud sync turns on once 0010 is applied.
          </p>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-white px-4 py-3 text-xs text-[#6E6A63]">
          <Loader2 className="h-4 w-4 animate-spin text-[#C84B31]" aria-hidden="true" />
          <span>Loading affiliate and digest preferences...</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 min-w-0">
          {/* Weekly Hooked Telemetry Digest Toggle (All Makers) */}
          <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 rounded-xl border border-[#E2DFD7] bg-white px-4 py-3 min-w-0 hover:border-[#DCD9D0] transition-colors">
            <div className="flex items-start gap-3 min-w-0">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2DFD7] bg-[#F1EFEA] text-[#C84B31]">
                <Mail className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-0.5">
                <span className="block text-xs sm:text-sm font-semibold text-[#191817]">
                  Weekly Hooked Telemetry Email Digest
                </span>
                <span className="block text-[11px] sm:text-xs text-[#6E6A63] leading-relaxed">
                  Receive a quiet weekly summary of Show Bible tool clicks, craft endorsements, new alerts, and Lore Q&amp;A notes. Unsubscribe in 1 click anytime.
                </span>
              </div>
            </div>

            <span className="relative inline-flex min-h-[44px] min-w-[48px] shrink-0 items-center justify-center">
              <input
                type="checkbox"
                checked={digestOptIn}
                onChange={(e) => {
                  setDigestOptIn(e.target.checked);
                  setStatusMsg(null);
                  setErrorMsg(null);
                }}
                aria-label="Opt in to weekly Hooked telemetry email digest"
                className="h-5 w-5 rounded border-[#DCD9D0] accent-[#C84B31]"
              />
            </span>
          </label>

          {/* Affiliate Referral Overrides or Lv. 1–2 Unlock Card */}
          {isEligibleForSplits ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-white p-4 space-y-3.5 min-w-0">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold text-[#191817]">
                  Custom Tool Referral Codes (Optional)
                </p>
                <p className="text-[11px] leading-relaxed text-[#6E6A63]">
                  Enter <strong className="text-[#191817]">referral codes only</strong> — never full URLs. Allowed characters:{' '}
                  <span className="font-semibold text-[#191817]">A-Z</span>,{' '}
                  <span className="font-semibold text-[#191817]">a-z</span>,{' '}
                  <span className="font-semibold text-[#191817]">0-9</span>,{' '}
                  <span className="font-semibold text-[#191817]">_</span>, and{' '}
                  <span className="font-semibold text-[#191817]">-</span> (2–64 chars). Blank fields keep the default FableForge partner link.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 min-w-0">
                {ALLOWED_AFFILIATE_OVERRIDE_SLUGS.map((slug) => {
                  const meta = TOOL_LABELS[slug];
                  const fieldError = fieldErrors[slug];
                  return (
                    <div key={slug} className="space-y-1 min-w-0">
                      <label
                        htmlFor={`affiliate-override-${slug}`}
                        className="flex items-center justify-between gap-2 text-xs font-medium text-[#191817]"
                      >
                        <span className="truncate">{meta.name}</span>
                        <span className="shrink-0 rounded bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-medium text-[#6E6A63]">
                          {slug}
                        </span>
                      </label>
                      <input
                        id={`affiliate-override-${slug}`}
                        type="text"
                        value={codes[slug]}
                        onChange={(e) => handleCodeChange(slug, e.target.value)}
                        placeholder={meta.placeholder}
                        maxLength={64}
                        autoComplete="off"
                        spellCheck={false}
                        aria-invalid={Boolean(fieldError)}
                        className={`min-h-[44px] w-full rounded-xl border px-3.5 text-xs sm:text-sm text-[#191817] placeholder:text-[#6E6A63]/75 focus:outline-none transition-colors ${
                          fieldError
                            ? 'border-[#C84B31] bg-[#F9ECE8]/40 focus:border-[#C84B31]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] focus:border-[#191817] focus:bg-white'
                        }`}
                      />
                      {fieldError && (
                        <p className="text-[11px] font-medium text-[#C84B31] leading-snug">
                          {fieldError}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-[#DCD9D0] bg-white p-4 flex flex-col sm:flex-row sm:items-center gap-3.5 min-w-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] text-[#6E6A63]">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-1 min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-[#191817]">
                  Creator-First Affiliate Revenue Splits unlock at Lv. 3 Director
                </p>
                <p className="text-[11px] sm:text-xs leading-relaxed text-[#6E6A63]">
                  Once promoted to <strong className="text-[#191817]">Maker Lv. 3 (Director)</strong>, you can override platform referral IDs across Kling, Higgsfield, Veo, Runway, Luma, ElevenLabs, and fal.ai directly on your Show Bibles. Your weekly Hooked digest toggle above is already active.
                </p>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] px-3.5 py-2.5 text-xs font-medium text-[#C84B31]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{errorMsg}</span>
            </div>
          )}

          {statusMsg && !errorMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-2.5 text-xs font-medium text-[#3B6E5C]"
            >
              <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{statusMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{saving ? 'Saving Settings...' : 'Save Affiliate & Digest Settings'}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
