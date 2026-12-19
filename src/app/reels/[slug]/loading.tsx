export default function TastemakerReelDetailLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading Tastemaker Reel"
      className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-7 pb-20 md:pb-12"
    >
      {/* Back link skeleton */}
      <div className="h-11 w-40 animate-pulse rounded-full bg-[#ECE9E1]" />

      {/* Editorial Reel Header Skeleton */}
      <section className="rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-8 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="h-6 w-28 animate-pulse rounded-full bg-[#F1EFEA]" />
          <div className="h-4 w-36 animate-pulse rounded bg-[#ECE9E1]" />
        </div>
        <div className="space-y-3">
          <div className="h-10 w-3/4 animate-pulse rounded-xl bg-[#ECE9E1] sm:h-12" />
          <div className="h-4 w-full max-w-2xl animate-pulse rounded-lg bg-[#F1EFEA]" />
          <div className="h-4 w-2/3 max-w-xl animate-pulse rounded-lg bg-[#F1EFEA]" />
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#E2DFD7]">
          <div className="h-11 w-44 animate-pulse rounded-full bg-[#ECE9E1]" />
          <div className="h-11 w-32 animate-pulse rounded-full bg-[#F1EFEA]" />
          <div className="h-5 w-32 animate-pulse rounded bg-[#F1EFEA] sm:ml-auto" />
        </div>
      </section>

      {/* Numbered Film Strip Skeleton */}
      <section className="space-y-4">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="grid grid-cols-1 gap-4 rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:grid-cols-12 sm:gap-5 sm:p-5 shadow-[0_4px_18px_rgba(25,24,23,0.04)]"
          >
            <div className="flex items-start gap-3 sm:col-span-4 min-w-0">
              <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-[#ECE9E1]" />
              <div className="flex-1 rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1">
                <div className="aspect-[16/10] w-full animate-pulse rounded-lg bg-[#ECE9E1]" />
              </div>
            </div>
            <div className="flex flex-col gap-3 sm:col-span-8 min-w-0">
              <div className="space-y-2">
                <div className="h-6 w-2/3 animate-pulse rounded bg-[#ECE9E1]" />
                <div className="h-4 w-full animate-pulse rounded bg-[#F1EFEA]" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-[#F1EFEA]" />
              </div>
              <div className="h-16 w-full animate-pulse rounded-xl bg-[#F6F4EF] border border-[#E2DFD7]" />
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex gap-1.5">
                  <div className="h-6 w-16 animate-pulse rounded-full bg-[#F1EFEA]" />
                  <div className="h-6 w-20 animate-pulse rounded-full bg-[#F1EFEA]" />
                </div>
                <div className="h-11 w-40 animate-pulse rounded-full bg-[#ECE9E1]" />
              </div>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
