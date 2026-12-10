"use client";

import type { siteMaterialInventory } from "@/lib/versioned-tracking";
import { number } from "@/lib/format";
import { SummaryRecordLink } from "./summary-register-link";

export function MaterialInventoryTable({
  rows,
  summary = false,
  recordHref,
}: {
  rows: ReturnType<typeof siteMaterialInventory>;
  summary?: boolean;
  recordHref?: (href: string) => string;
}) {
  return <div className={summary ? "table-scroll" : "panel table-scroll"}
    role={summary ? "region" : undefined} aria-label={summary ? "Inventory table" : undefined} tabIndex={summary ? 0 : undefined}>
    <table className="workspace-table">
      <thead><tr>
        <th scope="col">Material</th><th scope="col" className="numeric-column">Received</th><th scope="col" className="numeric-column">Consumed</th>
        <th scope="col" className="numeric-column">Available</th><th scope="col">Unit</th>
      </tr></thead>
      <tbody>{rows.map(row => {
        const href = recordHref?.(row.href);
        return <tr key={`${row.metricId}:${row.unit}`}>
        <td>{href ? <SummaryRecordLink href={href}>{row.label}</SummaryRecordLink> : row.label}</td>
        <td className="numeric-column">{!summary || row.received > 0 ? number(row.received) : <span aria-label="No receipt entries">—</span>}</td>
        <td className="numeric-column">{!summary || row.consumed > 0 ? number(row.consumed) : <span aria-label="No consumption entries">—</span>}</td>
        <td className="numeric-column"><strong>{number(row.available)}</strong></td>
        <td className="work-unit">{row.unit || "—"}</td>
      </tr>;
      })}</tbody>
    </table>
  </div>;
}
