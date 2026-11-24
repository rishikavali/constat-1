"use client";

import { useStore } from "./store";
import { configuredMaterialInventory } from "@/lib/versioned-tracking";
import { defaultMetricLabel, materialMetricIds } from "@/lib/default-tracking";
import { number } from "@/lib/format";
import { SummaryRecordLink } from "./summary-register-link";

export function MaterialInventoryTable({
  projectId,
  recordedOnly = false,
  selectedIds,
  rows: suppliedRows,
  summary = false,
  recordHref,
}: {
  projectId: string;
  recordedOnly?: boolean;
  selectedIds?: ReadonlySet<string>;
  rows?: ReturnType<typeof configuredMaterialInventory>;
  summary?: boolean;
  recordHref?: (material: string) => string | undefined;
}) {
  const { db } = useStore();
  const rows = (suppliedRows ?? configuredMaterialInventory(db, projectId)).filter(row =>
    (!recordedOnly || row.count > 0) &&
    (!selectedIds || selectedIds.has(`stock:${materialMetricIds[row.material]}:${row.unit}`)),
  );
  return <div className={summary ? "table-scroll" : "panel table-scroll"}
    role={summary ? "region" : undefined} aria-label={summary ? "Inventory table" : undefined} tabIndex={summary ? 0 : undefined}>
    <table className="workspace-table">
      <thead><tr>
        <th scope="col">Material</th><th scope="col" className="numeric-column">Received</th><th scope="col" className="numeric-column">Consumed</th>
        <th scope="col" className="numeric-column">Available</th><th scope="col">Unit</th>
      </tr></thead>
      <tbody>{rows.map(row => {
        const material = defaultMetricLabel(db, projectId, materialMetricIds[row.material], row.material);
        const href = recordHref?.(row.material);
        return <tr key={`${row.material}:${row.unit}`}>
        <td>{href ? <SummaryRecordLink href={href}>{material}</SummaryRecordLink> : material}</td>
        <td className="numeric-column">{!recordedOnly || row.received > 0 ? number(row.received) : <span aria-label="No receipt entries">—</span>}</td>
        <td className="numeric-column">{!recordedOnly || row.consumed > 0 ? number(row.consumed) : <span aria-label="No consumption entries">—</span>}</td>
        <td className="numeric-column"><strong>{number(row.available)}</strong></td>
        <td className="work-unit">{row.unit || "—"}</td>
      </tr>;
      })}</tbody>
    </table>
  </div>;
}
