import { redirect } from 'next/navigation';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { getCurrentUserContext, getLibraryData } from '@/lib/data/queries';
import { LibraryVault } from '@/components/library/LibraryVault';

export default async function LibraryPage() {
  const { isConfigured, user } = await getCurrentUserContext();

  if (!isConfigured) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[#F59E0B]/40 bg-[#12151E] p-6 space-y-3">
        <h1 className="text-xl font-bold text-[#F8FAFC]">Supabase Setup Required</h1>
        <p className="text-sm text-[#94A3B8]">
          Connect your Supabase credentials in <code>.env.local</code> to access your personal
          library.
        </p>
      </div>
    );
  }

  if (!user) {
    redirect('/login?next=/library');
  }

  const libraryData = await getLibraryData(user.id);

  if (libraryData.error) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-500/30 bg-[#12151E] p-6 space-y-4">
        <h1 className="text-base font-bold text-red-200">Unable to load Saved Library</h1>
        <p className="text-xs sm:text-sm text-[#94A3B8]">{libraryData.error}</p>
        <Link
          href="/library"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F]"
        >
          <RefreshCw className="h-4 w-4" />
          Retry
        </Link>
      </div>
    );
  }

  return <LibraryVault data={libraryData} userEmail={user.email ?? 'Viewer'} />;
}
