export default function BountiesLoading() {
  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6 pb-8">
      {/* Hero Banner Skeleton */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-3 flex-1">
            <div className="h-6 w-52 rounded-full bg-[#ECE9E1] animate-pulse" />
            <div className="h-9 w-96 max-w-full rounded-lg bg-[#ECE9E1] animate-pulse" />
            <div className="h-4 w-full max-w-2xl rounded bg-[#ECE9E1] animate-pulse" />
            <div className="h-4 w-5/6 max-w-xl rounded bg-[#ECE9E1] animate-pulse" />
          </div>
          <div className="flex gap-2">
            <div className="h-11 w-48 rounded-full bg-[#ECE9E1] animate-pulse" />
            <div className="h-11 w-28 rounded-full bg-[#ECE9E1] animate-pulse" />
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          {[0, 1, 2].map((step) => (
            <div
              key={step}
              className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 p-4 space-y-2"
            >
              <div className="h-4 w-40 rounded bg-[#ECE9E1] animate-pulse" />
              <div className="h-3 w-full rounded bg-[#ECE9E1] animate-pulse" />
            </div>
          ))}
        </div>
      </div>

      {/* Filter Bar Skeleton */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((pill) => (
              <div
                key={pill}
                className="h-11 w-24 rounded-full bg-[#ECE9E1] animate-pulse"
              />
            ))}
          </div>
          <div className="h-11 w-64 max-w-full rounded-full bg-[#ECE9E1] animate-pulse" />
        </div>
        <div className="flex gap-2 overflow-hidden pt-2 border-t border-[#E2DFD7]">
          {[0, 1, 2, 3, 4].map((chip) => (
            <div
              key={chip}
              className="h-11 w-24 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse"
            />
          ))}
        </div>
      </div>

      {/* Bounty Cards Grid Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {[0, 1, 2].map((card) => (
          <div
            key={card}
            className="rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1"
          >
            <div className="rounded-lg bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="h-6 w-28 rounded-full bg-[#ECE9E1] animate-pulse" />
                <div className="h-5 w-20 rounded-full bg-[#ECE9E1] animate-pulse" />
              </div>
              <div className="space-y-2">
                <div className="h-6 w-3/4 rounded bg-[#ECE9E1] animate-pulse" />
                <div className="h-4 w-full rounded bg-[#ECE9E1] animate-pulse" />
                <div className="h-4 w-5/6 rounded bg-[#ECE9E1] animate-pulse" />
              </div>
              <div className="h-12 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
              <div className="flex gap-2">
                <div className="h-6 w-20 rounded-full bg-[#ECE9E1] animate-pulse" />
                <div className="h-6 w-40 rounded-full bg-[#ECE9E1] animate-pulse" />
              </div>
              <div className="h-11 w-full rounded-full bg-[#ECE9E1] animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
