export default function CreatorChannelLoading() {
  return (
    <div className="space-y-6 pb-8">
      {/* A24 Director Header Skeleton */}
      <div className="relative">
        <div className="relative h-44 sm:h-60 w-full overflow-hidden bg-[#ECE9E1] animate-pulse md:rounded-2xl">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-[#F6F4EF]/35 to-[#F6F4EF]" />
        </div>

        <div className="relative z-10 -mt-12 sm:-mt-14 px-4 sm:px-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
            <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-full border-4 border-[#F6F4EF] bg-[#ECE9E1] animate-pulse shadow-sm" />
            <div className="flex items-center gap-2.5">
              <div className="h-11 w-28 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-11 w-24 rounded-full bg-[#ECE9E1] animate-pulse" />
            </div>
          </div>

          <div className="space-y-2">
            <div className="h-8 w-56 rounded-lg bg-[#ECE9E1] animate-pulse" />
            <div className="h-4 w-44 rounded bg-[#ECE9E1] animate-pulse" />
            <div className="h-4 w-full max-w-xl rounded bg-[#ECE9E1] animate-pulse" />
          </div>

          {/* Signature Toolkit Skeleton */}
          <div className="space-y-2 pt-1">
            <div className="h-3.5 w-28 rounded bg-[#ECE9E1] animate-pulse" />
            <div className="flex items-center gap-2 overflow-hidden">
              <div className="h-9 w-24 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-9 w-28 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-9 w-32 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-9 w-24 shrink-0 rounded-full bg-[#E6EFEA] animate-pulse" />
            </div>
          </div>
        </div>
      </div>

      {/* Catalog Tabs & Filter Strip Skeleton */}
      <div className="px-4 sm:px-6 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-[#E2DFD7] pb-3">
          <div className="flex items-center gap-4">
            <div className="h-6 w-24 rounded bg-[#ECE9E1] animate-pulse" />
            <div className="h-6 w-28 rounded bg-[#ECE9E1] animate-pulse" />
            <div className="h-6 w-24 rounded bg-[#ECE9E1] animate-pulse" />
            <div className="h-6 w-14 rounded bg-[#ECE9E1] animate-pulse" />
          </div>
          <div className="h-11 w-11 rounded-full bg-[#ECE9E1] animate-pulse" />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="h-11 w-16 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse" />
            <div className="h-11 w-24 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse" />
            <div className="h-11 w-24 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse" />
          </div>
          <div className="h-11 w-28 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse" />
        </div>

        {/* 3-Image Collage Cards Skeleton */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-[#E2DFD7] bg-white p-3 shadow-[0_4px_16px_rgba(25,24,23,0.06)] space-y-3"
            >
              <div className="grid grid-cols-3 gap-1.5 h-44 sm:h-48 rounded-xl overflow-hidden">
                <div className="col-span-2 h-full bg-[#ECE9E1] animate-pulse" />
                <div className="grid grid-rows-2 gap-1.5 h-full">
                  <div className="h-full bg-[#ECE9E1] animate-pulse" />
                  <div className="h-full bg-[#F1EFEA] animate-pulse" />
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-3 px-0.5">
                <div className="space-y-2 flex-1">
                  <div className="h-5 w-48 rounded bg-[#ECE9E1] animate-pulse" />
                  <div className="h-3.5 w-60 rounded bg-[#ECE9E1] animate-pulse" />
                </div>
                <div className="h-4 w-10 rounded bg-[#ECE9E1] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
