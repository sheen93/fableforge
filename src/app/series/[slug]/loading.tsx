export default function SeriesTheaterLoading() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column Skeleton */}
      <div className="lg:col-span-8 space-y-6">
        <div className="w-full bg-[#ECE9E1] animate-pulse aspect-video md:rounded-2xl" />

        <div className="px-4 md:px-0 space-y-4">
          {/* Now Playing Strip */}
          <div className="h-20 w-full rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-2">
            <div className="h-3.5 w-44 rounded bg-[#ECE9E1] animate-pulse" />
            <div className="h-5 w-64 rounded bg-[#ECE9E1] animate-pulse" />
          </div>

          {/* 35mm Reel Cards */}
          <div className="flex gap-3 overflow-hidden">
            {[0, 1, 2].map((card) => (
              <div
                key={card}
                className="w-44 sm:w-48 shrink-0 rounded-xl border border-[#E2DFD7] bg-white overflow-hidden"
              >
                <div className="h-3.5 w-full bg-[#ECE9E1]" />
                <div className="aspect-video w-full bg-[#ECE9E1] animate-pulse" />
                <div className="p-2.5 space-y-1.5">
                  <div className="h-3 w-24 rounded bg-[#ECE9E1] animate-pulse" />
                  <div className="h-3.5 w-32 rounded bg-[#ECE9E1] animate-pulse" />
                </div>
              </div>
            ))}
          </div>

          {/* Editorial Title, Director's Note & Pills */}
          <div className="space-y-3 pt-2">
            <div className="h-8 w-72 max-w-full rounded-lg bg-[#ECE9E1] animate-pulse" />
            <div className="h-5 w-48 rounded-full bg-[#ECE9E1] animate-pulse" />
            <div className="h-4 w-full max-w-2xl rounded bg-[#ECE9E1] animate-pulse" />
            <div className="flex flex-wrap gap-2 pt-1">
              <div className="h-11 w-28 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-11 w-48 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-11 w-32 rounded-full bg-[#ECE9E1] animate-pulse" />
            </div>
            <div className="h-20 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
            <div className="flex gap-2">
              <div className="h-11 w-36 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-11 w-32 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-11 w-36 rounded-full bg-[#ECE9E1] animate-pulse" />
            </div>
          </div>
        </div>
      </div>

      {/* Right Column Behind the Shot Skeleton */}
      <div className="hidden lg:block lg:col-span-4">
        <div className="rounded-2xl border border-[#E2DFD7] bg-white overflow-hidden">
          <div className="border-b border-[#E2DFD7] p-4 space-y-2">
            <div className="h-5 w-40 rounded bg-[#ECE9E1] animate-pulse" />
            <div className="h-3 w-32 rounded bg-[#ECE9E1] animate-pulse" />
          </div>
          <div className="p-4 space-y-3">
            <div className="h-36 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
            <div className="h-28 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
          </div>
        </div>
      </div>
    </div>
  );
}
