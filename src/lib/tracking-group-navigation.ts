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
  return workspaceTrackingGroups(siteTrackingWorkspace(db, projectId))
    .filter((group) => !group.hidden)
    .map((group) => ({
      ...group,
      href: trackingGroupHref(group.id),
      items: items.filter((item) => item.group === group.id),
    }))
    .filter((group) => includeEmpty || group.items.length > 0);
}
