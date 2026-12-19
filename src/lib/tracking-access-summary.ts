import type { Database } from "./models";
import { expireCachedSiteAccess, renewalState, type SiteRenewalState } from "./site-renewal";
import type { AccessSelection } from "./tracking-access-selection";
import { sidebarTrackingGroups } from "./tracking-group-navigation";
import { expandWorkSheetGrant, WHOLE_WORK_SHEET } from "./whole-work-sheet-access";

export type CurrentSiteAccess = "writable" | "readOnly" | "unavailable";

export function registerAccessCounts(db: Database, projectId: string, { viewIds, editIds }: AccessSelection, siteAccess: CurrentSiteAccess) {
  if (siteAccess === "unavailable") return { editable: 0, viewOnly: 0 };

  // Match the sidebar's site configuration and combined destinations. An editable
  // member of a visible register counts that register once, even with mixed grants.
  const registers = (ids: readonly string[]) => new Set(
    sidebarTrackingGroups(db, projectId, ids, false).flatMap(group => group.items.map(item => item.id)),
  );
  const view = expandWorkSheetGrant(viewIds, db, projectId) ?? [];
  const edit = expandWorkSheetGrant(editIds, db, projectId, viewIds.includes(WHOLE_WORK_SHEET)) ?? [];
  const editable = siteAccess === "writable" ? registers(edit.filter(id => view.includes(id))).size : 0;
  return { editable, viewOnly: registers(view).size - editable };
}

export function canChangeTrackingAccess(siteAccess: CurrentSiteAccess | "loading" | "error", readOnly: boolean) {
  return !readOnly && siteAccess === "writable";
}

// Match the authenticated site gate's access result for the selected site.
export function currentSiteAccess(value: unknown, projectId: string): CurrentSiteAccess {
  const access = siteAccessFromState(renewalState(value, projectId));
  if (!access) throw new Error("Site access could not be checked.");
  return access;
}

export function siteAccessFromState(state: SiteRenewalState): CurrentSiteAccess | undefined {
  const access = expireCachedSiteAccess(state).access;
  if (access === "covered" || access === "legacy") return "writable";
  if (access === "completed" || access === "history") return "readOnly";
  if (access === "uncovered" || access === "expired") return "unavailable";
}
