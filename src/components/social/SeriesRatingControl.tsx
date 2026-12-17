'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Star, X } from 'lucide-react';
import type { SeriesRatingSummary } from '@/lib/types/database.types';

interface SeriesRatingControlProps {
  seriesId: string;
  initialSummary: SeriesRatingSummary;
  isAuthenticated: boolean;
  onSummaryChange?: (summary: SeriesRatingSummary) => void;
}

const SCORE_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function SeriesRatingControl({
  seriesId,
  initialSummary,
  isAuthenticated,
  onSummaryChange,
}: SeriesRatingControlProps) {
  const router = useRouter();
  const [summary, setSummary] = useState<SeriesRatingSummary>(initialSummary);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const submitRating = async (score: number) => {
    setErrorMsg(null);
    if (!isAuthenticated) {
      const next =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}`
          : '/';
      router.push(`/login?next=${encodeURIComponent(next)}`);
      return;
    }

    setPending(true);
    try {
      const response = await fetch('/api/ratings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesId, rating: score }),
      });

      const data = (await response.json()) as Partial<SeriesRatingSummary> & { error?: string };
      if (!response.ok) {
        setErrorMsg(data.error ?? 'Unable to save rating.');
        return;
      }

      const nextSummary: SeriesRatingSummary = {
        average: data.average ?? score,
        count: data.count ?? Math.max(1, summary.count),
        userRating: data.userRating ?? score,
      };
      setSummary(nextSummary);
      onSummaryChange?.(nextSummary);
      setOpen(false);
      router.refresh();
    } catch (err) {
      console.error('[SeriesRatingControl] save rating failed:', err);
      setErrorMsg('Network error saving rating.');
    } finally {
      setPending(false);
    }
  };

  const clearRating = async () => {
    if (!isAuthenticated || pending) return;
    setErrorMsg(null);
    setPending(true);
    try {
      const response = await fetch('/api/ratings', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesId }),
      });

      const data = (await response.json()) as Partial<SeriesRatingSummary> & { error?: string };
      if (!response.ok) {
        setErrorMsg(data.error ?? 'Unable to clear rating.');
        return;
      }

      const nextSummary: SeriesRatingSummary = {
        average: data.average ?? null,
        count: data.count ?? 0,
        userRating: null,
      };
      setSummary(nextSummary);
      onSummaryChange?.(nextSummary);
      setOpen(false);
      router.refresh();
    } catch (err) {
      console.error('[SeriesRatingControl] clear rating failed:', err);
      setErrorMsg('Network error clearing rating.');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="Rate series 1 to 10 stars"
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
          summary.userRating !== null
            ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F59E0B]'
            : 'border-[#1E2433] bg-[#161B26] text-[#F8FAFC] hover:border-[#F59E0B]/50'
        }`}
      >
        <Star
          className={`h-4 w-4 ${
            summary.average !== null || summary.userRating !== null
              ? 'fill-[#F59E0B] text-[#F59E0B]'
              : 'text-[#94A3B8]'
          }`}
        />
        <span>{summary.average !== null ? summary.average.toFixed(1) : 'Rate'}</span>
        {summary.count > 0 && (
          <span className="text-[11px] font-normal text-[#94A3B8]">({summary.count})</span>
        )}
        {summary.userRating !== null && (
          <span className="rounded bg-[#090A0F]/70 px-1.5 py-0.5 text-[10px] text-[#F59E0B]">
            You: {summary.userRating}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Select 1 to 10 star rating"
          className="absolute left-0 bottom-full mb-2 z-30 w-72 rounded-2xl border border-[#1E2433] bg-[#161B26] p-3.5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 pb-2">
            <span className="text-xs font-semibold text-[#F8FAFC]">
              Rate Series (1–10 ★)
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close rating picker"
              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {!isAuthenticated ? (
            <div className="space-y-2.5 text-xs text-[#94A3B8]">
              <p>Sign in to rate this series from 1 to 10 stars.</p>
              <Link
                href="/login"
                className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[#F59E0B] px-3 text-xs font-bold text-[#090A0F]"
              >
                Sign In to Rate
              </Link>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-5 gap-1.5">
                {SCORE_VALUES.map((score) => {
                  const selected = summary.userRating === score;
                  return (
                    <button
                      key={score}
                      type="button"
                      disabled={pending}
                      onClick={() => submitRating(score)}
                      className={`min-h-11 rounded-xl border text-xs font-bold transition disabled:opacity-50 ${
                        selected
                          ? 'border-[#F59E0B] bg-[#F59E0B] text-[#090A0F]'
                          : 'border-[#1E2433] bg-[#090A0F] text-[#F8FAFC] hover:border-[#F59E0B]/60 hover:text-[#F59E0B]'
                      }`}
                    >
                      {score}
                    </button>
                  );
                })}
              </div>

              {summary.userRating !== null && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={clearRating}
                  className="w-full min-h-9 rounded-lg border border-[#1E2433] bg-[#090A0F] text-[11px] font-medium text-[#94A3B8] hover:text-red-300"
                >
                  Remove my {summary.userRating}★ rating
                </button>
              )}

              {errorMsg && (
                <p className="text-[11px] text-red-300" role="alert">
                  {errorMsg}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
