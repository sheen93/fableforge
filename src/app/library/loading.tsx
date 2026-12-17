export default function LibraryLoading() {
  return (
    <div className="space-y-8">
      <div className="border-b border-[#1E2433] pb-5 space-y-2">
        <div className="h-4 w-28 animate-pulse rounded bg-[#161B26]" />
        <div className="h-8 w-56 animate-pulse rounded bg-[#161B26]" />
      </div>

      {Array.from({ length: 3 }).map((_, rowIdx) => (
        <div key={rowIdx} className="space-y-3">
          <div className="h-5 w-44 animate-pulse rounded bg-[#161B26]" />
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 3 }).map((_, cardIdx) => (
              <div
                key={cardIdx}
                className="w-[260px] shrink-0 rounded-2xl border border-[#1E2433] bg-[#12151E] overflow-hidden"
              >
                <div className="aspect-video w-full animate-pulse bg-[#161B26]" />
                <div className="p-3.5 space-y-2">
                  <div className="h-4 w-36 animate-pulse rounded bg-[#161B26]" />
                  <div className="h-3 w-24 animate-pulse rounded bg-[#161B26]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
