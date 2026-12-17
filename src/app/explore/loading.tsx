export default function ExploreLoading() {
  return (
    <div className="px-4 pt-4 md:px-0 md:pt-0 space-y-8 pb-8">
      {/* Search Header Skeleton */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 space-y-5 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="h-3.5 w-36 rounded bg-[#ECE9E1] animate-pulse" />
            <div className="h-8 w-72 max-w-full rounded-lg bg-[#ECE9E1] animate-pulse" />
          </div>
          <div className="h-11 w-36 rounded-full bg-[#ECE9E1] animate-pulse" />
        </div>
        <div className="h-12 w-full rounded-full bg-[#ECE9E1] animate-pulse" />
      </div>

      {/* Genre Worlds Matted Double-Bezel Skeleton */}
      <div className="space-y-3">
        <div className="h-6 w-52 rounded bg-[#ECE9E1] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1"
            >
              <div className="rounded-lg bg-white p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="h-5 w-28 rounded bg-[#ECE9E1] animate-pulse" />
                  <div className="h-5 w-16 rounded-full bg-[#ECE9E1] animate-pulse" />
                </div>
                <div className="h-4 w-full rounded bg-[#ECE9E1] animate-pulse" />
                <div className="h-4 w-24 rounded bg-[#ECE9E1] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Matted Series Cards Skeleton */}
      <div className="space-y-3">
        <div className="h-6 w-44 rounded bg-[#ECE9E1] animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1"
            >
              <div className="aspect-[16/10] w-full rounded-lg bg-[#ECE9E1] animate-pulse" />
              <div className="mt-1 rounded-lg bg-white p-4 space-y-2.5">
                <div className="h-3.5 w-24 rounded bg-[#ECE9E1] animate-pulse" />
                <div className="h-5 w-48 rounded bg-[#ECE9E1] animate-pulse" />
                <div className="h-4 w-full rounded bg-[#ECE9E1] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
