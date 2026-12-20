import { siteMaterials } from "@/lib/custom-material";
import type { DefaultMetricId } from "@/lib/default-tracking";
import { number } from "@/lib/format";
import { siteMaterialInventory } from "@/lib/versioned-tracking";
import { useStore } from "./store";
import { SummaryFigures, SummaryMeasure } from "./summary-register-link";

export function MaterialStockSummary({ projectId, metricId }: {
  projectId: string; metricId: DefaultMetricId | `custom:${string}`;
}) {
  const { db, trackingViewMetricIds, trackingMetricIds } = useStore();
  // Inactive registers still have readable history. Only the list uses the date and search filters.
  const materials = siteMaterials(db, projectId, trackingViewMetricIds ?? trackingMetricIds, { includeInactive: true })
    .filter(material => material.item.id === metricId);
  const rows = siteMaterialInventory(db, projectId, materials);
  if (!rows.length) return null;
  return <section className="register-stock-summary" aria-label="Available stock">
    <span className="register-stock-period">All recorded dates</span>
    {rows.map(row => {
      const measure = (value: number) => <SummaryMeasure value={number(value, 6)} unit={row.unit || "(no unit)"} />;
      return <SummaryFigures key={row.unit} figures={[
        { label: "Available stock", value: measure(row.available) },
        { label: "Received", value: measure(row.received) },
        { label: "Consumed", value: measure(row.consumed) },
      ]} />;
    })}
  </section>;
}
