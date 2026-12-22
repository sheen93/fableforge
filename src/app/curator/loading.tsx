export default function CuratorOverviewLoading() {
  return (
    <div aria-busy="true" className="space-y-6 animate-pulse">
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-3">
        <div className="h-3.5 w-32 rounded-full bg-[#ECE9E1]" />
        <div className="h-8 w-64 rounded-xl bg-[#ECE9E1]" />
        <div className="h-4 w-96 max-w-full rounded-lg bg-[#F1EFEA]" />
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-40 rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-3"
          >
            <div className="h-4 w-28 rounded-full bg-[#ECE9E1]" />
            <div className="h-7 w-20 rounded-lg bg-[#F1EFEA]" />
            <div className="h-10 w-32 rounded-full bg-[#ECE9E1]" />
          </div>
        ))}
      </div>
    </div>
  );
}
