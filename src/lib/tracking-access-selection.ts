import type { TrackingAccessItem } from "./tracking-group-navigation";

export type AccessChoice = "none" | "view" | "edit";
export type AccessSelection = { viewIds: readonly string[]; editIds: readonly string[] };

export function selectedAccess(ids: readonly string[], selection: AccessSelection): AccessChoice | "custom" {
  const levels = new Set(ids.map(id => !selection.viewIds.includes(id) ? "none"
    : selection.editIds.includes(id) ? "edit" : "view"));
  return levels.size > 1 ? "custom" : levels.values().next().value ?? "none";
}

export function accessItemIds(item: TrackingAccessItem) {
  return [...new Set(item.members.map(member => member.id))];
}

/** Change only the selected row's currently configured IDs. Hidden, historical
 * and other-site permissions are preserved; future items receive no grant. */
export function changeSelectedAccess(selection: AccessSelection, ids: readonly string[], level: AccessChoice) {
  const targets = new Set(ids);
  return {
    viewIds: [...new Set([...selection.viewIds.filter(id => !targets.has(id)), ...(level === "none" ? [] : targets)])],
    editIds: [...new Set([...selection.editIds.filter(id => !targets.has(id)), ...(level === "edit" ? targets : [])])],
  };
}
