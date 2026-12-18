export default function ForgeLoading() {
  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Compact Forge Header Skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-full skeleton-warm shrink-0" />
          <div className="space-y-2">
            <div className="h-9 w-36 rounded-lg skeleton-warm" />
            <div className="flex items-center gap-2">
              <div className="h-4 w-24 rounded skeleton-warm" />
              <div className="h-5 w-28 rounded-full skeleton-warm" />
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="h-11 w-28 rounded-full skeleton-warm" />
          <div className="h-11 w-28 rounded-full skeleton-warm" />
        </div>
      </div>

      {/* Series Switcher Skeleton */}
      <div className="flex items-center gap-2.5 overflow-hidden">
        <div className="h-12 w-44 rounded-2xl skeleton-warm shrink-0" />
        <div className="h-12 w-40 rounded-2xl skeleton-warm shrink-0" />
      </div>

      {/* Smart Intake Dropzone Skeleton */}
      <div className="rounded-2xl border-2 border-dashed border-[#DCD9D0] bg-[#ECE9E1]/50 p-6 flex flex-col items-center gap-3">
        <div className="h-10 w-10 rounded-full skeleton-warm" />
        <div className="h-4 w-72 max-w-full rounded skeleton-warm" />
        <div className="h-11 w-48 rounded-full skeleton-warm" />
      </div>

      {/* Series Title & Episode Filmstrip Skeleton */}
      <div className="space-y-4">
        <div className="border-b border-[#E2DFD7] pb-3 space-y-1.5">
          <div className="h-3 w-20 rounded skeleton-warm" />
          <div className="h-7 w-64 rounded skeleton-warm" />
        </div>

        <div className="flex items-center justify-between">
          <div className="h-6 w-40 rounded skeleton-warm" />
          <div className="h-4 w-16 rounded skeleton-warm" />
        </div>

        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#E2DFD7] bg-white p-3 flex items-center gap-3"
            >
              <div className="h-5 w-6 rounded skeleton-warm shrink-0" />
              <div className="h-12 w-20 rounded-md skeleton-warm shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-40 rounded skeleton-warm" />
                <div className="h-5 w-24 rounded-full skeleton-warm" />
              </div>
              <div className="h-11 w-11 rounded-full skeleton-warm shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
