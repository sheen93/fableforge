'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, FileText, ShieldCheck, X } from 'lucide-react';
import {
  buildHeadlessProvenanceSnippets,
  type ProvenanceFingerprintResult,
} from '@/lib/provenance/fingerprint';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';

export interface HeadlessBadgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  seriesSlug: string;
  seriesTitle: string;
  creatorHandle: string;
  creatorDisplayName: string;
  toolNames: string[];
  fingerprint: ProvenanceFingerprintResult;
}

type SnippetCardKey = 'youtube' | 'social' | 'markdown' | 'html';

export function HeadlessBadgeModal({
  isOpen,
  onClose,
  seriesSlug,
  seriesTitle,
  creatorHandle,
  creatorDisplayName,
  toolNames,
  fingerprint,
}: HeadlessBadgeModalProps) {
  const titleId = useId();
  const [resolvedOrigin, setResolvedOrigin] = useState<string>(() =>
    getCanonicalSiteOrigin()
  );
  const [copiedKey, setCopiedKey] = useState<SnippetCardKey | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string>('');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.origin) {
      setResolvedOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const snippets = useMemo(
    () =>
      buildHeadlessProvenanceSnippets({
        siteOrigin: resolvedOrigin,
        seriesSlug,
        seriesTitle,
        creatorDisplayName: creatorDisplayName || creatorHandle,
        creatorHandle,
        toolNames,
        fingerprint,
      }),
    [
      resolvedOrigin,
      seriesSlug,
      seriesTitle,
      creatorDisplayName,
      creatorHandle,
      toolNames,
      fingerprint,
    ]
  );

  const handleCopySnippet = async (
    key: SnippetCardKey,
    title: string,
    value: string
  ) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        console.warn('[HeadlessBadgeModal] clipboard API unavailable in this context');
        return;
      }

      setCopiedKey(key);
      setCopiedLabel(`${title} copied to clipboard`);

      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
        setCopiedLabel('');
      }, 2000);
    } catch (err) {
      console.warn('[HeadlessBadgeModal] unable to copy provenance snippet:', err);
    }
  };

  if (!isOpen) {
    return null;
  }

  const encodedSlug = encodeURIComponent(seriesSlug);
  const badgePath = `/api/badge/${encodedSlug}`;
  const certificatePath = `/series/${encodedSlug}/certificate`;

  const snippetCards: Array<{
    key: SnippetCardKey;
    title: string;
    subtitle: string;
    value: string;
  }> = [
    {
      key: 'youtube',
      title: 'YouTube / Vimeo Description Disclosure',
      subtitle: 'Paste directly into video descriptions for USCO & EU AI Act Art. 50 credits.',
      value: snippets.youtubeDescription,
    },
    {
      key: 'social',
      title: 'X / Social Launch Snippet',
      subtitle: 'Compact provenance callout linking back to your interactive Show Bible.',
      value: snippets.socialBioOrPost,
    },
    {
      key: 'markdown',
      title: 'Markdown Provenance Badge',
      subtitle: 'For GitHub READMEs, Substack posts, Hugging Face model cards, and Notion docs.',
      value: snippets.markdownBadge,
    },
    {
      key: 'html',
      title: 'HTML Website Embed Badge',
      subtitle: 'Drop directly into director portfolios, production sites, or press kits.',
      value: snippets.htmlBadge,
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#191817]/40 p-0 sm:p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-[#DCD9D0] bg-white p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_20px_60px_rgba(25,24,23,0.18)] space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <span
                className="h-2 w-2 rounded-full bg-[#C84B31] shrink-0"
                aria-hidden="true"
              />
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
                Headless Provenance Distribution
              </p>
            </div>
            <h2
              id={titleId}
              className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.015em] text-[#191817]"
            >
              Embed Badge &amp; Distribution Credits
            </h2>
            <p className="text-xs text-[#6E6A63] truncate">
              {seriesTitle} · Directed by {creatorDisplayName || creatorHandle} (@{creatorHandle})
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close embed badge modal"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Live SVG Badge Preview & SHA-256 Readout */}
        <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Live SVG Provenance Shield
              </span>
              <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={badgePath}
                  alt={`FableForge USCO Provenance shield for ${seriesTitle}`}
                  className="h-7 w-auto"
                />
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                    fingerprint.uscoVerified
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {fingerprint.schemaVersion} · {fingerprint.shortHash}
                  </span>
                </span>
              </div>
            </div>

            <Link
              href={certificatePath}
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View USCO Dossier</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>

          <div className="rounded-lg border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-2.5 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              <span>Cryptographic SHA-256 Digest ({fingerprint.schemaVersion})</span>
              <span className="tabular-nums">
                {fingerprint.canonicalByteLength} canonical bytes
              </span>
            </div>
            <p className="text-xs font-medium text-[#191817] break-all select-all tabular-nums">
              {fingerprint.sha256}
            </p>
          </div>
        </div>

        {/* Accessible Live Announcement Region */}
        <p className="sr-only" aria-live="polite">
          {copiedLabel}
        </p>

        {/* 4 Copy Cards */}
        <div className="space-y-3">
          {snippetCards.map((card) => {
            const isCopied = copiedKey === card.key;
            return (
              <section
                key={card.key}
                className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <h3 className="text-xs font-semibold text-[#191817]">
                      {card.title}
                    </h3>
                    <p className="text-[11px] text-[#6E6A63]">{card.subtitle}</p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopySnippet(card.key, card.title, card.value)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                      isCopied
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                <pre className="overflow-x-auto rounded-lg border border-[#E2DFD7] bg-white p-3 font-sans text-[11px] leading-relaxed text-[#191817] whitespace-pre-wrap break-all tabular-nums">
                  <code className="font-sans">{card.value}</code>
                </pre>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
