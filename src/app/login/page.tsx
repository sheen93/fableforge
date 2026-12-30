import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getCurrentUserContext } from '@/lib/data/queries';
import { LoginForm } from '@/components/auth/LoginForm';
import { FableForgeBrand } from '@/components/shared/FableForgeBrand';

export const metadata: Metadata = {
  title: 'Sign In',
  description:
    'Sign in to your FableForge Passport to save series in your Personal Vault and publish in Forge.',
};

interface LoginPageProps {
  searchParams: Promise<{ next?: string; error?: string }>;
}

function getSafeRelativeNext(rawNext: string | undefined): string {
  if (!rawNext) return '/';
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  return trimmed;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const nextPath = getSafeRelativeNext(params.next);
  const { isConfigured, user, creator } = await getCurrentUserContext();

  if (!isConfigured) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-lg rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <FableForgeBrand variant="stacked" tone="dark" size="lg" />
          <span className="inline-flex rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
            Configuration
          </span>
          <h1 className="font-serif text-2xl font-medium text-[#191817]">
            Supabase Setup Required
          </h1>
          <p className="text-sm text-[#6E6A63]">
            Please configure your Supabase environment variables in{' '}
            <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
              .env.local
            </code>{' '}
            before signing in.
          </p>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            Back to Feed
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 sm:px-5 md:px-0 py-2 sm:py-10 space-y-2 sm:space-y-5">
      <div className="hidden sm:block mx-auto max-w-md">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-2 text-xs font-medium text-[#6E6A63] hover:text-[#191817] transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Discovery Stream
        </Link>
      </div>

      <LoginForm
        nextPath={nextPath}
        initialError={params.error}
        currentUserEmail={user?.email ?? null}
        creatorHandle={creator?.handle ?? null}
      />
    </div>
  );
}
