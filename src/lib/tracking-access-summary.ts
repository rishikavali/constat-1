import { expireCachedSiteAccess, renewalState } from "./site-renewal";

type AccessGroup = {
  id: string;
  name: string;
  items: { id: string; label: string }[];
};

export type CurrentAccessLevel = "edit" | "view" | "none";

export type CurrentSiteAccess = "writable" | "readOnly" | "unavailable";

export function canChangeTrackingAccess(siteAccess: CurrentSiteAccess | "loading" | "error", readOnly: boolean) {
  return !readOnly && siteAccess === "writable";
}

// Match the authenticated site gate's access result for the selected site.
export function currentSiteAccess(value: unknown, projectId: string): CurrentSiteAccess {
  const access = expireCachedSiteAccess(renewalState(value, projectId)).access;
  if (access === "covered" || access === "legacy") return "writable";
  if (access === "completed" || access === "history") return "readOnly";
  if (access === "uncovered" || access === "expired") return "unavailable";
  throw new Error("Site access could not be checked.");
}

export function currentTrackingAccess(
  groups: AccessGroup[],
  saved: { viewIds: readonly string[]; editIds: readonly string[] },
  readOnly: boolean,
) {
  const visible = new Set(saved.viewIds);
  const editable = new Set(saved.editIds);
  const seen = new Set<string>();
  const counts = { edit: 0, view: 0, none: 0 };
  const listedGroups = groups.map((group) => ({
    id: group.id,
    name: group.name,
    items: group.items.flatMap((item) => {
      if (seen.has(item.id)) return [];
      seen.add(item.id);
      const level: CurrentAccessLevel = !visible.has(item.id)
        ? "none"
        : editable.has(item.id) && !readOnly ? "edit" : "view";
      counts[level] += 1;
      return [{ ...item, level }];
    }),
  })).filter((group) => group.items.length);
  const retainedCount = new Set([...saved.viewIds, ...saved.editIds].filter(id => !seen.has(id))).size;
  return { groups: listedGroups, counts, retainedCount };
}
