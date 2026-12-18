export default function MakerHubLoading() {
  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Compact Studio Header Skeleton */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4 flex-1">
            <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-full skeleton-warm shrink-0" />
            <div className="space-y-2 flex-1 max-w-md">
              <div className="h-6 w-48 rounded-lg skeleton-warm" />
              <div className="flex flex-wrap items-center gap-2">
                <div className="h-6 w-28 rounded-full skeleton-warm" />
                <div className="h-6 w-44 rounded-full skeleton-warm" />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="h-11 w-36 rounded-full skeleton-warm" />
            <div className="h-11 w-28 rounded-full skeleton-warm" />
          </div>
        </div>
      </div>

      {/* Segmented Tab Switcher Skeleton */}
      <div className="grid grid-cols-3 sm:inline-grid gap-1.5 rounded-2xl border border-[#E2DFD7] bg-[#ECE9E1]/60 p-1.5">
        <div className="h-11 w-full sm:w-44 rounded-xl skeleton-warm" />
        <div className="h-11 w-full sm:w-36 rounded-xl skeleton-warm" />
        <div className="h-11 w-full sm:w-40 rounded-xl skeleton-warm" />
      </div>

      {/* Videos & Series Grid Skeleton */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="space-y-1.5">
            <div className="h-7 w-56 rounded-lg skeleton-warm" />
            <div className="h-3.5 w-72 max-w-full rounded skeleton-warm" />
          </div>
          <div className="h-7 w-20 rounded-full skeleton-warm" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_6px_24px_rgba(25,24,23,0.05)]"
            >
              <div className="aspect-video w-full skeleton-warm" />
              <div className="p-4 space-y-2.5">
                <div className="h-5 w-28 rounded-full skeleton-warm" />
                <div className="h-6 w-48 max-w-full rounded skeleton-warm" />
              </div>
              <div className="flex items-center gap-2 border-t border-[#E2DFD7] px-4 py-3">
                <div className="h-11 flex-1 rounded-full skeleton-warm" />
                <div className="h-11 w-28 rounded-full skeleton-warm" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
