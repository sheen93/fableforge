export default function TeamRbacDeskLoading() {
  return (
    <div aria-busy="true" className="space-y-5 animate-pulse">
      <div className="h-28 rounded-2xl border border-[#E2DFD7] bg-white" />
      <div className="h-64 rounded-2xl border border-[#E2DFD7] bg-white" />
      <div className="h-80 rounded-2xl border border-[#E2DFD7] bg-white" />
    </div>
  );
}
