import type { Database } from "./models";
import { workspaceTrackingItems } from "./tracking-workspace";
import { isWorkItem } from "./work-sheet";

// Share the sidebar's site placement, order, visibility and view grants.
export function visibleWorkItems(db: Database, projectId: string, viewMetricIds: readonly string[] | null) {
  return workspaceTrackingItems(db, projectId).filter(item => item.group === "Daily Work" &&
    (viewMetricIds === null || viewMetricIds.includes(item.id))).flatMap(item => {
    if (!item.id.startsWith("custom:")) return [];
    const definition = db.customTrackingDefinitions.find(row =>
      row.projectId === projectId && row.id === item.id.slice(7));
    return definition?.status === "Active" && isWorkItem(definition)
      ? [{ ...item, definition }]
      : [];
  });
}
