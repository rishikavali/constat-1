import { savedAttendanceMarks } from "./attendance-overview";
import { displayDate, money, number } from "./format";
import { machineryUsageEntries, machineryUsageForDate, machineryUsageMeasureLabel, machineryUsageUnitLabel,
  savedMachineryUsageUnit } from "./machinery-usage";
import { machineIdentity, machineIdentityText, machineRegisterValue, machineTypeField, siteMachineRecords } from "./machine-register";
import type { OperationalReport, ReportMeasure } from "./operational-report";
import { workforceLabourDays } from "./workforce-overview";
import type { Database } from "./models";
import { permittedTrackingItems } from "./tracking-access";
import { workspaceTrackingItems } from "./tracking-workspace";
import { visibleWorkItems } from "./work-item-selection";
import { workItemRatesForSite, workItemSummaryForRange } from "./work-sheet";

export function dailyReport(db: Database, projectId: string, date: string, viewMetricIds: readonly string[] | null) {
  const allowed = new Set(permittedTrackingItems(workspaceTrackingItems(db, projectId), viewMetricIds).map(item => item.id));
  const attendance = allowed.has("attendance")
    ? savedAttendanceMarks(db, projectId, date, date).entries
    : null;
  const labour = allowed.has("labour")
    ? workforceLabourDays(db, projectId, date, date).rows[0]
    : null;
  const visibleItems = visibleWorkItems(db, projectId, viewMetricIds);
  const workItems = visibleItems.flatMap(item => {
    const { totals, records } = workItemSummaryForRange(item.definition, db.customTrackingEntries, date, date);
    return totals.length ? [{ id: item.id, label: item.label, href: item.href, totals, records }] : [];
  });
  const diary = allowed.has("daily-work-notes")
    ? db.defaultTrackingEntries
      .filter(row => row.projectId === projectId && row.metricId === "daily-work-notes" && row.date === date)
      .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
    : undefined;
  return {
    canViewAttendance: attendance !== null,
    attendance: attendance?.length ? {
      present: attendance.filter(row => row.status === "Present").length,
      absent: attendance.filter(row => row.status === "Absent").length,
    } : null,
    canViewLabour: allowed.has("labour"),
    labour: labour?.count ?? null,
    canViewMachinery: allowed.has("daily-machinery-usage"),
    canViewWork: allowed.has("work-log") || visibleItems.length > 0,
    workItems,
    canViewDiary: diary !== undefined,
    diary: diary ?? null,
  };
}

export function dailyReportActivity(db: Database, projectId: string, date: string, viewMetricIds: readonly string[] | null,
  fleetNames?: ReadonlyMap<string, string>) {
  const { diary, ...report } = dailyReport(db, projectId, date, viewMetricIds);
  const machines = report.canViewMachinery ? siteMachineRecords(db, projectId, viewMetricIds) : undefined;
  const used = report.canViewMachinery ? machineryUsageForDate(db, projectId, date) : [];
  return {
    ...report,
    diary: diary ? { id: diary.id, works: diary.values.works, remarks: diary.values.remarks, photos: diary.diaryPhotos ?? [] } : null,
    hasMachinerySheet: report.canViewMachinery && machineryUsageEntries(db, projectId).some(row => row.date === date),
    machinery: used.map(row => ({
      id: row.id,
      machineId: row.values.machineId,
      name: machineIdentity(machines?.get(row.values.machineId)?.values, row.values.machineName, fleetNames?.get(row.values.machineId)).name,
      type: machineRegisterValue(machines?.get(row.values.machineId)?.values, "type"),
      quantity: Number(row.values.quantity),
      unit: machineryUsageUnitLabel(savedMachineryUsageUnit(row)) || "—",
    })),
  };
}

export type DailyReportActivity = ReturnType<typeof dailyReportActivity>;

export const dailyDiaryTitle = "Work Diary";

export function dailySiteOperationalReport(db: Database, projectId: string, date: string,
  viewMetricIds: readonly string[] | null, fleetNames?: ReadonlyMap<string, string>,
  canViewWorkValues = false): OperationalReport & { measures: ReportMeasure[] } {
  const report = dailyReport(db, projectId, date, viewMetricIds);
  const project = db.projects.find(row => row.id === projectId);
  const sections: OperationalReport["sections"] = [];
  const measures: ReportMeasure[] = [];
  let recordCount = report.diary ? 1 : 0;
  if (report.attendance) {
    recordCount += report.attendance.present + report.attendance.absent;
    measures.push({ label: "Present", quantity: report.attendance.present, unit: "people" },
      { label: "Absent", quantity: report.attendance.absent, unit: "people" });
  }
  if (report.labour !== null) {
    recordCount += 1;
    measures.push({ label: "Labour count", quantity: report.labour, unit: "workers" });
  }
  if (report.canViewAttendance) sections.push({
    title: "Employee attendance", columns: ["Attendance", "Employees"],
    rows: report.attendance ? [["Present", report.attendance.present], ["Absent", report.attendance.absent]] : [["Attendance", "Not recorded"]],
  });
  if (report.canViewLabour) sections.push({ title: "Labour", columns: ["Measure", "Workers"],
    rows: [["Labour count", report.labour ?? "Not recorded"]] });
  if (report.canViewWork) {
    const rateFor = canViewWorkValues ? workItemRatesForSite(db.workItemRateEvents, projectId) : undefined;
    const amounts: number[] = [];
    const rows = report.workItems.flatMap(item => {
      recordCount += item.records;
      return item.totals.map(total => {
        measures.push({ label: "Work executed", ...total });
        const cells = [item.label, number(total.quantity, 6), total.unit];
        if (rateFor) {
          const rate = rateFor(item.id.slice("custom:".length), total.unit);
          const amount = rate === undefined ? null : total.quantity * rate;
          if (amount !== null) amounts.push(amount);
          cells.push(rate === undefined ? "—" : money(rate), amount === null ? "—" : money(amount));
        }
        return cells;
      });
    });
    const label = "Total value of work recorded";
    const columns = ["Work item", "Quantity", "Unit", ...(rateFor ? ["Rate (₹/unit)", "Value (₹)"] : [])];
    const value = amounts.reduce((sum, amount) => sum + amount, 0);
    if (amounts.length) measures.push({ label, quantity: value, currency: true });
    sections.push({ title: "Work executed", columns,
      rows: rows.length ? rows : [["Not recorded", ...columns.slice(1).map(() => "")]],
      totals: amounts.length ? [[label, "", "", "", money(value)]] : undefined });
  }
  if (report.canViewMachinery) {
    const machines = siteMachineRecords(db, projectId, viewMetricIds);
    const used = machineryUsageForDate(db, projectId, date);
    const saved = machineryUsageEntries(db, projectId).filter(row => row.date === date);
    recordCount += saved.length;
    for (const row of used) {
      const unit = machineryUsageUnitLabel(savedMachineryUsageUnit(row));
      if (unit) measures.push({ label: machineryUsageMeasureLabel(unit), quantity: Number(row.values.quantity), unit });
    }
    measures.push({ label: "Machines used", quantity: new Set(used.map(row => row.values.machineId)).size });
    sections.push({ title: "Machinery usage", columns: ["Machine", machineTypeField.title, "Usage", "Unit"],
      rows: used.length ? used.map(row => [machineIdentityText(machines.get(row.values.machineId)?.values, row.values.machineName,
        fleetNames?.get(row.values.machineId)),
        machineRegisterValue(machines.get(row.values.machineId)?.values, "type"),
        number(Number(row.values.quantity), 6), machineryUsageUnitLabel(savedMachineryUsageUnit(row)) || "—"])
        : [[saved.length ? "No machines marked used" : "Not recorded", "", "", ""]] });
  }
  const note = report.diary?.values;
  if (note && (note.works?.trim() || note.remarks?.trim())) {
    sections.push({ title: dailyDiaryTitle, columns: ["Works executed", "General remarks"],
      rows: [[note.works || "—", note.remarks || "—"]] });
  }
  return { title: "Daily site report", site: project ? `${project.name} — ${project.location}` : "Selected site",
    period: displayDate(date), recordCount, sections, measures };
}
