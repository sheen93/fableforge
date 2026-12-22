export default function SystemFinOpsDeskLoading() {
  return (
    <div aria-busy="true" className="space-y-5 animate-pulse">
      <div className="h-28 rounded-2xl border border-[#E2DFD7] bg-white" />
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="h-56 rounded-2xl border border-[#E2DFD7] bg-white" />
        <div className="h-56 rounded-2xl border border-[#E2DFD7] bg-white" />
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-24 rounded-2xl border border-[#E2DFD7] bg-white" />
        ))}
      </div>
    </div>
  );
}
