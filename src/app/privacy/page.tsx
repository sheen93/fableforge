import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Mail, ShieldCheck } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'Privacy Policy for FableForge — how account credentials, creator profiles, Show Bibles, and browser preferences are handled.',
};

export default function PrivacyPolicyPage() {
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
          href="/terms"
          className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/80 px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
        >
          Terms of Service
        </Link>
      </div>

      <article className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-10 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-8">
        <header className="border-b border-[#E2DFD7] pb-6 space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#E6EFEA] px-3 py-1 text-[11px] font-semibold text-[#3B6E5C]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Legal &amp; Data Stewardship</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
            Privacy Policy
          </h1>
          <p className="text-xs font-medium text-[#6E6A63] tabular-nums">
            Effective Date: December 17, 2026 · FableForge
          </p>
        </header>

        <div className="space-y-6 text-sm leading-relaxed text-[#191817]">
          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              1. Information We Collect
            </h2>
            <p className="text-[#6E6A63]">
              When you sign in with Google OAuth, email and password, or a magic link through
              Supabase Authentication, we receive your email address and basic authentication
              identifiers (and your Google display name or avatar URL when provided by Google). If
              you activate a Forge channel, we also store the public handle, display name,
              bio, social links, series metadata, episode embed IDs, and Show Bible entries you
              voluntarily submit.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              2. How We Use Information
            </h2>
            <p className="text-[#6E6A63]">
              We use your account data solely to authenticate your session, maintain your Personal
              Vault (saved series, followed creators, ratings, and watch progress), publish your
              Forge series and Show Bibles, and prevent abuse. We do not sell your personal
              information or use your private account credentials for third-party advertising.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              3. Embedded Media, Outbound Links &amp; Local Storage
            </h2>
            <p className="text-[#6E6A63]">
              FableForge does not host raw MP4/MOV video uploads; video playback is embedded from
              external providers such as YouTube and Vimeo, which are governed by their own privacy
              policies. Clicking outbound partner tool links records anonymous referral telemetry via{' '}
              <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
                /api/out
              </code>
              . Optional browser <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">localStorage</code>{' '}
              is used on your device for custom Vault shelves, saved episode/prompt bookmarks, and
              offline playback resume queues.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              4. Cookies &amp; Session Management
            </h2>
            <p className="text-[#6E6A63]">
              Essential HTTP cookies are used to preserve PKCE OAuth verification and authenticated
              Supabase sessions across page requests. You may sign out at any time from your
              account menu or{' '}
              <Link
                href="/login"
                className="inline-flex min-h-[44px] items-center px-1.5 -my-2.5 font-medium text-[#191817] underline underline-offset-2"
              >
                Sign In
              </Link>{' '}
              page.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              5. Data Retention &amp; Deletion Requests
            </h2>
            <p className="text-[#6E6A63]">
              You can edit or delete your published series and episodes directly in Forge.
              To request full deletion of your account and associated records, contact us at the
              address below.
            </p>
          </section>
        </div>

        <footer className="border-t border-[#E2DFD7] pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Privacy Contact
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
