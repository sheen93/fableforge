export default function LibraryLoading() {
  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-7">
      {/* Header Skeleton */}
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-9 w-28 rounded-lg skeleton-warm" />
          <div className="h-3.5 w-44 rounded skeleton-warm" />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-11 w-36 sm:w-44 rounded-full skeleton-warm" />
          <div className="h-11 w-20 rounded-full skeleton-warm" />
        </div>
      </div>

      {/* Continue Watching Shelf Skeleton */}
      <div className="space-y-3">
        <div className="h-6 w-40 rounded skeleton-warm" />
        <div className="flex gap-3.5 overflow-hidden">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="w-60 sm:w-64 shrink-0 space-y-2">
              <div className="aspect-[16/9] w-full rounded-lg skeleton-warm" />
              <div className="h-4 w-36 rounded skeleton-warm" />
              <div className="h-3 w-24 rounded skeleton-warm" />
            </div>
          ))}
        </div>
      </div>

      {/* My Saved Worlds & Stacks Skeleton */}
      <div className="space-y-4">
        <div className="h-6 w-52 rounded skeleton-warm" />
        <div className="flex gap-4 border-b border-[#E2DFD7] pb-2.5">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="h-5 w-20 rounded skeleton-warm" />
          ))}
        </div>
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="h-10 w-28 shrink-0 rounded-full skeleton-warm" />
          ))}
        </div>
        <div className="columns-2 md:columns-3 gap-3.5 space-y-3.5">
          <div className="break-inside-avoid rounded-xl border border-[#E2DFD7] bg-white overflow-hidden">
            <div className="aspect-[9/16] w-full skeleton-warm" />
            <div className="p-3 space-y-2">
              <div className="h-4 w-28 rounded skeleton-warm" />
              <div className="h-3 w-20 rounded skeleton-warm" />
            </div>
          </div>
          <div className="break-inside-avoid rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/50 p-3 space-y-2.5">
            <div className="aspect-[16/9] w-full rounded-md skeleton-warm" />
            <div className="h-4 w-32 rounded skeleton-warm" />
            <div className="h-3 w-24 rounded skeleton-warm" />
          </div>
          <div className="break-inside-avoid rounded-xl border border-[#E2DFD7] bg-white overflow-hidden">
            <div className="aspect-[4/3] w-full skeleton-warm" />
            <div className="p-3 space-y-2">
              <div className="h-4 w-32 rounded skeleton-warm" />
              <div className="h-3 w-20 rounded skeleton-warm" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
