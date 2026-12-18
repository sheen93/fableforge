export default function CuratorConciergeLoading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading Concierge Ingestion Studio"
      className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6"
    >
      {/* Header Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[#E2DFD7] pb-5">
        <div className="space-y-2.5">
          <div className="h-9 w-36 rounded-full skeleton-warm" />
          <div className="h-9 w-80 max-w-full rounded-lg skeleton-warm" />
          <div className="h-4 w-96 max-w-full rounded skeleton-warm" />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="h-11 w-44 rounded-full skeleton-warm" />
          <div className="h-11 w-36 rounded-full skeleton-warm" />
        </div>
      </div>

      {/* 4-Step Studio + Sticky Summary Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {[1, 2, 3, 4].map((step) => (
            <div
              key={step}
              className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 space-y-4 shadow-[0_4px_20px_rgba(25,24,23,0.04)]"
            >
              <div className="flex items-center justify-between gap-3 border-b border-[#E2DFD7] pb-3.5">
                <div className="flex items-center gap-3">
                  <div className="h-8 w-8 rounded-full skeleton-warm shrink-0" />
                  <div className="space-y-1.5">
                    <div className="h-5 w-52 rounded skeleton-warm" />
                    <div className="h-3 w-64 max-w-full rounded skeleton-warm" />
                  </div>
                </div>
                <div className="h-6 w-20 rounded-full skeleton-warm" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="h-11 rounded-xl skeleton-warm" />
                <div className="h-11 rounded-xl skeleton-warm" />
                <div className="sm:col-span-2 h-20 rounded-xl skeleton-warm" />
              </div>
            </div>
          ))}
        </div>

        <aside className="lg:col-span-4 space-y-4">
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-4 shadow-[0_6px_24px_rgba(25,24,23,0.05)]">
            <div className="h-5 w-40 rounded skeleton-warm" />
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((row) => (
                <div key={row} className="h-10 rounded-xl skeleton-warm" />
              ))}
            </div>
            <div className="h-16 rounded-xl skeleton-warm" />
            <div className="h-12 w-full rounded-full skeleton-warm" />
          </div>
        </aside>
      </div>
    </div>
  );
}
