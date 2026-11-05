import type { Database } from "./models";
import { permittedTrackingItems } from "./tracking-access";
import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
  workspaceTrackingItems,
} from "./tracking-workspace";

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
) {
  const items = permittedTrackingItems(
    workspaceTrackingItems(db, projectId),
    metricIds,
  );
  // Earlier Daily Work records use the legacy `work` metric. Keep their
  // navigation available only to employees explicitly allowed to view them.
  if (metricIds?.includes("work")) items.push({ id: "work", label: "Earlier Daily Work records", group: "Daily Work", href: "/work" });
  return workspaceTrackingGroups(siteTrackingWorkspace(db, projectId))
    .filter((group) => !group.hidden)
    .map((group) => ({
      ...group,
      href: trackingGroupHref(group.id),
      items: items.filter((item) => item.group === group.id),
    }))
    .filter((group) => includeEmpty || group.items.length > 0);
}

// The access editor must show the same configured groups and metric placement
// as the Super Admin sidebar, including groups without any eligible items.
export function trackingAccessGroups(db: Database, projectId: string) {
  return visibleTrackingGroups(db, projectId, null, true).map((group) => ({
    id: group.id,
    name: group.name,
    items: [...group.items.map((item) => ({ id: item.id, label: item.label })),
      ...(group.id === "Daily Work" ? [{ id: "work", label: "Earlier Daily Work records" }] : [])],
  }));
}
