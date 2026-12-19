"use client";

import { useEffect, useMemo } from "react";
import { money, number } from "@/lib/format";
import { formatQuantity } from "@/lib/quantity-display";
import { compareMachineSummary, machineDieselTotals, machineSummaryDisambiguator } from "@/lib/machinery-overview";
import { machineryOverviewRows, machineryUsageTotals, machineryUsageUnitLabel } from "@/lib/machinery-usage";
import { withReportingPeriod, type ReportingPeriod } from "@/lib/reporting-period";
import type { GroupMetric } from "@/lib/tracking-group-statistics";
import { useStore } from "./store";
import { CloudDomainGate } from "./cloud-domain";
import { useDailyMachineryFleet } from "./use-daily-machinery-fleet";
import { machineIdentity, machineRegisterValue, machineTypeField } from "@/lib/machine-register";
import { useSiteMachineRecords } from "./use-site-machine-records";
import { useReportingPeriod } from "./reporting-period";
import { Button } from "./ui";
import { SummaryFigures, SummaryMeasure, SummaryRecordLink, SummarySection } from "./summary-register-link";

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
  const machines = useSiteMachineRecords(projectId);
  const totals = useMemo(() => machineryUsageTotals(db, projectId, from, to), [db, projectId, from, to]);
  const rows = useMemo(() => machineryOverviewRows(fleet.machines, totals)
    .filter(row => row.totals.length > 0)
    .map(row => {
      const machine = machines.get(row.id)?.values;
      return { ...row, name: machineIdentity(machine, row.name).name, identification: machine?.identification };
    }).sort(compareMachineSummary), [fleet.machines, totals, machines]);
  const usageByUnit = new Map<string, number>();
  for (const { unit, quantity } of totals) {
    if (quantity !== null) usageByUnit.set(unit, (usageByUnit.get(unit) ?? 0) + quantity);
  }
  const otherUnits = [...usageByUnit].filter(([unit]) => unit !== "Hours" && unit !== "Kilometres");
  const recordedMeasure = (unit: string) => usageByUnit.has(unit)
    ? <SummaryMeasure value={number(usageByUnit.get(unit)!, 6)} unit={machineryUsageUnitLabel(unit)} /> : <SummaryMeasure value="—" />;
  return <CloudDomainGate domains={["customTracking"]}>
    <SummarySection className="machinery-overview-card" id="machinery-overview-usage"
      label="Machinery Usage" href={withReportingPeriod(item.href, period)}>
      {fleet.loading ? <p className="hint" role="status">Loading the site fleet…</p> :
        fleet.error ? <div className="info-note" role="alert">The site fleet could not be loaded. {fleet.error}
          <Button type="button" variant="secondary" onClick={fleet.retry}>Retry</Button></div> :
        <>
        <SummaryFigures figures={[
          { label: "Recorded hours", value: recordedMeasure("Hours") },
          { label: "Recorded distance", value: recordedMeasure("Kilometres") },
          { label: "Machines used", value: <SummaryMeasure value={number(rows.length, 0)} /> },
        ]} />
        {otherUnits.length > 0 && <SummaryFigures figures={[{ label: "Other recorded usage", value: otherUnits.map(([unit, quantity]) =>
          <SummaryMeasure key={unit} value={number(quantity, 6)} unit={unit} />) }]} />}
        <div className="machinery-overview-table-wrap work-value-table" tabIndex={0} role="region" aria-label="Machinery usage summary table">
          <table className="workspace-table machinery-overview-table machinery-overview-usage-table">
          <thead><tr><th scope="col">Sl. No.</th><th scope="col">Machine</th><th scope="col">{machineTypeField.title}</th><th scope="col">Total usage</th></tr></thead>
          <tbody>{rows.length ? rows.map((row, index) => <tr key={row.id}>
            <td className="work-serial" data-table-column="serial">{index + 1}</td>
            <th scope="row" className="work-name"><SummaryRecordLink href={withReportingPeriod(`${item.href}?machineId=${encodeURIComponent(row.id)}`, period)}><MachineName name={row.name} detail={machineSummaryDisambiguator(row, rows)} /></SummaryRecordLink></th>
            <td>{machineRegisterValue(machines.get(row.id)?.values, "type")}</td>
            <td>{row.totals.map(total => <AlignedMeasure key={total.unit}
              value={total.quantity === null ? null : number(total.quantity, 6)} unit={machineryUsageUnitLabel(total.unit)} />)}</td>
          </tr>) : <tr><td colSpan={4} className="machinery-overview-empty">No usage recorded in this period.</td></tr>}</tbody>
        </table></div>
        </>}
    </SummarySection>
  </CloudDomainGate>;
}

function DieselSummary({ item, projectId, from, to, period }: { item: GroupMetric; projectId: string; from: string; to: string; period: ReportingPeriod }) {
  const { db } = useStore();
  const machineRecords = useSiteMachineRecords(projectId);
  const totals = useMemo(() => machineDieselTotals(db, projectId, from, to), [db, projectId, from, to]);
  const machines = useMemo(() => {
    return [...totals.byMachine.keys()].map(id => {
      const saved = machineRecords.get(id)?.values;
      return { id, name: machineIdentity(saved).name, identification: saved?.identification };
    }).sort(compareMachineSummary);
  }, [machineRecords, totals]);
  return <CloudDomainGate domains={["customTracking", "machinery"]}>
    <SummarySection className="machinery-overview-card" id="machinery-overview-diesel"
      label="Diesel Log" href={withReportingPeriod(item.href, period)}>
      <SummaryFigures className="machinery-overview-diesel-totals" figures={[
        { label: "Total litres", value: totals.all.records ? <SummaryMeasure value={formatQuantity(totals.all.litres, totals.all.litreDecimals)} unit="L" /> : <SummaryMeasure value="—" /> },
        { label: "Total cost", value: <SummaryMeasure value={totals.all.records && totals.all.cost !== null ? money(totals.all.cost) : "—"} /> },
      ]} />
      <div className="machinery-overview-table-wrap work-value-table" tabIndex={0} role="region" aria-label="Diesel summary table">
        <table className="workspace-table machinery-overview-table machinery-overview-diesel-table">
        <thead><tr><th scope="col">Sl. No.</th><th scope="col">Machine</th><th scope="col">{machineTypeField.title}</th><th scope="col">Total litres</th><th scope="col">Total cost</th></tr></thead>
        <tbody>{machines.length ? machines.map((machine, index) => {
          const total = totals.byMachine.get(machine.id);
          return <tr key={machine.id}>
            <td className="work-serial" data-table-column="serial">{index + 1}</td>
            <th scope="row" className="work-name"><SummaryRecordLink href={withReportingPeriod(`${item.href}?machineId=${encodeURIComponent(machine.id)}`, period)}>
              <MachineName name={machine.name} detail={machineSummaryDisambiguator(machine, machines)} /></SummaryRecordLink></th>
            <td>{machineRegisterValue(machineRecords.get(machine.id)?.values, "type")}</td>
            <td><AlignedMeasure value={total?.records ? formatQuantity(total.litres, total.litreDecimals) : null} unit="L" /></td>
            <td className="machinery-overview-money">{total?.records && total.cost !== null ? money(total.cost) : "—"}</td>
          </tr>;
        }) : <tr><td colSpan={5} className="machinery-overview-empty">No diesel recorded in this period.</td></tr>}</tbody>
      </table></div>
    </SummarySection>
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
