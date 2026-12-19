export default function CommercialPitchSheetLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading commercial pitch sheet"
      className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6 pb-20 md:pb-12"
    >
      {/* Top Action Bar Skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="h-11 w-44 animate-pulse rounded-full bg-[#ECE9E1]" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="h-11 w-36 animate-pulse rounded-full bg-[#ECE9E1]" />
          <div className="h-11 w-44 animate-pulse rounded-full bg-[#ECE9E1]" />
        </div>
      </div>

      {/* Masthead Skeleton */}
      <section className="rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-8 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-6">
        <div className="h-3.5 w-64 animate-pulse rounded-full bg-[#ECE9E1]" />

        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:items-start">
            <div className="h-20 w-20 shrink-0 animate-pulse rounded-2xl bg-[#ECE9E1]" />
            <div className="min-w-0 flex-1 space-y-3">
              <div className="h-9 w-64 max-w-full animate-pulse rounded-xl bg-[#ECE9E1]" />
              <div className="flex flex-wrap gap-2">
                <div className="h-7 w-32 animate-pulse rounded-full bg-[#ECE9E1]" />
                <div className="h-7 w-28 animate-pulse rounded-full bg-[#F1EFEA]" />
                <div className="h-7 w-24 animate-pulse rounded-full bg-[#F1EFEA]" />
              </div>
              <div className="h-4 w-4/5 animate-pulse rounded bg-[#F1EFEA]" />
            </div>
          </div>

          <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col">
            <div className="h-11 w-56 animate-pulse rounded-full bg-[#DCD9D0]" />
            <div className="h-11 w-40 animate-pulse rounded-full bg-[#ECE9E1]" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-[#E2DFD7] pt-5 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-16 animate-pulse rounded-xl border border-[#E2DFD7] bg-[#FAF9F6]"
            />
          ))}
        </div>
      </section>

      {/* Flagship Reel Skeleton */}
      <section className="rounded-3xl border border-[#DCD9D0] bg-white p-4 sm:p-6 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="h-3 w-32 animate-pulse rounded bg-[#ECE9E1]" />
            <div className="h-7 w-64 animate-pulse rounded-lg bg-[#ECE9E1]" />
          </div>
          <div className="h-11 w-64 max-w-full animate-pulse rounded-full bg-[#ECE9E1]" />
        </div>

        <div className="rounded-2xl border border-[#DCD9D0] bg-[#ECEAE4] p-[4px]">
          <div className="aspect-[16/9] w-full animate-pulse rounded-xl bg-[#ECE9E1]" />
        </div>
      </section>

      {/* Two-Column Agency Ledger Skeleton */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {[0, 1].map((col) => (
          <div
            key={col}
            className="rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-6 shadow-[0_4px_24px_rgba(25,24,23,0.05)] space-y-5"
          >
            <div className="h-4 w-48 animate-pulse rounded bg-[#ECE9E1]" />
            <div className="space-y-2">
              <div className="h-4 w-full animate-pulse rounded bg-[#F1EFEA]" />
              <div className="h-4 w-11/12 animate-pulse rounded bg-[#F1EFEA]" />
              <div className="h-4 w-3/4 animate-pulse rounded bg-[#F1EFEA]" />
            </div>
            <div className="grid grid-cols-1 gap-3 border-t border-[#E2DFD7] pt-4 sm:grid-cols-3">
              {[0, 1, 2].map((stat) => (
                <div
                  key={stat}
                  className="h-16 animate-pulse rounded-xl border border-[#E2DFD7] bg-[#FAF9F6]"
                />
              ))}
            </div>
            <div className="space-y-2.5 border-t border-[#E2DFD7] pt-4">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="h-12 animate-pulse rounded-xl bg-[#FAF9F6] border border-[#E2DFD7]"
                />
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
