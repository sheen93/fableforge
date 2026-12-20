'use client';

import Link from 'next/link';
import { ArrowRight, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';

export interface TierUnlockChecklistItem {
  label: string;
  met: boolean;
}

export interface TierUnlockCardProps {
  requiredLevel: 2 | 3 | 4 | 5;
  requiredTitle: 'Artisan' | 'Director' | 'Auteur' | 'Master';
  featureName: string;
  description?: string;
  unlockBenefits: string[];
  currentXp?: number;
  requiredXp?: number;
  secondaryChecklist?: TierUnlockChecklistItem[];
  isCuratorAppointedOnly?: boolean;
  primaryHref?: string;
  primaryLabel?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  compact?: boolean;
  className?: string;
}

export function TierUnlockCard({
  requiredLevel,
  requiredTitle,
  featureName,
  description,
  unlockBenefits,
  currentXp,
  requiredXp,
  secondaryChecklist,
  isCuratorAppointedOnly = false,
  primaryHref = '/maker?tab=guild',
  primaryLabel = 'View Guild Progress',
  secondaryHref,
  secondaryLabel,
  compact = false,
  className = '',
}: TierUnlockCardProps) {
  const showXpBar =
    typeof currentXp === 'number' &&
    typeof requiredXp === 'number' &&
    requiredXp > 0 &&
    !isCuratorAppointedOnly &&
    requiredLevel < 5;

  const clampedXp = showXpBar ? Math.max(0, Math.round(currentXp)) : 0;
  const targetXp = showXpBar ? Math.max(1, Math.round(requiredXp)) : 1;
  const progressPct = showXpBar
    ? Math.max(0, Math.min(100, Math.round((clampedXp / targetXp) * 100)))
    : 0;
  const xpRemaining = showXpBar ? Math.max(0, targetXp - clampedXp) : 0;
  const showCuratorAppointmentNote = isCuratorAppointedOnly || requiredLevel === 5;

  return (
    <section
      aria-label={`${featureName} — Lv. ${requiredLevel} ${requiredTitle} required`}
      className={`rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_6px_24px_rgba(25,24,23,0.06)] ${
        compact ? 'p-4 sm:p-5 space-y-3.5' : 'p-5 sm:p-7 space-y-5'
      } ${className}`}
    >
      <div className="flex items-start gap-3">
        <span
          className={`flex shrink-0 items-center justify-center rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] text-[#C84B31] ${
            compact ? 'h-9 w-9' : 'h-11 w-11'
          }`}
        >
          <Lock className={compact ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#C84B31] tabular-nums">
            Unlocks at Lv. {requiredLevel} · {requiredTitle}
          </p>
          <h3
            className={`font-serif font-medium tracking-[-0.01em] text-[#191817] ${
              compact ? 'text-lg leading-snug' : 'text-xl sm:text-2xl leading-tight'
            }`}
          >
            {featureName}
          </h3>
          {description && (
            <p className="text-xs sm:text-sm leading-relaxed text-[#6E6A63]">
              {description}
            </p>
          )}
        </div>
      </div>

      {unlockBenefits.length > 0 && (
        <ul
          className={`grid min-w-0 gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/85 ${
            compact
              ? 'grid-cols-1 p-3'
              : 'grid-cols-1 sm:grid-cols-2 p-4'
          }`}
        >
          {unlockBenefits.map((benefit) => (
            <li
              key={benefit}
              className="flex min-w-0 items-start gap-2 text-xs text-[#191817]"
            >
              <CheckCircle2
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                aria-hidden="true"
              />
              <span className="leading-relaxed">{benefit}</span>
            </li>
          ))}
        </ul>
      )}

      {(showXpBar || showCuratorAppointmentNote || (secondaryChecklist && secondaryChecklist.length > 0)) && (
        <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5">
          {showCuratorAppointmentNote ? (
            <div className="flex items-start gap-2 text-xs text-[#191817]">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-[#3B6E5C]"
                aria-hidden="true"
              />
              <p className="leading-relaxed">
                <span className="font-semibold">Appointed by FableForge Curators.</span>{' '}
                Continue publishing verified work and contributing canon scenes to be considered for Lv. 5 Master standing.
              </p>
            </div>
          ) : (
            showXpBar && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#191817] tabular-nums">
                    {clampedXp} / {targetXp} Guild XP
                  </span>
                  <span className="font-medium text-[#6E6A63] tabular-nums">
                    {xpRemaining > 0
                      ? `${xpRemaining} XP remaining`
                      : 'XP threshold reached'}
                  </span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-[#ECE9E1]"
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      progressPct >= 100 ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )
          )}

          {secondaryChecklist && secondaryChecklist.length > 0 && (
            <ul className="space-y-1.5 pt-0.5">
              {secondaryChecklist.map((item) => (
                <li
                  key={item.label}
                  className="flex items-start gap-2 text-xs"
                >
                  <CheckCircle2
                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                      item.met ? 'text-[#3B6E5C]' : 'text-[#6E6A63]/50'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={
                      item.met
                        ? 'font-medium text-[#3B6E5C]'
                        : 'text-[#6E6A63]'
                    }
                  >
                    {item.label}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
        <Link
          href={primaryHref}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
        >
          <span>{primaryLabel}</span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Link>

        {secondaryHref && secondaryLabel && (
          <Link
            href={secondaryHref}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
          >
            <span>{secondaryLabel}</span>
          </Link>
        )}
      </div>
    </section>
  );
}
