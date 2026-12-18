export default function MakerPassportLoading() {
  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Page Header Skeleton */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-2">
          <div className="h-3.5 w-44 rounded skeleton-warm" />
          <div className="h-10 w-60 rounded-lg skeleton-warm" />
        </div>
        <div className="h-4 w-72 max-w-full rounded skeleton-warm" />
      </div>

      {/* Passport Card Skeleton */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 rounded-full skeleton-warm shrink-0" />
            <div className="space-y-2">
              <div className="h-7 w-48 rounded-lg skeleton-warm" />
              <div className="h-4 w-40 rounded skeleton-warm" />
              <div className="h-6 w-32 rounded-full skeleton-warm" />
            </div>
          </div>
          <div className="h-7 w-44 rounded-full skeleton-warm" />
        </div>

        <div className="h-12 w-full rounded-xl skeleton-warm" />

        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/70 p-4 space-y-2"
            >
              <div className="h-3 w-24 rounded skeleton-warm" />
              <div className="h-6 w-32 rounded skeleton-warm" />
              <div className="h-3.5 w-40 max-w-full rounded skeleton-warm" />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <div className="h-11 w-32 rounded-full skeleton-warm" />
          <div className="h-11 w-40 rounded-full skeleton-warm" />
          <div className="h-11 w-32 rounded-full skeleton-warm" />
          <div className="h-11 w-28 rounded-full skeleton-warm" />
        </div>
      </div>

      {/* Progression Ladder Skeleton */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-2">
            <div className="h-3.5 w-32 rounded skeleton-warm" />
            <div className="h-7 w-64 max-w-full rounded-lg skeleton-warm" />
          </div>
          <div className="h-7 w-40 rounded-full skeleton-warm" />
        </div>

        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 sm:p-5 space-y-2.5"
            >
              <div className="flex items-start gap-3.5">
                <div className="h-8 w-8 rounded-full skeleton-warm shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-5 w-48 rounded skeleton-warm" />
                  <div className="h-4 w-full max-w-xl rounded skeleton-warm" />
                  <div className="flex gap-1.5">
                    <div className="h-5 w-24 rounded-full skeleton-warm" />
                    <div className="h-5 w-28 rounded-full skeleton-warm" />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
