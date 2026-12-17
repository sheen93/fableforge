export default function HomeLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading FableForge home discovery stream">
      {/* Mobile Compact Editorial Header Skeleton */}
      <div className="md:hidden sticky top-0 z-40 border-b border-[#E2DFD7] bg-[#F6F4EF]/95 px-4 py-3 backdrop-blur-md flex items-center justify-between gap-2">
        <div className="h-7 w-28 animate-pulse rounded-md bg-[#ECE9E1]" />
        <div className="flex items-center gap-2.5">
          <div className="h-5 w-16 animate-pulse rounded-full bg-[#ECE9E1]" />
          <div className="h-5 w-12 animate-pulse rounded-full bg-[#ECE9E1]" />
          <div className="h-5 w-16 animate-pulse rounded-full bg-[#ECE9E1]" />
          <div className="h-10 w-10 animate-pulse rounded-full bg-[#ECE9E1]" />
        </div>
      </div>

      {/* Desktop View Switcher Bar Skeleton */}
      <div className="hidden md:flex items-center justify-between border-b border-[#E2DFD7] pb-3">
        <div className="flex items-center gap-5">
          <div className="h-6 w-24 animate-pulse rounded-full bg-[#ECE9E1]" />
          <div className="h-6 w-16 animate-pulse rounded-full bg-[#ECE9E1]" />
          <div className="h-6 w-20 animate-pulse rounded-full bg-[#ECE9E1]" />
        </div>
        <div className="h-9 w-56 animate-pulse rounded-full bg-[#ECE9E1]" />
      </div>

      {/* ACTIVE BOARDS & SEQUENCES Skeleton Row */}
      <section className="space-y-2.5">
        <div className="px-4 md:px-0">
          <div className="h-3.5 w-48 animate-pulse rounded bg-[#ECE9E1]" />
        </div>
        <div className="flex items-stretch gap-2 px-4 md:px-0 overflow-hidden">
          <div className="w-[98px] sm:w-[112px] shrink-0 rounded-xl border border-dashed border-[#C9C5BD] bg-[#F1EFEA] p-2 flex flex-col items-center justify-center gap-2 min-h-[118px]">
            <div className="h-7 w-7 animate-pulse rounded-full bg-[#ECE9E1]" />
            <div className="h-3 w-14 animate-pulse rounded bg-[#ECE9E1]" />
          </div>
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="w-[106px] sm:w-[132px] shrink-0 rounded-xl border border-[#E2DFD7] bg-white p-1.5 flex flex-col gap-1.5 shadow-[0_1px_4px_rgba(25,24,23,0.04)]"
            >
              <div className="h-2.5 w-8 animate-pulse rounded bg-[#ECE9E1]" />
              <div className="aspect-[16/10] w-full animate-pulse rounded-md bg-[#ECE9E1]" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-[#ECE9E1]" />
              <div className="h-2.5 w-3/5 animate-pulse rounded bg-[#ECE9E1]" />
            </div>
          ))}
        </div>
      </section>

      {/* LIVING STORYBOARD Folio + Blueprint Bar Skeleton */}
      <section className="px-4 md:px-0 space-y-2.5">
        <div className="h-3.5 w-52 animate-pulse rounded bg-[#ECE9E1]" />

        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-3 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-2.5">
          {/* 16:10 Hero Skeleton */}
          <div className="relative aspect-[16/10] w-full animate-pulse rounded-xl bg-[#ECE9E1]" />

          {/* 4 Attached 35mm Chapter Cards Skeleton */}
          <div className="flex items-stretch gap-2 overflow-hidden">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="w-[114px] sm:w-[144px] shrink-0 rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] overflow-hidden flex flex-col"
              >
                <div className="h-4 bg-[#ECE9E1] border-b border-[#E2DFD7]" />
                <div className="p-1.5 flex flex-col gap-1.5 flex-1">
                  <div className="aspect-[16/9] w-full animate-pulse rounded bg-[#ECE9E1]" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-[#ECE9E1]" />
                  <div className="h-2.5 w-3/5 animate-pulse rounded bg-[#ECE9E1]" />
                </div>
                <div className="h-4 bg-[#ECE9E1] border-t border-[#E2DFD7]" />
              </div>
            ))}
          </div>
        </div>

        {/* Behind the Shot Blueprint Bar Skeleton */}
        <div className="rounded-xl border border-[#E2DFD7] bg-white px-3 py-2.5 shadow-[0_2px_10px_rgba(25,24,23,0.04)] flex items-center gap-2.5">
          <div className="h-9 w-9 shrink-0 animate-pulse rounded-md bg-[#ECE9E1]" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3.5 w-40 animate-pulse rounded bg-[#ECE9E1]" />
            <div className="h-3 w-64 max-w-full animate-pulse rounded bg-[#ECE9E1]" />
          </div>
        </div>
      </section>

      {/* CURATED STORYBOARDS Matted Grid Skeleton */}
      <section className="px-4 md:px-0 space-y-3">
        <div className="h-3.5 w-40 animate-pulse rounded bg-[#ECE9E1]" />
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-11 w-24 shrink-0 animate-pulse rounded-full bg-[#ECE9E1]"
            />
          ))}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)]"
            >
              <div className="aspect-[16/10] w-full animate-pulse rounded-lg bg-[#ECE9E1]" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
