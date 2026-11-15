import type { Collection } from "./models";
import { defaultMetricForRecord } from "./default-tracking";
import { trackingItems } from "./tracking-workspace";

type Assignment = {
  project_id: string;
  profile_id: string;
  organization_id: string;
  status: string;
  tracking_metric_ids?: string[];
  tracking_view_metric_ids?: string[];
};
export function employeeMetricIds(
  assignments: Assignment[],
  companyId: string,
  projectId: string,
  profileId: string,
) {
  return (
    assignments.find(
      (row) =>
        row.organization_id === companyId &&
        row.project_id === projectId &&
        row.profile_id === profileId &&
        row.status === "active",
    )?.tracking_metric_ids ?? []
  );
}
export function employeeViewMetricIds(assignments: Assignment[], companyId: string, projectId: string, profileId: string) {
  const row = assignments.find(item => item.organization_id === companyId && item.project_id === projectId && item.profile_id === profileId && item.status === "active");
  return row?.tracking_view_metric_ids ?? row?.tracking_metric_ids ?? [];
}
export function permittedTrackingItems<T extends { id: string }>(
  items: T[],
  metricIds: readonly string[] | null,
) {
  return metricIds === null
    ? items
    : items.filter((item) => metricIds.includes(item.id));
}
export function toggleTrackingGroup(
  selected: string[],
  currentMetricIds: string[],
  checked: boolean,
) {
  return checked
    ? [...new Set([...selected, ...currentMetricIds])]
    : selected.filter((id) => !currentMetricIds.includes(id));
}
export function pathTrackingMetric(path: string) {
  if (path.startsWith("/custom-tracking/"))
    return `custom:${decodeURIComponent(path.slice(17))}`;
  return (
    trackingItems.find(
      (item) =>
        item.href === (path === "/accounts/history" ? "/accounts" : path),
    )?.id ?? null
  );
}

export function recordTrackingMetric(
  collection: Collection,
  record: Record<string, unknown>,
) {
  if (collection === "customTrackingEntries")
    return `custom:${record.definitionId}`;
  if (collection === "customTrackingDefinitions")
    return `custom:${record.id}`;
  if (collection === "workItemRateEvents")
    return `custom:${record.definitionId}`;
  if (collection === "defaultTrackingEntries") return String(record.metricId);
  if (collection === "accounts" || collection === "accountCategories")
    return "accounts";
  if (collection === "storeItems") return "store-items";
  if (collection === "workActivities") return "work";
  if (collection === "concrete") return "concrete";
  return defaultMetricForRecord(collection, record);
}
