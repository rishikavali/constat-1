"use client";

import Link from "next/link";
import { useMemo } from "react";
import { money, number } from "@/lib/format";
import { machineryOverviewRows, machineryUsageTotals } from "@/lib/machinery-usage";
import { statistics } from "@/lib/statistics";
import type { GroupMetric } from "@/lib/tracking-group-statistics";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { useReportingPeriod } from "./reporting-period";
import { Button } from "./ui";

const unitLabel = (unit: string) => unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;

function DieselSummary({ item, projectId, from, to }: { item: GroupMetric; projectId: string; from: string; to: string }) {
  const { db } = useStore();
  const totals = useMemo(() => statistics(db, projectId, from, to), [db, projectId, from, to]);
  const recorded = db.diesel.some(row => row.projectId === projectId && (!from || row.date >= from) && (!to || row.date <= to));
  return <CloudDomainGate domains={["customTracking", "machinery"]}>
    <section className="machinery-overview-section" aria-labelledby="machinery-overview-diesel">
      <div className="machinery-overview-heading"><h2 id="machinery-overview-diesel">Diesel</h2>
        <Link href={item.href}>View Diesel Log <span aria-hidden="true">→</span></Link></div>
      <div className="machinery-overview-diesel-strip">
        <div><span>Diesel filled</span><strong>{recorded ? `${number(totals.litres)} L` : "—"}</strong></div>
        <div><span>Fuel cost</span><strong>{recorded ? money(totals.cost) : "—"}</strong></div>
      </div>
    </section>
  </CloudDomainGate>;
}

function MachineUsageSummary({ item, projectId, from, to }: { item: GroupMetric; projectId: string; from: string; to: string }) {
  const { db } = useStore();
  const fleet = useDailyMachineryFleet(projectId);
  const totals = useMemo(() => machineryUsageTotals(db, projectId, from, to), [db, projectId, from, to]);
  const rows = useMemo(() => machineryOverviewRows(fleet.machines, totals), [fleet.machines, totals]);
  return <CloudDomainGate domains={["customTracking"]}>
    <section className="machinery-overview-section" aria-labelledby="machinery-overview-usage">
      <div className="machinery-overview-heading"><div><h2 id="machinery-overview-usage">Machine usage</h2>
        <p>Total usage in the selected period.</p></div>
        <Link href={item.href}>View usage records <span aria-hidden="true">→</span></Link></div>
      {fleet.loading ? <p className="hint" role="status">Loading the site fleet…</p> :
        fleet.error ? <div className="info-note" role="alert">The site fleet could not be loaded. {fleet.error}
          <Button type="button" variant="secondary" onClick={fleet.retry}>Retry</Button></div> :
        <div className="machinery-overview-table-wrap"><table className="machinery-overview-table">
          <thead><tr><th scope="col">Machine</th><th scope="col">Usage in selected period</th></tr></thead>
          <tbody>{rows.length ? rows.map(row => <tr key={row.id}><th scope="row">{row.name}</th>
            <td>{row.totals.length ? row.totals.map(total => <span className="machinery-overview-quantity" key={total.unit}>
              <strong>{number(total.quantity)}</strong> <span>{unitLabel(total.unit)}</span>
            </span>) : <span className="muted">No usage recorded</span>}</td></tr>) :
            <tr><td colSpan={2} className="machinery-overview-empty">No machines at this site yet.</td></tr>}</tbody>
        </table></div>}
    </section>
  </CloudDomainGate>;
}

export function MachineryGroupOverview({ projectId, items }: { projectId: string; items: GroupMetric[] }) {
  const { from, to } = useReportingPeriod();
  const diesel = items.find(item => item.id === "diesel");
  const usage = items.find(item => item.id === "daily-machinery-usage");
  return <div className="machinery-overview">
    {!diesel && !usage && <p className="hint">No activity summaries available for this group.</p>}
    {diesel && <DieselSummary item={diesel} projectId={projectId} from={from} to={to} />}
    {usage && <MachineUsageSummary item={usage} projectId={projectId} from={from} to={to} />}
  </div>;
}
