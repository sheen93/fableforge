export default function ExploreLoading() {
  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 space-y-4">
        <div className="h-7 w-64 animate-pulse rounded bg-[#161B26]" />
        <div className="h-12 w-full animate-pulse rounded-xl bg-[#161B26]" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-32 animate-pulse rounded-2xl border border-[#1E2433] bg-[#12151E]"
          />
        ))}
      </div>
    </div>
  );
}
