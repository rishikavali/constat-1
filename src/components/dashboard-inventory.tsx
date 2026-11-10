"use client";

import { useStore } from "./store";
import { configuredMaterialInventory } from "@/lib/versioned-tracking";
import { defaultMetricLabel, materialMetricIds } from "@/lib/default-tracking";
import { number } from "@/lib/format";

export function MaterialInventoryTable({
  projectId,
  recordedOnly = false,
  selectedIds,
  rows: suppliedRows,
}: {
  projectId: string;
  recordedOnly?: boolean;
  selectedIds?: ReadonlySet<string>;
  rows?: ReturnType<typeof configuredMaterialInventory>;
}) {
  const { db } = useStore();
  const rows = (suppliedRows ?? configuredMaterialInventory(db, projectId)).filter(row =>
    (!recordedOnly || row.count > 0) &&
    (!selectedIds || selectedIds.has(`stock:${materialMetricIds[row.material]}:${row.unit}`)),
  );
  return <div className="panel table-scroll">
    <table>
      <thead><tr>
        <th>Material</th><th>Received</th><th>Consumed</th><th>Available</th><th>Unit</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={`${row.material}:${row.unit}`}>
        <td><strong>{defaultMetricLabel(db, projectId, materialMetricIds[row.material], row.material)}</strong></td>
        <td>{!recordedOnly || row.received > 0 ? number(row.received) : <span aria-label="No receipt entries">—</span>}</td>
        <td>{!recordedOnly || row.consumed > 0 ? number(row.consumed) : <span aria-label="No consumption entries">—</span>}</td>
        <td><strong>{number(row.available)}</strong></td>
        <td className="muted">{row.unit || "—"}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
