"use client";

import Link from "next/link";
import { useEffect, useMemo, type ReactNode } from "react";
import { money, number } from "@/lib/format";
import { compareMachineSummary, machineAverageMileage, machineDieselTotals, machineSummaryDisambiguator } from "@/lib/machinery-overview";
import { machineryOverviewRows, machineryUsageTotals } from "@/lib/machinery-usage";
import { withReportingPeriod, type ReportingPeriod } from "@/lib/reporting-period";
import type { GroupMetric } from "@/lib/tracking-group-statistics";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { useReportingPeriod } from "./reporting-period";
import { Button } from "./ui";

const unitLabel = (unit: string) => unit === "Hours" ? "h" : unit === "Kilometres" ? "km" : unit;
const mileageUnit = (unit: string) => unit === "Hours" ? "L/h" : "Km/L";
const mileageNumber = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

function MachineName({ name, detail }: { name: string; detail: string | null }) {
  return <>{name}{detail && <small className="machinery-overview-identification">{detail}</small>}</>;
}

function AlignedMeasure({ value, unit, muted = false }: { value: string; unit?: string; muted?: boolean }) {
  return <span className={`machinery-overview-measure${muted ? " muted" : ""}`}>
    <span className="machinery-overview-number">{value}</span>
    <span className="machinery-overview-unit">{unit ?? ""}</span>
  </span>;
}

function MeasureHeading({ children }: { children: ReactNode }) {
  return <span className="machinery-overview-measure"><span className="machinery-overview-number">{children}</span><span /></span>;
}

function MachineUsageSummary({ item, projectId, from, to, period, showMileage }: {
  item: GroupMetric; projectId: string; from: string; to: string; period: ReportingPeriod; showMileage: boolean;
}) {
  const { db } = useStore();
  const fleet = useDailyMachineryFleet(projectId);
  const totals = useMemo(() => machineryUsageTotals(db, projectId, from, to), [db, projectId, from, to]);
  const rows = useMemo(() => machineryOverviewRows(fleet.machines, totals)
    .filter(row => row.totals.length > 0)
    .map(row => ({ ...row, identification: db.machines.find(machine => machine.projectId === projectId && machine.id === row.id)?.identification }))
    .sort(compareMachineSummary), [fleet.machines, totals, db.machines, projectId]);
  const diesel = useMemo(() => showMileage ? machineDieselTotals(db, projectId, from, to) : null,
    [db, projectId, from, to, showMileage]);
  return <CloudDomainGate domains={["customTracking"]}>
    <section className="machinery-overview-card" aria-labelledby="machinery-overview-usage">
      <h2 id="machinery-overview-usage"><Link href={withReportingPeriod(item.href, period)}>Machinery Usage</Link></h2>
      {fleet.loading ? <p className="hint" role="status">Loading the site fleet…</p> :
        fleet.error ? <div className="info-note" role="alert">The site fleet could not be loaded. {fleet.error}
          <Button type="button" variant="secondary" onClick={fleet.retry}>Retry</Button></div> :
        <div className="machinery-overview-table-wrap"><table className="machinery-overview-table machinery-overview-usage-table">
          <thead><tr><th scope="col">Machine</th><th scope="col"><MeasureHeading>Total usage</MeasureHeading></th><th scope="col"><MeasureHeading>Avg. mileage</MeasureHeading></th></tr></thead>
          <tbody>{rows.length ? rows.map(row => <tr key={row.id}><th scope="row">
            <Link href={withReportingPeriod(`${item.href}?machineId=${encodeURIComponent(row.id)}`, period)}><MachineName name={row.name} detail={machineSummaryDisambiguator(row, rows)} /></Link></th>
            <td>{row.totals.map(total => <AlignedMeasure key={total.unit}
              value={number(total.quantity)} unit={unitLabel(total.unit)} />)}</td>
            <td>{row.totals.map(total => {
              const average = machineAverageMileage(total.unit, total.quantity, diesel?.byMachine.get(row.id));
              return <AlignedMeasure key={total.unit} value={average === null ? "—" : mileageNumber.format(average)}
                unit={average === null ? "" : mileageUnit(total.unit)} muted={average === null} />;
            })}</td>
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
      <h2 id="machinery-overview-diesel"><Link href={withReportingPeriod(item.href, period)}>Diesel Log</Link></h2>
      <div className="machinery-overview-diesel-totals">
        <div><span>Total litres</span><strong>{totals.all.records ? `${number(totals.all.litres)} L` : "—"}</strong></div>
        <div><span>Total cost</span><strong>{totals.all.records && totals.all.cost !== null ? money(totals.all.cost) : "—"}</strong></div>
      </div>
      <div className="machinery-overview-table-wrap"><table className="machinery-overview-table machinery-overview-diesel-table">
        <thead><tr><th scope="col">Machine</th><th scope="col"><MeasureHeading>Total litres</MeasureHeading></th><th scope="col">Total cost</th></tr></thead>
        <tbody>{machines.length ? machines.map(machine => {
          const total = totals.byMachine.get(machine.id);
          return <tr key={machine.id}><th scope="row"><Link href={withReportingPeriod(`${item.href}?machineId=${encodeURIComponent(machine.id)}`, period)}>
            <MachineName name={machine.name} detail={machineSummaryDisambiguator(machine, machines)} /></Link></th>
            <td><AlignedMeasure value={total?.records ? number(total.litres) : "—"} unit={total?.records ? "L" : ""} muted={!total?.records} /></td>
            <td className="machinery-overview-money">{total?.records && total.cost !== null ? money(total.cost) : "—"}</td>
          </tr>;
        }) : <tr><td colSpan={3} className="machinery-overview-empty">No diesel recorded in this period.</td></tr>}</tbody>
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
    {usage && <MachineUsageSummary item={usage} projectId={projectId} from={from} to={to} period={period} showMileage={!!diesel} />}
    {diesel && <DieselSummary item={diesel} projectId={projectId} from={from} to={to} period={period} />}
  </div>;
}
