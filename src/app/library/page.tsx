import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { getCurrentUserContext, getLibraryData } from '@/lib/data/queries';
import { LibraryVault } from '@/components/library/LibraryVault';

export const metadata: Metadata = {
  title: 'Personal Vault',
  description:
    'Resume watching synthetic cinema, browse your saved series, episodes, Show Bible prompt stacks, and followed auteurs.',
};

export default async function LibraryPage() {
  const { isConfigured, user } = await getCurrentUserContext();

  if (!isConfigured) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-lg rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-3">
          <span className="inline-flex rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
            Configuration
          </span>
          <h1 className="font-serif text-2xl font-medium text-[#191817]">
            Supabase Setup Required
          </h1>
          <p className="text-sm text-[#6E6A63]">
            Connect your Supabase credentials in{' '}
            <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
              .env.local
            </code>{' '}
            to access your Personal Vault.
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    redirect('/login?next=/library');
  }

  const libraryData = await getLibraryData(user.id);

  if (libraryData.error) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#C84B31]/10 text-[#C84B31]">
              <AlertCircle className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <h1 className="font-serif text-xl font-medium text-[#191817]">
                Unable to load Personal Vault
              </h1>
              <p className="text-sm text-[#6E6A63]">{libraryData.error}</p>
            </div>
          </div>
          <Link
            href="/library"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </Link>
        </div>
      </div>
    );
  }

  return <LibraryVault data={libraryData} userEmail={user.email ?? 'Viewer'} />;
}
