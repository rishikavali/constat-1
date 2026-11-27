import { expireCachedSiteAccess, renewalState } from "./site-renewal";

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
