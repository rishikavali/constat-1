import { siteMaterials } from "@/lib/custom-material";
import type { DefaultMetricId } from "@/lib/default-tracking";
import { number } from "@/lib/format";
import { siteMaterialInventory, type recordedMaterialStock } from "@/lib/versioned-tracking";
import { useStore } from "./store";

export function BuiltInMaterialStock({ projectId, metricId }: { projectId: string; metricId: DefaultMetricId }) {
  const { db, trackingViewMetricIds, trackingMetricIds } = useStore();
  const materials = siteMaterials(db, projectId, trackingViewMetricIds ?? trackingMetricIds)
    .filter(material => material.legacyId === metricId);
  // Inventory includes every recorded date, independently of the register filters.
  const rows = siteMaterialInventory(db, projectId, materials);
  return <MaterialStockSummary rows={rows} title={rows.length === 1 ? "Available stock" : undefined} />;
}

export function MaterialStockSummary({ rows, title = "Stock by recorded unit" }: {
  rows: ReturnType<typeof recordedMaterialStock>;
  title?: string;
}) {
  if (!rows.length) return null;
  return <section className="panel compact-versioned-stock register-stock-summary" aria-label="Available stock">
    <h2>{title}</h2>
    <p className="hint">All recorded dates{rows.length > 1 && " · Units shown separately"}</p>
    {rows.map(row => <p key={row.unit}>
      <strong>{number(row.available, 6)} {row.unit || "(no unit)"}</strong> available · {number(row.received, 6)} received · {number(row.consumed, 6)} consumed
    </p>)}
  </section>;
}
