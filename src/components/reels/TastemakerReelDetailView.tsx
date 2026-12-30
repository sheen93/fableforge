'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  Copy,
  Film,
  Info,
  Layers,
  Play,
  Quote,
  Share2,
} from 'lucide-react';
import type { TastemakerReelDetailViewProps } from '@/lib/types/phase10-community-pilots-hooks.types';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';

export function TastemakerReelDetailView({
  reel,
  isAuthenticated,
  schema0010Applied,
  isCurator = false,
}: TastemakerReelDetailViewProps) {
  const [cloneCount, setCloneCount] = useState(reel.cloneCount);
  const [cloning, setCloning] = useState(false);
  const [cloneSuccess, setCloneSuccess] = useState(false);
  const [cloneMessage, setCloneMessage] = useState<string | null>(null);
  const [cloneError, setCloneError] = useState<string | null>(null);
  const [requiresSignIn, setRequiresSignIn] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCloneToVault = async () => {
    if (cloning) return;
    setCloneError(null);
    setCloneMessage(null);
    setRequiresSignIn(false);

    if (!isAuthenticated) {
      setRequiresSignIn(true);
      setCloneMessage('Sign in to clone this reel into your Personal Vault.');
      return;
    }

    setCloning(true);
    try {
      const response = await fetch('/api/vault/shelves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'clone_reel',
          slug: reel.slug,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        migration0010Required?: boolean;
        cloneCount?: number;
      };

      if (response.status === 401) {
        setRequiresSignIn(true);
        setCloneMessage('Sign in to clone this reel into your Personal Vault.');
        return;
      }

      if (payload.migration0010Required) {
        setCloneMessage(
          isCurator
            ? 'Cloud Vault cloning activates once Migration 0010 is applied. Your local Vault remains ready in the meantime.'
            : 'Cloud Vault cloning is temporarily unavailable. Your local Vault remains ready in the meantime.'
        );
        return;
      }

      if (!response.ok) {
        setCloneError(payload.error ?? 'Unable to clone this reel right now.');
        return;
      }

      setCloneSuccess(true);
      setCloneCount((prev) =>
        typeof payload.cloneCount === 'number' ? payload.cloneCount : prev + 1
      );
      setCloneMessage(
        payload.message ?? 'Cloned to your Personal Vault shelves.'
      );
    } catch (err) {
      console.error('[TastemakerReelDetailView] clone failed:', err);
      setCloneError('Network error while cloning this reel.');
    } finally {
      setCloning(false);
    }
  };

  const handleShareReel = async () => {
    const sharePath = `/reels/${encodeURIComponent(reel.slug)}`;
    const shareUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${sharePath}` : sharePath;

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2200);
      } else {
        setCloneMessage(`Share URL: ${shareUrl}`);
      }
    } catch (err) {
      console.warn('[TastemakerReelDetailView] clipboard copy failed:', err);
      setCloneMessage(`Share URL: ${shareUrl}`);
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pt-4 md:px-0 md:pt-0 pb-8 space-y-7">
      {/* Back Link */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/reels"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>All Tastemaker Reels</span>
        </Link>

        {reel.ownerHandle && (
          <Link
            href={`/creator/${encodeURIComponent(reel.ownerHandle)}`}
            className="inline-flex min-h-[44px] items-center rounded-full px-3 text-xs font-medium text-[#6E6A63] hover:text-[#A63A22] transition-colors"
          >
            @{reel.ownerHandle}
          </Link>
        )}
      </div>

      {/* Editorial Showcase Header */}
      <section className="rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-8 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-5">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <ClassBadgePill
            profileClass={reel.ownerClass}
            makerLevel={reel.ownerMakerLevel}
            size="md"
          />
          <span className="text-xs sm:text-sm font-medium text-[#191817] truncate">
            Curated by {reel.ownerDisplayName}
          </span>
          {(reel.source === 'fallback' || !schema0010Applied) && (
            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#57534E]">
              Showcase Edition
            </span>
          )}
        </div>

        <div className="space-y-3 min-w-0">
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-medium tracking-[-0.02em] text-[#191817]">
            {reel.name}
          </h1>
          <p className="max-w-3xl text-sm sm:text-base leading-relaxed text-[#6E6A63]">
            {reel.tagline || 'A curated screening reel from the FableForge archive.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-[#E2DFD7] pt-5">
          <button
            type="button"
            disabled={cloning}
            onClick={handleCloneToVault}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 text-xs font-semibold transition-colors disabled:opacity-60 ${
              cloneSuccess
                ? 'bg-[#E6EFEA] border border-[#3B6E5C]/30 text-[#3B6E5C]'
                : 'bg-[#191817] text-[#FAF9F6] hover:opacity-90'
            }`}
          >
            {cloneSuccess ? (
              <>
                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Cloned to Vault</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{cloning ? 'Cloning...' : 'Clone to My Vault'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleShareReel}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            {copiedLink ? (
              <>
                <Check className="h-4 w-4 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                <span className="text-[#3B6E5C]">Copied Link</span>
              </>
            ) : (
              <>
                <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Share Reel</span>
              </>
            )}
          </button>

          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#6E6A63] tabular-nums sm:ml-auto">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              {reel.items.length} {reel.items.length === 1 ? 'selection' : 'selections'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Copy className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
              {cloneCount} {cloneCount === 1 ? 'clone' : 'clones'}
            </span>
          </div>
        </div>

        {/* Inline Feedback Notices */}
        {cloneMessage && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCD9D0] bg-[#F6F4EF] px-4 py-3 text-xs text-[#191817]"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Info className="h-4 w-4 shrink-0 text-[#3B6E5C] mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{cloneMessage}</span>
            </div>
            {requiresSignIn ? (
              <Link
                href={`/login?next=${encodeURIComponent(`/reels/${reel.slug}`)}`}
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
              >
                Sign In
              </Link>
            ) : cloneSuccess ? (
              <Link
                href="/library"
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C] hover:opacity-90"
              >
                Open My Vault
              </Link>
            ) : null}
          </div>
        )}

        {cloneError && (
          <div
            role="alert"
            className="rounded-2xl border border-[#C84B31]/30 bg-[#F9ECE8] px-4 py-3 text-xs font-medium text-[#A63A22]"
          >
            {cloneError}
          </div>
        )}
      </section>

      {isCurator && !schema0010Applied && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#DCD9D0] bg-[#ECE9E1] p-4 text-xs text-[#191817]">
          <Info className="h-4 w-4 shrink-0 text-[#C84B31] mt-0.5" aria-hidden="true" />
          <p className="text-[#57534E]">
            Displaying editorial showcase reel until Migration 0010 is applied in Postgres.
          </p>
        </div>
      )}

      {/* Numbered Letterboxd-Style Film Strip */}
      <section aria-label="Reel selections" className="space-y-4">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
            Screening Order
          </h2>
          <span className="text-xs font-medium text-[#6E6A63] tabular-nums">
            {reel.items.length} {reel.items.length === 1 ? 'work' : 'works'}
          </span>
        </div>

        {reel.items.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center text-sm text-[#6E6A63]">
            This reel does not have any series selections yet.
          </div>
        ) : (
          <ol className="space-y-4">
            {reel.items.map((item, idx) => {
              const indexLabel = String(idx + 1).padStart(2, '0');
              return (
                <li
                  key={`${item.seriesId}-${idx}`}
                  className="grid grid-cols-1 gap-4 rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:grid-cols-12 sm:gap-6 sm:p-5 shadow-[0_4px_18px_rgba(25,24,23,0.04)] min-w-0"
                >
                  {/* Number + Poster Bezel */}
                  <div className="flex items-start gap-3 sm:col-span-4 min-w-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#F1EFEA] font-serif text-sm font-medium text-[#191817] tabular-nums">
                      {indexLabel}
                    </span>
                    <Link
                      href={`/series/${encodeURIComponent(item.slug)}`}
                      className="block flex-1 min-w-0 overflow-hidden rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 group"
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-lg bg-[#ECE9E1]">
                        <SafeImage
                          src={item.posterUrl}
                          alt={item.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          fallback={
                            <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#ECEAE4] text-[#57534E]">
                              <Film className="h-5 w-5 text-[#57534E]" aria-hidden="true" />
                              <span className="text-[11px] font-medium tabular-nums text-[#57534E]">
                                {item.primaryAspectRatio}
                              </span>
                            </div>
                          }
                        />
                      </div>
                    </Link>
                  </div>

                  {/* Details + Tastemaker Note */}
                  <div className="flex flex-col justify-between gap-3.5 sm:col-span-8 min-w-0">
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                        <Link
                          href={`/series/${encodeURIComponent(item.slug)}`}
                          className="inline-flex min-h-[44px] items-center min-w-0"
                        >
                          <h3 className="font-serif text-xl sm:text-2xl font-medium text-[#191817] hover:text-[#A63A22] transition-colors">
                            {item.title}
                          </h3>
                        </Link>
                        <Link
                          href={`/creator/${encodeURIComponent(item.creatorHandle)}`}
                          className="inline-flex min-h-[44px] shrink-0 items-center text-xs font-medium text-[#6E6A63] hover:text-[#191817] transition-colors"
                        >
                          {item.creatorDisplayName} · @{item.creatorHandle}
                        </Link>
                      </div>

                      <p className="text-xs sm:text-sm leading-relaxed text-[#6E6A63]">
                        {item.logline}
                      </p>

                      {item.curatorNote && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-[#E2DFD7] border-l-4 border-l-[#C84B31] bg-[#F6F4EF] p-3.5">
                          <Quote
                            className="h-4 w-4 shrink-0 text-[#C84B31] mt-0.5"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                              Tastemaker&apos;s Note
                            </p>
                            <p className="text-xs sm:text-sm leading-relaxed text-[#191817]">
                              {item.curatorNote}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="rounded-full border border-[#E2DFD7] bg-[#ECEAE4] px-2.5 py-1 text-[11px] font-medium text-[#191817] tabular-nums">
                          {item.primaryAspectRatio}
                        </span>
                        {item.genreTags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-[#F1EFEA] px-2.5 py-1 text-[11px] font-medium text-[#57534E]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>

                      <Link
                        href={`/series/${encodeURIComponent(item.slug)}`}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>Watch in Theater</span>
                      </Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
