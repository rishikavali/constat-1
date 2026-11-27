import type { Database } from "./models";
import { isWorkItem } from "./work-sheet";

// A dedicated grant distinguishes an explicit whole-sheet choice from legacy per-item grants.
export const WHOLE_WORK_SHEET = "work-sheet-all";

export function workSheetDefinitions(db: Database, projectId: string) {
  return db.customTrackingDefinitions.filter(definition => definition.projectId === projectId && isWorkItem(definition));
}

export function expandWorkSheetGrant(
  ids: readonly string[] | null,
  db: Database,
  projectId: string,
  useWholeGrant = ids?.includes(WHOLE_WORK_SHEET) ?? false,
) {
  if (!ids || !useWholeGrant) return ids;
  const workIds = new Set(["work-log", ...workSheetDefinitions(db, projectId).map(definition => `custom:${definition.id}`)]);
  return [
    ...ids.filter(id => id !== WHOLE_WORK_SHEET && !workIds.has(id)),
    ...(ids.includes(WHOLE_WORK_SHEET) ? workIds : []),
  ];
}
