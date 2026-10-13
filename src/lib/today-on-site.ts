import type { Database } from "./models";
import { severities } from "./operations-models";
import { workspaceTrackingItems } from "./tracking-workspace";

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
    label: "Technical attendance",
    href: "/attendance",
    collection: "attendance",
    source: "workforce",
    daily: true,
    action: "Record technical attendance",
  },
  {
    id: "labour",
    label: "Labour attendance",
    href: "/labour",
    collection: "labour",
    source: "workforce",
    daily: true,
    action: "Record labour attendance",
  },
  {
    id: "work",
    label: "Daily Work",
    href: "/work",
    collection: "workLogs",
    source: "dailyWork",
    daily: true,
    action: "Record daily work",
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
    label: "Site Accounts",
    href: "/accounts",
    collection: "accounts",
    source: "costs",
    daily: false,
    action: "Add a site account entry",
  },
] as const;

// Evidence comes from saved records, never from totals or site setup.
export function todayOnSiteItems(
  db: Database,
  projectId: string,
  date: string,
) {
  const enabled = new Set(
    workspaceTrackingItems(db, projectId).map((item) => item.id),
  );
  return entryScreens
    .filter((item) => enabled.has(item.id))
    .map((item) => ({
      ...item,
      recorded: db[item.collection].some(
        (row) => row.projectId === projectId && row.date === date,
      ),
    }));
}

// Current unresolved issues are independent of the dashboard's selected dates.
export function mostUrgentSiteIssue(db: Database, projectId: string) {
  return db.issues
    .filter(
      (issue) => issue.projectId === projectId && issue.status !== "Resolved",
    )
    .sort(
      (a, b) =>
        severities.indexOf(b.severity) - severities.indexOf(a.severity) ||
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    )[0];
}
