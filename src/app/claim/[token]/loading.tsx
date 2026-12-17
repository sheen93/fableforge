export default function ClaimTokenLoading() {
  return (
    <div className="space-y-8 bg-[#F6F4EF]">
      {/* Invitation Banner Skeleton */}
      <div className="px-4 pt-4 md:px-0 md:pt-0">
        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-8 shadow-[0_8px_30px_rgba(25,24,23,0.06)] space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
            <div className="flex items-center gap-2">
              <div className="h-6 w-48 rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-6 w-24 rounded-full bg-[#ECE9E1] animate-pulse" />
            </div>
            <div className="h-4 w-32 rounded bg-[#ECE9E1] animate-pulse" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-6 space-y-5">
              <div className="flex items-start gap-4">
                <div className="h-16 w-16 shrink-0 rounded-full bg-[#ECE9E1] animate-pulse" />
                <div className="flex-1 space-y-2">
                  <div className="h-8 w-56 max-w-full rounded-lg bg-[#ECE9E1] animate-pulse" />
                  <div className="h-4 w-28 rounded bg-[#ECE9E1] animate-pulse" />
                  <div className="h-4 w-full max-w-md rounded bg-[#ECE9E1] animate-pulse" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {[0, 1, 2].map((cell) => (
                  <div
                    key={cell}
                    className="h-16 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2"
                  >
                    <div className="h-3 w-14 rounded bg-[#ECE9E1] animate-pulse" />
                    <div className="h-5 w-10 rounded bg-[#ECE9E1] animate-pulse" />
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-6 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-5 sm:p-6 space-y-4">
              <div className="h-6 w-56 rounded-lg bg-[#ECE9E1] animate-pulse" />
              <div className="h-4 w-full rounded bg-[#ECE9E1] animate-pulse" />
              <div className="h-12 w-full rounded-full bg-[#ECE9E1] animate-pulse" />
              <div className="h-5 w-44 mx-auto rounded bg-[#ECE9E1] animate-pulse" />
            </div>
          </div>
        </div>
      </div>

      {/* 16:9 Theater Preview Skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <div className="w-full bg-[#ECE9E1] animate-pulse aspect-video md:rounded-2xl" />
          <div className="px-4 md:px-0 space-y-4">
            <div className="h-20 w-full rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-2">
              <div className="h-3.5 w-40 rounded bg-[#ECE9E1] animate-pulse" />
              <div className="h-5 w-60 rounded bg-[#ECE9E1] animate-pulse" />
            </div>
            <div className="h-8 w-64 rounded-lg bg-[#ECE9E1] animate-pulse" />
            <div className="h-4 w-full max-w-2xl rounded bg-[#ECE9E1] animate-pulse" />
          </div>
        </div>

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
    </div>
  );
}
