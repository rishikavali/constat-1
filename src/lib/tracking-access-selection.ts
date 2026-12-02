import type { TrackingAccessItem } from "./tracking-group-navigation";
import { WHOLE_WORK_SHEET } from "./whole-work-sheet-access";

export type AccessChoice = "none" | "view" | "edit";
export type AccessLevel = AccessChoice | "mixed";
export type AccessSelection = { viewIds: readonly string[]; editIds: readonly string[] };

export function selectedAccess(ids: readonly string[], selection: AccessSelection): AccessLevel {
  const levels = new Set(ids.map(id => !selection.viewIds.includes(id) ? "none"
    : selection.editIds.includes(id) ? "edit" : "view"));
  return levels.size > 1 ? "mixed" : levels.values().next().value ?? "none";
}

export function nextAccessChoice(level: AccessLevel): AccessChoice {
  if (level === "edit") return "none";
  return level === "view" ? "edit" : "view";
}

export function accessItemIds(item: TrackingAccessItem) {
  return [...new Set(item.members.map(member => member.id))];
}

export function selectedItemAccess(item: TrackingAccessItem, selection: AccessSelection) {
  const whole = item.id === "work-log" && selection.viewIds.includes(WHOLE_WORK_SHEET);
  return selectedAccess(whole ? [WHOLE_WORK_SHEET] : accessItemIds(item), selection);
}

/** Set the selected IDs while preserving other grants. */
export function changeSelectedAccess(selection: AccessSelection, ids: readonly string[], level: AccessChoice) {
  const targets = new Set(ids);
  return {
    viewIds: [...new Set([...selection.viewIds.filter(id => !targets.has(id)), ...(level === "none" ? [] : targets)])],
    editIds: [...new Set([...selection.editIds.filter(id => !targets.has(id)), ...(level === "edit" ? targets : [])])],
  };
}

export function changeWorkSheetAccess(selection: AccessSelection, legacyIds: readonly string[], level: AccessChoice) {
  return changeSelectedAccess(changeSelectedAccess(selection, legacyIds, "none"), [WHOLE_WORK_SHEET], level);
}
