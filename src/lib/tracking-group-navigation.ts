import type { Database } from "./models";
import { permittedTrackingItems } from "./tracking-access";
import {
  siteTrackingWorkspace,
  trackingItems,
  workspaceTrackingGroups,
  workspaceTrackingItems,
} from "./tracking-workspace";
import { isWorkItem } from "./work-sheet";

// IDs, rather than editable names or fields, define the role of built-in metrics.
// Stores is one destination with both its inventory register and daily usage.
export const builtInMetricRoles = {
  diesel: "activity",
  machinery: "register",
  "daily-machinery-usage": "activity",
  employees: "register",
  "non-technical-employees": "register",
  attendance: "activity",
  labour: "activity",
  materials: "activity",
  inventory: "register",
  steel: "activity",
  concrete: "activity",
  cement: "activity",
  "fine-aggregate": "activity",
  "coarse-aggregate": "activity",
  stores: "register",
  work: "activity",
  "work-log": "register",
  "daily-work-notes": "activity",
  accounts: "activity",
  issues: "activity",
} as const satisfies Record<(typeof trackingItems)[number]["id"], "register" | "activity">;

export function trackingMetricRole(db: Database, projectId: string, metricId: string) {
  if (metricId.startsWith("custom:")) {
    const definition = db.customTrackingDefinitions.find(row => row.projectId === projectId && row.id === metricId.slice(7));
    return definition && isWorkItem(definition) ? "activity" : definition?.metricRole ?? "activity";
  }
  return builtInMetricRoles[metricId as keyof typeof builtInMetricRoles] ?? "activity";
}

export function trackingMetricRoleLabel(db: Database, projectId: string, metricId: string) {
  // Work Sheet opens dated work entries while its configuration still manages the item list.
  return metricId !== "work-log" && trackingMetricRole(db, projectId, metricId) === "register" ? "List" : "Activity";
}

// Stores combines its Inventory register and Daily usage in one existing page.
export function hasActivitySummary(db: Database, projectId: string, metricId: string) {
  return metricId === "stores" || trackingMetricRole(db, projectId, metricId) === "activity";
}

export function registersFirst<T extends { id: string }>(db: Database, projectId: string, items: T[]) {
  return items.toSorted((a, b) =>
    Number(trackingMetricRole(db, projectId, a.id) === "activity") -
    Number(trackingMetricRole(db, projectId, b.id) === "activity"));
}

export function trackingGroupHref(id: string) {
  return id === "Daily Work"
    ? "/work-activities"
    : `/tracking-groups/${encodeURIComponent(id)}`;
}

export function trackingGroupIdFromPath(path: string) {
  if (path === "/work-activities" || path === "/work-activities/new")
    return "Daily Work";
  const prefix = "/tracking-groups/";
  if (!path.startsWith(prefix)) return "";
  const segment = path.slice(prefix.length);
  if (!segment || segment.includes("/")) return "";
  try {
    return decodeURIComponent(segment);
  } catch {
    return "";
  }
}

// The sidebar and group pages share the same site visibility and employee grants.
export function visibleTrackingGroups(
  db: Database,
  projectId: string,
  metricIds: readonly string[] | null,
  includeEmpty: boolean,
  options: { includeDailyWorkCustomMetrics?: boolean } = {},
) {
  const hasWorkItemGrant = metricIds?.some(id => id.startsWith("custom:") &&
    db.customTrackingDefinitions.some(definition => definition.projectId === projectId &&
      definition.id === id.slice(7) && isWorkItem(definition))) ?? false;
  const allowedIds = metricIds === null ? null : [
    ...metricIds,
    ...(metricIds.includes("store-items") && !metricIds.includes("stores") ? ["stores"] : []),
    ...(hasWorkItemGrant && !metricIds.includes("work-log") ? ["work-log"] : []),
  ];
  const items = permittedTrackingItems(
    workspaceTrackingItems(db, projectId),
    allowedIds,
  );
  return workspaceTrackingGroups(siteTrackingWorkspace(db, projectId))
    .filter((group) => !group.hidden)
    .map((group) => ({
      ...group,
      href: trackingGroupHref(group.id),
      items: registersFirst(db, projectId, items.filter((item) => item.group === group.id &&
        !(group.id === "Daily Work" && item.id.startsWith("custom:") && !options.includeDailyWorkCustomMetrics))),
    }))
    .filter((group) => includeEmpty || group.items.length > 0);
}

// The access editor must show the same configured groups and metric placement
// as the Super Admin sidebar, including groups without any eligible items.
// Earlier records stay editable separately so they cannot inflate the current
// Work Log selection count or imply access to today's Work Sheet entries.
export function trackingAccessGroups(db: Database, projectId: string) {
  const workItems = workspaceTrackingItems(db, projectId).filter(item => item.group === "Daily Work" &&
    item.id.startsWith("custom:"));
  const groups = visibleTrackingGroups(db, projectId, null, true).map((group) => ({
    id: group.id,
    name: group.name,
    items: [...group.items.flatMap((item) => item.id === "stores"
      ? [{ id: "store-items", label: "Stores inventory" }, { id: "stores", label: "Daily store usage" }]
      : [{ id: item.id, label: item.label }]),
      ...(group.id === "Daily Work" ? [
        ...workItems.map(item => ({ id: item.id, label: item.label })),
      ] : [])],
  }));
  return groups.some(group => group.id === "Daily Work") ? [...groups, {
    id: "earlier:work",
    name: "Earlier records",
    description: "Access to the earlier Daily Work register. Work Sheet, Work Diary and current work items use their own permissions above.",
    items: [{ id: "work", label: "Earlier Daily Work records" }],
  }] : groups;
}
