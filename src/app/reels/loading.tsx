export default function TastemakerReelsLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading Tastemaker Reels directory"
      className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6 pb-20 md:pb-12"
    >
      {/* Editorial Header Skeleton */}
      <section className="rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-8 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="w-full max-w-3xl space-y-3 min-w-0">
            <div className="h-6 w-36 animate-pulse rounded-full bg-[#F9ECE8]" />
            <div className="h-10 w-3/4 animate-pulse rounded-xl bg-[#ECE9E1] sm:h-12" />
            <div className="space-y-2">
              <div className="h-4 w-full animate-pulse rounded-lg bg-[#F1EFEA]" />
              <div className="h-4 w-4/5 animate-pulse rounded-lg bg-[#F1EFEA]" />
            </div>
          </div>
          <div className="h-11 w-48 shrink-0 animate-pulse rounded-full bg-[#ECE9E1]" />
        </div>
      </section>

      {/* Filter Bar Skeleton */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="h-11 animate-pulse rounded-full bg-[#ECE9E1] md:col-span-6" />
          <div className="flex flex-wrap gap-2 md:col-span-6 md:justify-end">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-11 w-24 animate-pulse rounded-full bg-[#F1EFEA]"
              />
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-[#E2DFD7] pt-3">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-11 w-28 animate-pulse rounded-full bg-[#F1EFEA]"
            />
          ))}
        </div>
      </section>

      {/* Reels Grid Skeleton */}
      <section className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="flex flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_20px_rgba(25,24,23,0.05)]"
          >
            <div className="p-3 pb-0">
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1.5">
                {[0, 1, 2].map((frame) => (
                  <div
                    key={frame}
                    className="aspect-[3/4] w-full animate-pulse rounded-lg bg-[#ECE9E1]"
                  />
                ))}
              </div>
            </div>
            <div className="flex flex-1 flex-col gap-3.5 p-4 sm:p-5">
              <div className="space-y-2">
                <div className="h-6 w-4/5 animate-pulse rounded bg-[#ECE9E1]" />
                <div className="h-4 w-full animate-pulse rounded bg-[#F1EFEA]" />
                <div className="h-4 w-2/3 animate-pulse rounded bg-[#F1EFEA]" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="h-5 w-28 animate-pulse rounded-full bg-[#F1EFEA]" />
                <div className="h-4 w-24 animate-pulse rounded bg-[#ECE9E1]" />
              </div>
              <div className="mt-auto h-11 w-full animate-pulse rounded-full bg-[#ECE9E1]" />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
