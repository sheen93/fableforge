export default function SeriesTheaterLoading() {
  return (
    <div className="space-y-6">
      <div className="border-b border-[#1E2433] pb-5 space-y-3">
        <div className="h-4 w-28 animate-pulse rounded bg-[#161B26]" />
        <div className="h-8 w-72 animate-pulse rounded bg-[#161B26]" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-[#161B26]" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <div className="aspect-video w-full animate-pulse rounded-xl border border-[#1E2433] bg-[#12151E]" />
          <div className="h-20 w-full animate-pulse rounded-xl border border-[#1E2433] bg-[#12151E]" />
        </div>
        <div className="hidden lg:block lg:col-span-4">
          <div className="h-96 w-full animate-pulse rounded-xl border border-[#1E2433] bg-[#12151E]" />
        </div>
      </div>
    </div>
  );
}
