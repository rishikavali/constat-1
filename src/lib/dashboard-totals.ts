import type { Database } from "./models";
import { configuredMaterialInventory } from "./versioned-tracking";
import { customMetricSummaries } from "./custom-tracking";
import { defaultMetricSummaries, defaultMetricLabel, materialMetricIds } from "./default-tracking";
import { siteTrackingWorkspace, workspaceTrackingGroups, workspaceTrackingItems } from "./tracking-workspace";

export type DashboardTotalOption = {
  id: string;
  group: string;
  label: string;
  unit: string;
};

// These IDs refer to existing Dashboard cards. They are deliberately separate
// from names, which users may edit, and from the date-dependent card values.
const fixedTotals = [
  { id: "workforce:present", group: "Attendance", label: "Employees present", unit: "people / person-days", metric: "attendance" },
  { id: "workforce:absent", group: "Attendance", label: "Employees absent", unit: "people / person-days", metric: "attendance" },
  { id: "workforce:labour", group: "Attendance", label: "Labourers present", unit: "people / person-days", metric: "labour" },
  { id: "workforce:combined", group: "Attendance", label: "Recorded workforce", unit: "people / person-days", metric: "attendance" },
  { id: "diesel:filled", group: "Machinery", label: "Diesel filled", unit: "L", metric: "diesel" },
  { id: "diesel:cost", group: "Machinery", label: "Fuel cost", unit: "₹", metric: "diesel" },
  { id: "operations:equipment", group: "Site Operations", label: "Equipment usage", unit: "items / equipment-days", metric: "stores" },
  { id: "operations:work", group: "Daily Work", label: "Work activities", unit: "", metric: "work" },
  { id: "operations:expenses", group: "Accounts", label: "Site expenses", unit: "₹", metric: "accounts" },
  { id: "operations:issues", group: "Site Operations", label: "Open site issues", unit: "", metric: "issues" },
  { id: "operations:steel", group: "Materials", label: "Steel consumed", unit: "tonnes", metric: "steel" },
  { id: "operations:concrete", group: "Materials", label: "Concrete consumed", unit: "m³", metric: "concrete" },
] as const;

export function dashboardTotalOptions(
  db: Database,
  projectId: string,
  permittedMetricIds: readonly string[] | null,
): DashboardTotalOption[] {
  const items = workspaceTrackingItems(db, projectId);
  const allowed = new Set(items.filter((item) => permittedMetricIds === null || permittedMetricIds.includes(item.id)).map((item) => item.id));
  const groups = new Map(workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).filter((group) => !group.hidden).map((group) => [group.id, group.name]));
  const groupName = (id: string) => groups.get(id) ?? id;
  const result: DashboardTotalOption[] = fixedTotals
    .filter((item) => groups.has(item.group) && (
      item.id === "workforce:combined" ? (permittedMetricIds === null || (allowed.has("attendance") && allowed.has("labour"))) :
      item.id === "operations:work" || item.id === "operations:concrete" ? permittedMetricIds === null :
      allowed.has(item.metric)))
    .map((item) => ({ id: item.id, group: groupName(item.group), label: item.label, unit: item.unit }));

  for (const row of configuredMaterialInventory(db, projectId)) {
    const metric = materialMetricIds[row.material];
    if (!allowed.has(metric)) continue;
    result.push({
      id: `stock:${metric}:${row.unit}`,
      group: groupName("Materials"),
      label: `${defaultMetricLabel(db, projectId, metric, row.material)} available stock`,
      unit: row.unit,
    });
  }

  for (const summary of defaultMetricSummaries(db, projectId, "", "")) {
    const metricId = summary.key.split(":")[1];
    if (!allowed.has(metricId)) continue;
    const groupId = items.find((item) => item.id === metricId)?.group;
    if (!groupId) continue;
    result.push({ id: `summary:${summary.key}`, group: groupName(groupId), label: summary.label, unit: summary.unit });
  }
  for (const summary of customMetricSummaries(db, projectId, "", "")) {
    const item = items.find((entry) => entry.id === `custom:${summary.definition.id}`);
    if (!item || !allowed.has(item.id)) continue;
    result.push({ id: `summary:${summary.key}`, group: groupName(item.group), label: summary.label, unit: summary.unit });
  }
  return result;
}

export function visibleDashboardTotalIds(options: DashboardTotalOption[], saved: string[] | null) {
  const eligible = new Set(options.map((option) => option.id));
  return new Set(saved === null ? eligible : saved.filter((id) => eligible.has(id)));
}

export function demoDashboardPreferenceKey(actorId: string, projectId: string) {
  return `constat.dashboard-totals.v1:demo:${actorId}:${projectId}`;
}
