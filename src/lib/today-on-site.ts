import { projectVersionedEntries } from "./versioned-tracking";
import type { Database } from "./models";
import { severities } from "./operations-models";
import { workspaceTrackingItems, siteTrackingWorkspace } from "./tracking-workspace";
import { defaultMetricLabel, materialMetricIds, type DefaultMetricId } from "./default-tracking";
import { labourRegisterLabel } from "./register-links";

export type TodaySource =
  | "workforce"
  | "dailyWork"
  | "costs"
  | "materials"
  | "customTracking"
  | "issues";
export type TodayLoadStatus = "ready" | "loading" | "error";
export type TodayLoadStates = Record<TodaySource, TodayLoadStatus>;
const entryScreens = [
  {
    id: "attendance",
    label: "Daily Attendance",
    href: "/attendance",
    collection: "attendance",
    source: "workforce",
    daily: true,
    action: "Record daily attendance",
  },
  {
    id: "labour",
    label: labourRegisterLabel,
    href: "/labour",
    collection: "labour",
    source: "workforce",
    daily: true,
    action: "Record labour count",
  },
  {
    id: "work",
    label: "Work Log",
    href: "/work-activities",
    collection: "workLogs",
    source: "customTracking",
    daily: true,
    action: "Record work activity",
  },
  {
    id: "diesel",
    label: "Diesel",
    href: "/diesel",
    collection: "diesel",
    source: "costs",
    daily: false,
    action: "Add a diesel entry",
  },
  {
    id: "materials",
    label: "Materials",
    href: "/materials",
    collection: "transactions",
    source: "materials",
    daily: false,
    action: "Add a material entry",
  },
  {
    id: "accounts",
    label: "Daily Expenses",
    href: "/accounts",
    collection: "accounts",
    source: "costs",
    daily: false,
    action: "Add an expense",
  },
] as const;

// Evidence comes from saved records, never from totals or site setup.
export function todayOnSiteItems(
  db: Database,
  projectId: string,
  date: string,
) {
  db=projectVersionedEntries(db);
  const visible = workspaceTrackingItems(db, projectId);
  const workActivities = visible.filter(item => item.group === "Daily Work" && item.id.startsWith("custom:") &&
    db.customTrackingDefinitions.some(definition => `custom:${definition.id}` === item.id && definition.status === "Active"));
  const enabled = new Set(
    visible.map((item) => item.id),
  );
  return entryScreens
    .filter((item) =>
      item.id === "work" ? workActivities.length > 0 : item.id === "materials"
        ? ["steel", "cement", "fine-aggregate", "coarse-aggregate"].some((id) =>
            enabled.has(id),
          )
        : enabled.has(item.id),
    )
    .map((item) => ({
      ...item,
      ...(item.id === "work" ? { label: siteTrackingWorkspace(db, projectId).defaultGroupOverrides?.find(group => group.id === "Daily Work")?.name ?? "Work Log" } : {}),
      ...(item.id!=="materials" && item.id!=="work"?{label:defaultMetricLabel(db,projectId,item.id as DefaultMetricId,item.label),action:siteTrackingWorkspace(db,projectId).defaultMetricOverrides?.some(row=>row.id===item.id)?`Record ${defaultMetricLabel(db,projectId,item.id as DefaultMetricId)}`:item.action}:{}),
      ...(item.id === "materials"
        ? {
            href: workspaceTrackingItems(db, projectId).find((row) =>
              [
                "steel",
                "cement",
                "fine-aggregate",
                "coarse-aggregate",
              ].includes(row.id),
            )!.href,
          }
        : {}),
      recorded: item.id === "work" ? db.customTrackingEntries.some(row => row.projectId === projectId && row.date === date && workActivities.some(activity => activity.id === `custom:${row.definitionId}`)) : db.defaultTrackingEntries.some(row=>row.projectId===projectId&&row.date===date&&(item.id==="materials" ? ["steel","cement","fine-aggregate","coarse-aggregate"].includes(row.metricId)&&enabled.has(row.metricId) : item.id===row.metricId)) || db[item.collection].some(
        (row) =>
          row.projectId === projectId &&
          row.date === date &&
          (item.id !== "accounts" ||
            !("type" in row) ||
            row.type === "Expense") &&
          (item.id !== "materials" ||
            !("material" in row) ||
            workspaceTrackingItems(db, projectId).some(
              (metric) => metric.id === materialMetricIds[row.material],
            )),
      ),
    }));
}

// Current unresolved issues are independent of the dashboard's selected dates.
export function mostUrgentSiteIssue(db: Database, projectId: string) {
  db=projectVersionedEntries(db);
  return db.issues
    .filter(
      (issue) => issue.projectId === projectId && issue.status !== "Resolved",
    )
    .sort(
      (a, b) =>
        severities.indexOf(b.severity as typeof severities[number]) - severities.indexOf(a.severity as typeof severities[number]) ||
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    )[0];
}
