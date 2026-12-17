export default function CreatorChannelLoading() {
  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-[#1E2433] bg-[#12151E]">
        <div className="h-36 sm:h-52 w-full animate-pulse bg-[#161B26]" />
        <div className="-mt-12 px-6 pb-6 space-y-4">
          <div className="h-24 w-24 animate-pulse rounded-full border-4 border-[#12151E] bg-[#161B26]" />
          <div className="h-7 w-56 animate-pulse rounded bg-[#161B26]" />
          <div className="h-4 w-80 animate-pulse rounded bg-[#161B26]" />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-2xl border border-[#1E2433] bg-[#12151E] overflow-hidden"
          >
            <div className="aspect-video w-full animate-pulse bg-[#161B26]" />
            <div className="p-4 space-y-2">
              <div className="h-5 w-44 animate-pulse rounded bg-[#161B26]" />
              <div className="h-4 w-full animate-pulse rounded bg-[#161B26]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
