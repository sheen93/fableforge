export default function AdminLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading Founder Control Room"
      className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6"
    >
      {/* Editorial Header Skeleton */}
      <div className="flex flex-col gap-4 border-b border-[#E2DFD7] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2.5">
          <div className="h-3.5 w-40 rounded skeleton-warm" />
          <div className="h-10 w-72 max-w-full rounded-lg skeleton-warm" />
          <div className="h-4 w-80 max-w-full rounded skeleton-warm" />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="h-11 w-44 rounded-full skeleton-warm" />
          <div className="h-11 w-48 rounded-full skeleton-warm" />
          <div className="h-11 w-28 rounded-full skeleton-warm" />
        </div>
      </div>

      {/* 4-Card KPI Strip Skeleton */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 rounded skeleton-warm" />
              <div className="h-4 w-4 rounded-full skeleton-warm" />
            </div>
            <div className="h-8 w-16 rounded-md skeleton-warm" />
            <div className="h-3 w-32 rounded skeleton-warm" />
          </div>
        ))}
      </div>

      {/* Tabs + Search + Filter Chips Skeleton */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <div className="h-11 w-40 rounded-full skeleton-warm" />
            <div className="h-11 w-44 rounded-full skeleton-warm" />
          </div>
          <div className="h-11 w-full md:w-72 rounded-full skeleton-warm" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-11 w-24 rounded-full skeleton-warm" />
          ))}
        </div>
      </div>

      {/* Moderation Rows Skeleton */}
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-[#E2DFD7] bg-white p-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="aspect-video w-24 rounded-lg skeleton-warm shrink-0" />
              <div className="space-y-2 flex-1 min-w-0">
                <div className="h-5 w-48 max-w-full rounded skeleton-warm" />
                <div className="h-3.5 w-36 rounded skeleton-warm" />
                <div className="flex items-center gap-2">
                  <div className="h-5 w-20 rounded-full skeleton-warm" />
                  <div className="h-5 w-24 rounded-full skeleton-warm" />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="h-11 w-28 rounded-full skeleton-warm" />
              <div className="h-11 w-28 rounded-full skeleton-warm" />
              <div className="h-11 w-32 rounded-full skeleton-warm" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
