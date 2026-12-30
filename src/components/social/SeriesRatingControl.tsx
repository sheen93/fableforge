'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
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
  const pathname = usePathname();
  const loginHref = `/login?next=${encodeURIComponent(pathname || '/')}`;
  const [summary, setSummary] = useState<SeriesRatingSummary>(initialSummary);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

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
    <div className="relative inline-block shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="Rate series 1 to 10 stars"
        className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium tabular-nums transition-colors duration-150 ${
          summary.userRating !== null
            ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
            : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]/70'
        }`}
      >
        <Star
          className={`h-3.5 w-3.5 shrink-0 ${
            summary.average !== null || summary.userRating !== null
              ? 'fill-[#C84B31] text-[#C84B31]'
              : 'text-[#6E6A63]'
          }`}
        />
        <span className="whitespace-nowrap">
          {summary.average !== null ? summary.average.toFixed(1) : 'Rate'}
        </span>
        {summary.count > 0 && (
          <span className="whitespace-nowrap text-[11px] font-normal text-[#57534E]">
            ({summary.count})
          </span>
        )}
        {summary.userRating !== null && (
          <span className="whitespace-nowrap rounded-full bg-[#191817] px-2 py-0.5 text-[10px] font-semibold text-[#FAF9F6] tabular-nums">
            {summary.userRating}/10
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Select 1 to 10 star rating"
          className="absolute right-0 sm:left-0 sm:right-auto bottom-full mb-2 z-30 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-[#E2DFD7] bg-white p-3.5 shadow-[0_12px_36px_rgba(25,24,23,0.14)]"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5">
            <span className="font-serif text-sm font-medium text-[#191817]">
              Rate Series (1–10)
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close rating picker"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {!isAuthenticated ? (
            <div className="space-y-3 text-xs text-[#6E6A63]">
              <p>Sign in to rate this series from 1 to 10 stars.</p>
              <Link
                href={loginHref}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6]"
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
                      className={`min-h-[44px] rounded-xl border text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                        selected
                          ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                          : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:border-[#191817] hover:bg-[#ECE9E1]'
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
                  className="w-full min-h-[44px] min-w-[44px] rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[11px] font-medium text-[#6E6A63] hover:text-[#A63A22] transition-colors"
                >
                  Remove my {summary.userRating}/10 rating
                </button>
              )}

              {errorMsg && (
                <p className="text-[11px] text-[#A63A22]" role="alert">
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
