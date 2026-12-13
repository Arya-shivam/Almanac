import { AlmanacHeatmapCanvas } from "@/components/almanac-boot-splash";

export default function DashboardLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Almanac"
      className="fixed inset-0 z-[90] bg-black"
    >
      <AlmanacHeatmapCanvas sublabel="Loading your workspace…" />
    </div>
  );
}
