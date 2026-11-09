import type { Database } from "./models";
import { visibleTrackingGroups } from "./tracking-group-navigation";
import { isWorkItem } from "./work-sheet";

// Share the sidebar's site placement, order, visibility and view grants.
export function visibleWorkItems(db: Database, projectId: string, viewMetricIds: readonly string[] | null) {
  const group = visibleTrackingGroups(db, projectId, viewMetricIds, false)
    .find(item => item.id === "Daily Work");
  return (group?.items ?? []).flatMap(item => {
    if (!item.id.startsWith("custom:")) return [];
    const definition = db.customTrackingDefinitions.find(row =>
      row.projectId === projectId && row.id === item.id.slice(7));
    return definition?.status === "Active" && isWorkItem(definition)
      ? [{ ...item, definition }]
      : [];
  });
}
