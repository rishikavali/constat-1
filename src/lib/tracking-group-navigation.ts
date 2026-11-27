import type { Database } from "./models";
import { permittedTrackingItems } from "./tracking-access";
import {
  siteTrackingWorkspace,
  trackingItems,
  workspaceTrackingGroups,
  workspaceTrackingItems,
} from "./tracking-workspace";
import { isWorkItem } from "./work-sheet";
import { employeeRegisters } from "./employee-register";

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
  const workIds = new Set(db.customTrackingDefinitions.filter(definition => definition.projectId === projectId && isWorkItem(definition))
    .map(definition => `custom:${definition.id}`));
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
        !(group.id === "Daily Work" && workIds.has(item.id) && !options.includeDailyWorkCustomMetrics))),
    }))
    .filter((group) => includeEmpty || group.items.length > 0);
}

// Share page names and combined destinations between the sidebar and access
// editor. Member IDs remain separate grants; this does not grant navigation.
export function sidebarTrackingGroups(db: Database, projectId: string, metricIds: readonly string[] | null, includeEmpty: boolean) {
  const groups = visibleTrackingGroups(db, projectId, metricIds, includeEmpty);
  const isEmployee = (item: { id: string }) => employeeRegisters.some(register => register.id === item.id);
  const employeeGroups = groups.filter(group => group.items.some(isEmployee));
  const primary = (employeeGroups.find(group => group.id === "Attendance") ?? employeeGroups[0])?.items.find(isEmployee);
  const employees = employeeGroups.flatMap(group => group.items.filter(isEmployee));
  return groups.map(group => ({ ...group, items: group.items.flatMap(item => {
    if (isEmployee(item)) return item === primary ? [{ ...item, id: "employees", label: "Employees", href: "/employees",
      members: employees.map(({ id, label }) => ({ id, label })) }] : [];
    const label = item.href === "/machinery" && item.label === "Machinery" ? "Machines" : item.label;
    return [{ ...item, label, members: [{ id: item.id, label }] }];
  }) }));
}

export type TrackingAccessItem = { id: string; label: string; members: { id: string; label: string }[] };
export type TrackingAccessGroup = { id: string; name: string; items: TrackingAccessItem[] };

export function trackingAccessGroups(db: Database, projectId: string): TrackingAccessGroup[] {
  const workItems = workspaceTrackingItems(db, projectId).filter(item => item.group === "Daily Work" &&
    item.id.startsWith("custom:") && db.customTrackingDefinitions.some(definition => definition.projectId === projectId &&
      item.id === `custom:${definition.id}` && isWorkItem(definition)));
  return sidebarTrackingGroups(db, projectId, null, true).map(group => ({
    id: group.id, name: group.name,
    items: group.items.map(item => ({ id: item.id, label: item.label,
      members: item.id === "stores" ? [{ id: "store-items", label: "Inventory" }, { id: "stores", label: "Daily usage" }]
        : item.id === "work-log" && workItems.length ? [{ id: "work-log", label: `${item.label} overview` },
          ...workItems.map(({ id, label }) => ({ id, label }))] : item.members,
    })),
  }));
}
