import { dailyDiaryTitle, dailySiteOperationalReport } from "./daily-report";
import { visibleEmployeeRegisters } from "./employee-register";
import { inRange, money, number } from "./format";
import type { Database } from "./models";
import type { OperationalReport, ReportMeasure } from "./operational-report";
import { registerReportData, type RegisterReportContext } from "./site-register-data";
import type { CloudDomain } from "./supabase/operations";
import { permittedTrackingItems } from "./tracking-access";
import { configuredDefaultItems, siteTrackingWorkspace, workspaceTrackingItems } from "./tracking-workspace";
import { visibleWorkItems } from "./work-item-selection";

export type SiteReportOption = {
  id: string;
  title: string;
  dates: "day" | "range" | "none";
  domains: CloudDomain[];
  filter?: { name: string; all: string };
};

const machineFilter = { name: "Machine", all: "All machines" };
const dateRegisters: Record<string, Pick<SiteReportOption, "domains" | "filter">> = {
  machinery: { domains: ["machinery"] },
  "daily-machinery-usage": { domains: [], filter: machineFilter },
  diesel: { domains: ["machinery", "costs"], filter: machineFilter },
  attendance: { domains: ["workforce"], filter: { name: "Employee", all: "All employees" } },
  labour: { domains: ["workforce"] },
  steel: { domains: ["materials"] },
  cement: { domains: ["materials"] },
  "fine-aggregate": { domains: ["materials"] },
  "coarse-aggregate": { domains: ["materials"] },
  accounts: { domains: ["costs"], filter: { name: "Category", all: "All categories" } },
  "work-log": { domains: [], filter: { name: "Work item", all: "All work items" } },
  "daily-work-notes": { domains: [] },
  "store-usage": { domains: ["materials"], filter: { name: "Item", all: "All items" } },
  issues: { domains: ["issues"], filter: { name: "Status", all: "All statuses" } },
  materials: { domains: ["materials"] },
  concrete: { domains: ["materials"], filter: { name: "Consumption area", all: "All areas" } },
  "earlier-work-sheets": { domains: [] },
};

export function siteReportOptions(db: Database, projectId: string, viewIds: readonly string[] | null, canViewSummaries: boolean): SiteReportOption[] {
  if (!db.projects.some(site => site.id === projectId)) return [];
  const visible = permittedTrackingItems(workspaceTrackingItems(db, projectId), viewIds);
  const isVisible = (id: string) => visible.some(item => item.id === id);
  const canView = (id: string) => viewIds === null || viewIds.includes(id);
  const settings = siteTrackingWorkspace(db, projectId);
  const defaultItems = configuredDefaultItems(settings);
  const titleFor = (id: string) => defaultItems.find(row => row.id === id)?.label ?? id;
  const workItems = visibleWorkItems(db, projectId, viewIds);
  const addRange = (id: string, title: string): SiteReportOption => ({
    id, title, dates: "range", ...dateRegisters[id],
  });
  const options: SiteReportOption[] = [];
  const workforce = isVisible("attendance") || isVisible("labour");
  if (canViewSummaries && (workforce || workItems.length || ["daily-machinery-usage", "daily-work-notes", "work-log"].some(isVisible)))
    options.push({ id: "daily", title: "Daily site report", dates: "day", domains: workforce ? ["workforce"] : [] });

  for (const item of visible) {
    if (item.href.startsWith("/custom-tracking/")) {
      options.push({ id: item.id, title: item.label, dates: "range", domains: [] });
    } else if (item.id !== "work-log" && dateRegisters[item.id]) {
      options.push(addRange(item.id, item.id === "machinery" && item.label === "Machinery" ? "Machines" : item.label));
    }
  }
  if (visibleEmployeeRegisters(db, projectId, viewIds).length)
    options.push({ id: "employees", title: "Employees", dates: "none", domains: ["workforce"],
      filter: { name: "Category", all: "All" } });
  if (isVisible("work-log") || workItems.length)
    options.push(addRange("work-log", titleFor("work-log")));
  if (canView("work-log") && db.defaultTrackingEntries.some(row => row.projectId === projectId && row.metricId === "work-log"))
    options.push(addRange("earlier-work-sheets", "Earlier dated work sheets"));
  if (isVisible("stores") || canView("store-items") && workspaceTrackingItems(db, projectId).some(item => item.id === "stores")) {
    if (canView("store-items")) options.push({ id: "store-items", title: "Stores · Items", dates: "none", domains: ["materials"] });
    if (canView("stores")) options.push(addRange("store-usage", "Stores · Usage"));
  }
  // These earlier registers still have direct, permission-checked routes.
  for (const id of ["materials", "concrete"]) {
    if (!canView(id) || settings.deletedItems?.some(item => item === id)) continue;
    options.push(addRange(id, titleFor(id)));
  }

  return options;
}

export type ReportRequest = {
  id: string;
  from: string;
  to: string;
  period: string;
  filterId: string;
  search: string;
};

export function prepareSiteReport(context: RegisterReportContext, request: ReportRequest, canViewSummaries = false) {
  const { db, projectId, viewIds } = context;
  const project = db.projects.find(row => row.id === projectId);
  if (!project) return null;
  const authorized = siteReportOptions(db, projectId, viewIds, canViewSummaries).find(item => item.id === request.id);
  if (!authorized) return null;
  const site = `${project.name} — ${project.location}`;
  if (authorized.id === "daily") return prepareDailySiteReport(db, projectId, request.from, viewIds, context.fleetNames, context.canViewWorkValues);

  const dataset = registerReportData(context, authorized.id, request);
  const choice = dataset.choices?.find(row => row.id === request.filterId);
  const filters = [
    ...(choice && authorized.filter ? [{ label: authorized.filter.name, value: choice.label }] : []),
    ...(request.search.trim() ? [{ label: "Search", value: request.search.trim() }] : []),
  ];
  const term = request.search.trim().toLocaleLowerCase();
  const measures: ReportMeasure[] = [];
  const machineIds = new Set<string>();
  let count = 0;
  const sections = dataset.tables.map(table => {
    const matches = table.records.filter(row =>
      (authorized.dates === "none" || inRange(row.date, request.from, request.to)) &&
      (!request.filterId || row.filterId === request.filterId) &&
      (!term || [...row.cells, row.date, ...(row.search ?? [])].some(value => String(value ?? "").toLocaleLowerCase().includes(term))));
    for (const row of matches) {
      measures.push(...(row.measures ?? []));
      if (row.usageRecorded && row.filterId) machineIds.add(row.filterId);
    }
    const rows = matches.map(row => [++count, ...row.cells]);
    return { title: table.title, columns: ["Sl. No.", ...table.columns], rows };
  });
  const totals = authorized.id === "daily-machinery-usage"
    ? usageReportTotals([...measures, { label: "Machines used", quantity: machineIds.size }])
    : reportTotals(measures);
  const report: OperationalReport = { title: authorized.title, site, period: request.period, filters, recordCount: count, sections };
  if (authorized.id === "accounts" && totals.length && sections[0]) {
    const total = totals[0];
    if (count > sections[0].rows.length) total.label = "Total expenses with recorded rupee amounts";
    report.sections[0] = { ...sections[0], totals: [[total.label, "", "", total.value, ""]] };
  } else if (totals.length) {
    report.sections.push({ title: "Totals", columns: ["Measure", "Total"], rows: totals.map(total => [total.label, total.value]) });
  }
  return { report, choices: dataset.choices ?? [], totals };
}

const usageLabels = new Set(["Recorded hours", "Recorded distance", "Recorded usage", "Machines used"]);
export function isMachineryUsageMeasure(measure: Pick<ReportMeasure, "label">) {
  return usageLabels.has(measure.label);
}

export function prepareDailySiteReport(db: Database, projectId: string, day: string, viewIds: readonly string[] | null,
  fleetNames?: ReadonlyMap<string, string>, canViewWorkValues = false) {
  const { measures, ...report } = dailySiteOperationalReport(db, projectId, day, viewIds, fleetNames, canViewWorkValues);
  const usageMeasures = measures.filter(isMachineryUsageMeasure);
  const usageTotals = usageMeasures.length ? usageReportTotals(usageMeasures) : [];
  if (usageTotals.length) {
    const diaryIndex = report.sections.findIndex(section => section.title === dailyDiaryTitle);
    report.sections.splice(diaryIndex < 0 ? report.sections.length : diaryIndex, 0, {
      title: "Machinery usage totals", columns: ["Measure", "Total"],
      rows: usageTotals.map(total => [total.label, total.value]),
    });
  }
  return { report, choices: [], totals: [...reportTotals(measures.filter(measure => !isMachineryUsageMeasure(measure))), ...usageTotals] };
}

function usageReportTotals(measures: ReportMeasure[]) {
  const totals = reportTotals(measures);
  const fixed = ["Recorded hours", "Recorded distance", "Machines used"];
  return [...fixed.map(label => totals.find(total => total.label === label) ?? { key: label, label, value: "—" }),
    ...totals.filter(total => !fixed.includes(total.label))];
}

function reportTotals(measures: ReportMeasure[]) {
  const amounts = new Map<string, ReportMeasure>();
  for (const measure of measures) {
    const key = JSON.stringify([measure.key ?? measure.label, measure.unit]);
    const total = amounts.get(key) ?? { ...measure, quantity: 0 };
    total.quantity += measure.quantity;
    amounts.set(key, total);
  }
  return [...amounts.entries()].map(([key, { label, quantity, unit, currency }]) => ({
    key, label, value: currency ? money(quantity) : [number(quantity, 6), unit].filter(Boolean).join(" "),
  }));
}
