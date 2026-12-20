export default function StudioRosterLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading Althing filmmaker roster"
      className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 space-y-6 pb-20 md:pb-12"
    >
      {/* Hero Skeleton */}
      <section className="rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-8 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="w-full max-w-3xl space-y-3">
            <div className="h-3.5 w-36 animate-pulse rounded-full bg-[#ECE9E1]" />
            <div className="h-10 w-3/4 animate-pulse rounded-xl bg-[#ECE9E1] sm:h-12" />
            <div className="space-y-2">
              <div className="h-4 w-full animate-pulse rounded-lg bg-[#F1EFEA]" />
              <div className="h-4 w-4/5 animate-pulse rounded-lg bg-[#F1EFEA]" />
            </div>
          </div>
          <div className="h-11 w-48 shrink-0 animate-pulse rounded-full bg-[#ECE9E1]" />
        </div>

        <div className="grid grid-cols-3 gap-2 border-t border-[#E2DFD7] pt-3 md:gap-3 md:pt-5">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border border-[#E2DFD7] bg-[#FAF9F6] p-2 md:flex-row md:items-start md:gap-3 md:p-3.5"
            >
              <div className="h-8 w-8 shrink-0 animate-pulse rounded-xl bg-[#ECE9E1] md:h-9 md:w-9" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3 w-16 animate-pulse rounded bg-[#ECE9E1] md:h-3.5 md:w-3/4" />
                <div className="hidden h-3 w-full animate-pulse rounded bg-[#F1EFEA] md:block" />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Filter Bar Skeleton */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="h-11 animate-pulse rounded-xl bg-[#ECE9E1] md:col-span-5" />
          <div className="h-11 animate-pulse rounded-xl bg-[#ECE9E1] md:col-span-3" />
          <div className="h-11 animate-pulse rounded-xl bg-[#ECE9E1] md:col-span-2" />
          <div className="h-11 animate-pulse rounded-xl bg-[#ECE9E1] md:col-span-2" />
        </div>
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div
              key={idx}
              className="h-11 w-28 animate-pulse rounded-full bg-[#F1EFEA]"
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-[#E2DFD7] pt-3">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-11 w-24 animate-pulse rounded-full bg-[#F1EFEA]"
            />
          ))}
        </div>
      </section>

      {/* Cards Grid Skeleton */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="flex flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_24px_rgba(25,24,23,0.05)]"
          >
            <div className="p-3 pb-0">
              <div className="rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-[4px]">
                <div className="aspect-[16/9] w-full animate-pulse rounded-lg bg-[#ECE9E1]" />
              </div>
            </div>
            <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <div className="h-12 w-12 shrink-0 animate-pulse rounded-full bg-[#ECE9E1]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-5 w-2/3 animate-pulse rounded bg-[#ECE9E1]" />
                  <div className="h-3.5 w-1/3 animate-pulse rounded bg-[#F1EFEA]" />
                  <div className="h-5 w-32 animate-pulse rounded-full bg-[#ECE9E1]" />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="h-4 w-full animate-pulse rounded bg-[#F1EFEA]" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-[#F1EFEA]" />
              </div>
              <div className="h-4 w-1/2 animate-pulse rounded bg-[#ECE9E1]" />
              <div className="flex flex-wrap gap-1.5">
                {[0, 1, 2, 3].map((pill) => (
                  <div
                    key={pill}
                    className="h-6 w-16 animate-pulse rounded-full bg-[#F1EFEA]"
                  />
                ))}
              </div>
              <div className="h-14 w-full animate-pulse rounded-xl bg-[#FAF9F6] border border-[#E2DFD7]" />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="h-11 animate-pulse rounded-full bg-[#ECE9E1]" />
                <div className="h-11 animate-pulse rounded-full bg-[#DCD9D0]" />
              </div>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
