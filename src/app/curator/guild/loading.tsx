export default function GuildDeskLoading() {
  return (
    <div aria-busy="true" className="space-y-5 animate-pulse">
      <div className="h-28 rounded-2xl border border-[#E2DFD7] bg-white p-5" />
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-2xl border border-[#E2DFD7] bg-white" />
        ))}
      </div>
      <div className="h-80 rounded-2xl border border-[#E2DFD7] bg-white" />
    </div>
  );
}
