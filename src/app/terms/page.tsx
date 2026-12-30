import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, FileText, Mail } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Terms of Service for FableForge — creator rights, embedded cinema links, Show Bible disclosures, and platform conduct.',
};

export default function TermsOfServicePage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to FableForge
        </Link>

        <Link
          href="/privacy"
          className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/80 px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
        >
          Privacy Policy
        </Link>
      </div>

      <article className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-10 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-8">
        <header className="border-b border-[#E2DFD7] pb-6 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold text-[#191817]">
            <FileText className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            <span>Platform Agreement</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
            Terms of Service
          </h1>
          <p className="text-xs font-medium text-[#6E6A63] tabular-nums">
            Effective Date: December 17, 2026 · FableForge
          </p>
        </header>

        <div className="space-y-6 text-sm leading-relaxed text-[#191817]">
          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              1. Acceptance of Terms
            </h2>
            <p className="text-[#6E6A63]">
              By accessing or using FableForge, you agree to these Terms of Service and our{' '}
              <Link
                href="/privacy"
                className="inline-flex min-h-[44px] items-center px-1.5 -my-2.5 font-medium text-[#191817] underline underline-offset-2"
              >
                Privacy Policy
              </Link>
              . If you do not agree, please discontinue use of the service.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              2. Creator Content &amp; Provenance Accuracy
            </h2>
            <p className="text-[#6E6A63]">
              Creators retain ownership of the original scripts, storyboards, prompts, and Show Bible
              documentation they publish on FableForge. By submitting external YouTube or Vimeo
              links and Show Bible records, you represent that you hold the necessary rights to share
              those works and that any human authorship logs, AI tool disclosures, or USCO dossier
              details you publish are accurate to the best of your knowledge.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              3. Acceptable Use
            </h2>
            <p className="text-[#6E6A63]">
              You agree not to publish unlawful, defamatory, infringing, or deceptive material,
              attempt to bypass authentication or row-level security controls, or scrape or
              disrupt platform endpoints. We reserve the right to unpublish or remove content that
              violates these rules or applicable law.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              4. Third-Party Services &amp; Outbound Tool Links
            </h2>
            <p className="text-[#6E6A63]">
              FableForge embeds third-party video players and provides outbound links to AI
              generation and post-production tools (some of which may carry referral parameters). We
              are not responsible for the availability, billing, or terms of third-party sites.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              5. Disclaimer &amp; Limitation of Liability
            </h2>
            <p className="text-[#6E6A63]">
              FableForge is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo; without
              warranties of any kind. Printable USCO dossiers are archival provenance summaries
              compiled from creator-supplied records and do not constitute legal advice or official
              government registration.
            </p>
          </section>
        </div>

        <footer className="border-t border-[#E2DFD7] pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Legal &amp; Support Contact
            </p>
            <a
              href="mailto:msheen.ameen@gmail.com"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#ECE9E1] px-3.5 text-sm font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
            >
              <Mail className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              msheen.ameen@gmail.com
            </a>
          </div>

          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            Return to Discovery Feed
          </Link>
        </footer>
      </article>
    </div>
  );
}
