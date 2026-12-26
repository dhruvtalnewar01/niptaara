export default function AppSectionLoading() {
  return (
    <div className="v2-workspace-body" aria-busy="true" aria-label="Loading section">
      <div className="v2-main-col space-y-5">
        <div className="v2-panel p-6 space-y-3">
          <div className="h-7 w-56 rounded-[8px] bg-[#E2E8F0]/70 animate-pulse" />
          <div className="h-4 w-96 max-w-full rounded-[6px] bg-[#E2E8F0]/50 animate-pulse" />
        </div>
        <div className="v2-panel p-6 space-y-3">
          <div className="h-24 w-full rounded-[12px] bg-[#F1F5F9]/80 animate-pulse" />
        </div>
      </div>
    </div>
  );
}
