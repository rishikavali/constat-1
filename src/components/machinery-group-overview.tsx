"use client";

import { useEffect, useMemo } from "react";
import { money, number } from "@/lib/format";
import { compareMachineSummary, machineDieselTotals, machineSummaryDisambiguator } from "@/lib/machinery-overview";
import { machineryOverviewRows, machineryUsageTotals } from "@/lib/machinery-usage";
import { withReportingPeriod, type ReportingPeriod } from "@/lib/reporting-period";
import type { GroupMetric } from "@/lib/tracking-group-statistics";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { useReportingPeriod } from "./reporting-period";
import { Button } from "./ui";
import { SummaryRegisterHeading, SummaryRecordLink } from "./summary-register-link";

const unitLabel = (unit: string) => unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;

function MachineName({ name, detail }: { name: string; detail: string | null }) {
  return <>{name}{detail && <small className="machinery-overview-identification">{detail}</small>}</>;
}

function AlignedMeasure({ value, unit }: { value: string | null; unit: string }) {
  return <span className="machinery-overview-measure">
    {value === null ? <span className="machinery-overview-missing muted">—</span> : <>
      <strong className="machinery-overview-number">{value}</strong>{" "}
      <span className="machinery-overview-unit muted">{unit}</span>
    </>}
  </span>;
}

function MachineUsageSummary({ item, projectId, from, to, period }: {
  item: GroupMetric; projectId: string; from: string; to: string; period: ReportingPeriod;
}) {
  const { db } = useStore();
  const fleet = useDailyMachineryFleet(projectId);
  const totals = useMemo(() => machineryUsageTotals(db, projectId, from, to), [db, projectId, from, to]);
  const rows = useMemo(() => machineryOverviewRows(fleet.machines, totals)
    .filter(row => row.totals.length > 0)
    .map(row => ({ ...row, identification: db.machines.find(machine => machine.projectId === projectId && machine.id === row.id)?.identification }))
    .sort(compareMachineSummary), [fleet.machines, totals, db.machines, projectId]);
  return <CloudDomainGate domains={["customTracking"]}>
    <section className="machinery-overview-card" aria-labelledby="machinery-overview-usage">
      <SummaryRegisterHeading id="machinery-overview-usage" label="Machinery Usage" href={withReportingPeriod(item.href, period)} />
      {fleet.loading ? <p className="hint" role="status">Loading the site fleet…</p> :
        fleet.error ? <div className="info-note" role="alert">The site fleet could not be loaded. {fleet.error}
          <Button type="button" variant="secondary" onClick={fleet.retry}>Retry</Button></div> :
        <div className="machinery-overview-table-wrap work-value-table"><table className="workspace-table machinery-overview-table machinery-overview-usage-table">
          <thead><tr><th scope="col">Sl. No.</th><th scope="col">Machine</th><th scope="col">Total usage</th></tr></thead>
          <tbody>{rows.length ? rows.map((row, index) => <tr key={row.id}>
            <td className="work-serial" data-table-column="serial">{index + 1}</td>
            <th scope="row" className="work-name"><SummaryRecordLink href={withReportingPeriod(`${item.href}?machineId=${encodeURIComponent(row.id)}`, period)}><MachineName name={row.name} detail={machineSummaryDisambiguator(row, rows)} /></SummaryRecordLink></th>
            <td>{row.totals.map(total => <AlignedMeasure key={total.unit}
              value={number(total.quantity)} unit={unitLabel(total.unit)} />)}</td>
          </tr>) : <tr><td colSpan={3} className="machinery-overview-empty">No usage recorded in this period.</td></tr>}</tbody>
        </table></div>}
    </section>
  </CloudDomainGate>;
}

function DieselSummary({ item, projectId, from, to, period }: { item: GroupMetric; projectId: string; from: string; to: string; period: ReportingPeriod }) {
  const { db } = useStore();
  const totals = useMemo(() => machineDieselTotals(db, projectId, from, to), [db, projectId, from, to]);
  const machines = useMemo(() => {
    return [...totals.byMachine.keys()].map(id => {
      const saved = db.machines.find(row => row.projectId === projectId && row.id === id);
      return { id, name: saved?.name ?? "Historical machine", identification: saved?.identification };
    }).sort(compareMachineSummary);
  }, [db.machines, projectId, totals]);
  return <CloudDomainGate domains={["customTracking", "machinery"]}>
    <section className="machinery-overview-card" aria-labelledby="machinery-overview-diesel">
      <SummaryRegisterHeading id="machinery-overview-diesel" label="Diesel Log" href={withReportingPeriod(item.href, period)} />
      <div className="machinery-overview-diesel-totals">
        <div><span>Total litres</span><strong>{totals.all.records ? <>{number(totals.all.litres)} <span>L</span></> : "—"}</strong></div>
        <div><span>Total cost</span><strong>{totals.all.records && totals.all.cost !== null ? money(totals.all.cost) : "—"}</strong></div>
      </div>
      <div className="machinery-overview-table-wrap work-value-table"><table className="workspace-table machinery-overview-table machinery-overview-diesel-table">
        <thead><tr><th scope="col">Sl. No.</th><th scope="col">Machine</th><th scope="col">Total litres</th><th scope="col">Total cost</th></tr></thead>
        <tbody>{machines.length ? machines.map((machine, index) => {
          const total = totals.byMachine.get(machine.id);
          return <tr key={machine.id}>
            <td className="work-serial" data-table-column="serial">{index + 1}</td>
            <th scope="row" className="work-name"><SummaryRecordLink href={withReportingPeriod(`${item.href}?machineId=${encodeURIComponent(machine.id)}`, period)}>
              <MachineName name={machine.name} detail={machineSummaryDisambiguator(machine, machines)} /></SummaryRecordLink></th>
            <td><AlignedMeasure value={total?.records ? number(total.litres) : null} unit="L" /></td>
            <td className="machinery-overview-money">{total?.records && total.cost !== null ? money(total.cost) : "—"}</td>
          </tr>;
        }) : <tr><td colSpan={4} className="machinery-overview-empty">No diesel recorded in this period.</td></tr>}</tbody>
      </table></div>
    </section>
  </CloudDomainGate>;
}

export function MachineryGroupOverview({ projectId, items }: { projectId: string; items: GroupMetric[] }) {
  const { from, to, period, setPeriod } = useReportingPeriod();
  useEffect(() => { if (period.preset === "Today") setPeriod({ preset: "All time" }); }, [period.preset, setPeriod]);
  const diesel = items.find(item => item.id === "diesel");
  const usage = items.find(item => item.id === "daily-machinery-usage");
  return <div className="machinery-overview">
    {!diesel && !usage && <p className="hint">No activity summaries available for this group.</p>}
    {usage && <MachineUsageSummary item={usage} projectId={projectId} from={from} to={to} period={period} />}
    {diesel && <DieselSummary item={diesel} projectId={projectId} from={from} to={to} period={period} />}
  </div>;
}
