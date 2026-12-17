export default function HomeLoading() {
  return (
    <div className="space-y-5">
      <div className="flex gap-2 overflow-hidden pb-2 border-b border-[#1E2433]">
        {Array.from({ length: 7 }).map((_, idx) => (
          <div
            key={idx}
            className="h-11 w-24 shrink-0 animate-pulse rounded-full bg-[#12151E] border border-[#1E2433]"
          />
        ))}
      </div>

      <div className="mx-auto max-w-xl space-y-6">
        {Array.from({ length: 2 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-[#1E2433] bg-[#12151E] overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#1E2433]">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 animate-pulse rounded-full bg-[#161B26]" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-28 animate-pulse rounded bg-[#161B26]" />
                  <div className="h-3 w-20 animate-pulse rounded bg-[#161B26]" />
                </div>
              </div>
              <div className="h-6 w-20 animate-pulse rounded-full bg-[#161B26]" />
            </div>

            <div className="p-3 bg-[#090A0F]">
              <div className="aspect-video w-full animate-pulse rounded-xl bg-[#161B26]" />
            </div>

            <div className="p-4 space-y-2.5">
              <div className="h-5 w-48 animate-pulse rounded bg-[#161B26]" />
              <div className="h-3.5 w-full animate-pulse rounded bg-[#161B26]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
