import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { getCurrentUserContext } from '@/lib/data/queries';
import { LoginForm } from '@/components/auth/LoginForm';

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
      <div className="mx-auto max-w-lg rounded-2xl border border-[#F59E0B]/40 bg-[#12151E] p-6 space-y-3">
        <h1 className="text-xl font-bold text-[#F8FAFC]">Supabase Setup Required</h1>
        <p className="text-sm text-[#94A3B8]">
          Please configure your Supabase environment variables in <code>.env.local</code> before
          signing in.
        </p>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 py-2 text-sm font-semibold text-[#090A0F]"
        >
          Back to Feed
        </Link>
      </div>
    );
  }

  return (
    <div className="py-4 sm:py-10 space-y-6">
      <div className="mx-auto max-w-md">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC] transition"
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
