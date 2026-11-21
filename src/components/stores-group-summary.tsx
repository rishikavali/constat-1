"use client";

import { useMemo } from "react";
import { displayDate, inRange } from "@/lib/format";
import { withReportingPeriod } from "@/lib/reporting-period";
import { savedStoreUsage } from "@/lib/store-checklist";
import { useReportingPeriod } from "./reporting-period";
import { useStoreChecklistItems } from "./stores-checklist";
import { SummaryRecordLink, SummaryRegisterHeading } from "./summary-register-link";
import { Button } from "./ui";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";

export function StoresGroupSummary({ projectId, label }: { projectId: string; label: string }) {
  return <CloudDomainGate domains={["materials", "customTracking"]}><StoresSummaryTable projectId={projectId} label={label} /></CloudDomainGate>;
}

function StoresSummaryTable({ projectId, label }: { projectId: string; label: string }) {
  const { db } = useStore();
  const { from, to, period } = useReportingPeriod();
  const lookup = useStoreChecklistItems(projectId);
  const marks = useMemo(() => savedStoreUsage(db, projectId).filter(row => inRange(row.date, from, to)), [db, projectId, from, to]);
  const usage = new Map<string, { days: number; last: string }>();
  for (const record of marks) {
    const item = usage.get(record.storeItemId) ?? { days: 0, last: "" };
    if (record.used === "Yes") { item.days++; if (!item.last) item.last = record.date; }
    usage.set(record.storeItemId, item);
  }
  const items = lookup.items.toSorted((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return <section className="work-log-summary-card site-operations-summary-card" aria-labelledby="stores-summary-heading">
    <SummaryRegisterHeading id="stores-summary-heading" label={label} href={withReportingPeriod("/stores?tab=usage", period)} chevron />
    {lookup.loading ? <p role="status">Loading store items…</p> : lookup.error ?
      <p role="alert">Store items could not be loaded. <Button variant="secondary" onClick={lookup.retry}>Retry</Button></p> :
      !items.length ? <p className="hint">No store items for this site.</p> :
        <div className="table-scroll"><table className="workspace-table stores-summary-table">
          <thead><tr><th scope="col">Sl. No.</th><th scope="col">Item</th>
            <th scope="col" className="numeric-column">Days used</th><th scope="col">Last used</th></tr></thead>
          <tbody>{items.map((item, index) => {
            const value = usage.get(item.id);
            return <tr key={item.id}>
              <td data-table-column="serial">{index + 1}</td>
              <td><SummaryRecordLink href={withReportingPeriod(`/stores?tab=usage&itemId=${encodeURIComponent(item.id)}`, period)}>{item.name}</SummaryRecordLink></td>
              <td className="numeric-column">{value ? <strong>{value.days}</strong> : "—"}</td>
              <td data-table-column="date">{value?.last ? displayDate(value.last) : "—"}</td>
            </tr>;
          })}</tbody>
        </table></div>}
    <p className="hint stores-summary-note">Only recorded days are counted.</p>
  </section>;
}
