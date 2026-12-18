export default function BountyDetailLoading() {
  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6 pb-8">
      {/* Top Bar + Header Card */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="h-11 w-48 rounded-full bg-[#ECE9E1] animate-pulse" />
          <div className="h-7 w-28 rounded-full bg-[#ECE9E1] animate-pulse" />
        </div>

        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] flex flex-col lg:flex-row justify-between gap-6">
          <div className="space-y-3 flex-1">
            <div className="h-6 w-64 rounded-full bg-[#ECE9E1] animate-pulse" />
            <div className="h-10 w-3/4 rounded-lg bg-[#ECE9E1] animate-pulse" />
            <div className="h-11 w-72 rounded-full bg-[#ECE9E1] animate-pulse" />
          </div>
          <div className="w-full lg:w-80 space-y-3">
            <div className="h-24 rounded-xl bg-[#ECE9E1] animate-pulse" />
            <div className="h-16 rounded-xl bg-[#ECE9E1] animate-pulse" />
          </div>
        </div>
      </div>

      {/* 2-Column Kit & Submission Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-4">
          <div className="h-6 w-52 rounded bg-[#ECE9E1] animate-pulse" />
          <div className="h-28 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
          <div className="h-24 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-40 rounded-xl bg-[#ECE9E1] animate-pulse" />
            <div className="h-40 rounded-xl bg-[#ECE9E1] animate-pulse" />
          </div>
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-4">
          <div className="h-6 w-48 rounded bg-[#ECE9E1] animate-pulse" />
          <div className="h-11 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
          <div className="h-11 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
          <div className="grid grid-cols-2 gap-3">
            <div className="h-11 rounded-xl bg-[#ECE9E1] animate-pulse" />
            <div className="h-11 rounded-xl bg-[#ECE9E1] animate-pulse" />
          </div>
          <div className="h-24 w-full rounded-xl bg-[#ECE9E1] animate-pulse" />
          <div className="h-11 w-full rounded-full bg-[#ECE9E1] animate-pulse" />
        </div>
      </div>

      {/* Screening Room Skeleton */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-5">
        <div className="h-7 w-64 rounded bg-[#ECE9E1] animate-pulse" />
        <div className="aspect-video w-full rounded-2xl bg-[#ECE9E1] animate-pulse" />
      </div>
    </div>
  );
}
