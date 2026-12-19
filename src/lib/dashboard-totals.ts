import type { Database } from "./models";
import { siteMaterials } from "./custom-material";
import { siteMaterialInventory } from "./versioned-tracking";
import { customMetricSummaries } from "./custom-tracking";
import { defaultMetricConfiguration, defaultMetricSummaries, type DefaultMetricId } from "./default-tracking";
import { hasActivitySummary, visibleTrackingGroups } from "./tracking-group-navigation";
import { trackingItems } from "./tracking-workspace";
import { metricParameters } from "./custom-tracking";
import { isWorkItem, WORK_QUANTITY } from "./work-sheet";

export type DashboardTotalOption = {
  id: string;
  group: string;
  label: string;
  unit: string;
};

// A configured field can also power a longstanding Dashboard card. Keep one
// choice for that source, including preferences saved before this correction.
export function canonicalDashboardTotalId(id: string) {
  if (id === "summary:default:diesel:litres:L") return "diesel:filled";
  if (id === "summary:default:labour:count:people") return "workforce:labour";
  return id;
}

// Fixed IDs represent existing supported calculations. Availability is resolved
// from the same active, permitted site items as the sidebar, never from a name.
export function dashboardTotalOptions(
  db: Database,
  projectId: string,
  permittedMetricIds: readonly string[] | null,
): DashboardTotalOption[] {
  // Work items share Work Sheet in navigation but remain distinct, eligible
  // activity sources for each Dashboard section and its saved choices.
  const groups = visibleTrackingGroups(db, projectId, permittedMetricIds, permittedMetricIds === null,
    { includeDailyWorkCustomMetrics: true });
  const active = new Set(groups.flatMap((group) => group.items.map((item) => item.id)));
  const stocks = siteMaterialInventory(db, projectId, siteMaterials(db, projectId, permittedMetricIds));
  const defaultSummaries = defaultMetricSummaries(db, projectId, "", "");
  const customSummaries = customMetricSummaries(db, projectId, "", "");
  const result: DashboardTotalOption[] = [];

  for (const group of groups) for (const item of group.items) {
    const add = (id: string, label: string, unit = "") => result.push({ id, group: group.name, label, unit });
    const id = item.id;
    if (!hasActivitySummary(db, projectId, id)) continue;
    const config = id.startsWith("custom:") ? null : defaultMetricConfiguration(db, projectId, id as DefaultMetricId);
    const field = (name: string, type: "number" | "text" = "number") =>
      config?.parameters.find((parameter) => parameter.id === name && parameter.dataType === type);
    const fieldName = (name: string) => {
      const parameter = field(name);
      if (!parameter) return "";
      const unitSuffix = parameter.unit && ` (${parameter.unit})`;
      return unitSuffix && parameter.name.endsWith(unitSuffix)
        ? parameter.name.slice(0, -unitSuffix.length) : parameter.name;
    };
    const renamed = item.label !== trackingItems.find((entry) => entry.id === id)?.label;
    const named = (defaultLabel: string, renamedSuffix: string) =>
      renamed ? `${item.label} · ${renamedSuffix}` : defaultLabel;

    if (id === "attendance" && field("status", "text")) {
      add("workforce:present", named("Employees present", "present"), "people / person-days");
      add("workforce:absent", named("Employees absent", "absent"), "people / person-days");
      if (active.has("labour") && group.items.some((entry) => entry.id === "labour") && field("status", "text"))
        add("workforce:combined", named("Recorded workforce", "recorded workforce"), "people / person-days");
    }
    if (id === "labour" && field("count"))
      add("workforce:labour", named("Labourers", fieldName("count")), "people / person-days");
    if (id === "diesel" && field("litres")) {
      add("diesel:filled", named(fieldName("litres"), fieldName("litres")), field("litres")?.unit ?? "L");
      if (field("costPerLitre")) add("diesel:cost", named("Diesel cost", "fuel cost"), "₹");
    }
    if (id === "daily-machinery-usage") {
      add("machinery-usage:daily", `${item.label} · Today on site`, "machines");
      add("machinery-usage:standing", `${item.label} · Site standing`, "hours / kilometres");
    }
    if (id === "stores" && field("used", "text"))
      add("operations:equipment", named("Equipment usage", "equipment usage"), "items / equipment-days");
    if (id === "accounts" && field("amount"))
      add("operations:expenses", named("Recorded daily expenses", "expenses"), field("amount")?.unit ?? "₹");
    if (id === "issues" && field("status", "text"))
      add("operations:issues", named("Currently open issues", "open issues"));
    if (id === "daily-work-notes")
      add("daily:daily-work-notes", item.label);
    if (id === "steel" && field("quantity") && field("type", "text"))
      add("operations:steel", named("Steel consumed", "consumed"), field("quantity")?.unit ?? "tonnes");

    for (const stock of stocks) {
      if (stock.metricId !== id) continue;
      add(`stock:${id}:${stock.unit}`, `${item.label} available${/\bstock$/i.test(item.label) ? "" : " stock"}`, stock.unit);
    }
    for (const summary of defaultSummaries) {
      if (id === "daily-machinery-usage") continue;
      if (!summary.key.startsWith(`default:${id}:`)) continue;
      const totalId = `summary:${summary.key}`;
      if (canonicalDashboardTotalId(totalId) !== totalId) continue;
      add(totalId, summary.label, summary.unit);
    }
    if (id.startsWith("custom:")) {
      const definition = db.customTrackingDefinitions.find(row => row.projectId === projectId && row.id === id.slice(7));
      if (group.id === "Daily Work" && definition && definition.status === "Active" && isWorkItem(definition)) {
        const quantity = metricParameters(definition).find(parameter => parameter.id === WORK_QUANTITY);
        add(`work-item:${definition.id}`, `${item.label} · quantity executed`, quantity?.unit ?? "");
      }
      for (const summary of customSummaries) {
        if (summary.definition.id !== id.slice(7) ||
          (definition && isWorkItem(definition) && summary.key.includes(`:${WORK_QUANTITY}:`))) continue;
        add(`summary:${summary.key}`, summary.label, summary.unit);
      }
    }
  }
  return result;
}

export function visibleDashboardTotalIds(options: DashboardTotalOption[], saved: string[] | null) {
  const eligible = new Set(options.map((option) => option.id));
  return new Set(saved === null ? eligible : saved.map(canonicalDashboardTotalId).filter((id) => eligible.has(id)));
}

export function demoDashboardPreferenceKey(actorId: string, projectId: string) {
  return `constat.dashboard-totals.v1:demo:${actorId}:${projectId}`;
}
