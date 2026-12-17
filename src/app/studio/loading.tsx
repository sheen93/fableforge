export default function StudioLoading() {
  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 space-y-4">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 animate-pulse rounded-full bg-[#161B26]" />
          <div className="space-y-2">
            <div className="h-6 w-48 animate-pulse rounded bg-[#161B26]" />
            <div className="h-3.5 w-36 animate-pulse rounded bg-[#161B26]" />
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 space-y-4">
        <div className="h-7 w-64 animate-pulse rounded bg-[#161B26]" />
        <div className="h-36 w-full animate-pulse rounded-xl bg-[#161B26]" />
      </div>
    </div>
  );
}
