import type { Database } from "./models";
import { siteMaterials } from "./custom-material";
import { siteMachineRecords } from "./machine-register";
import { linkedActivitySourceLists } from "./linked-metric";
import { hasActivitySummary } from "./tracking-group-navigation";
import { siteTrackingWorkspace, siteUsesLegacyMaterials, workspaceTrackingGroups, workspaceTrackingItems } from "./tracking-workspace";
import { visibleWorkItems } from "./work-item-selection";
import { expandWorkSheetGrant, WHOLE_WORK_SHEET } from "./whole-work-sheet-access";

type TrackingGrant = { viewIds: readonly string[]; editIds: readonly string[] };

export function siteSetupProgress(db: Database, projectId: string, employeeGrants: TrackingGrant[]) {
  const enabled = new Set(workspaceTrackingItems(db, projectId).map(item => item.id));
  const workItems = enabled.has("work-log") ? visibleWorkItems(db, projectId, null) : [];
  const linkedLists = linkedActivitySourceLists(db, projectId);
  const recordable = new Set([...enabled].filter(id => {
    if (!hasActivitySummary(db, projectId, id)) return false;
    if (!id.startsWith("custom:")) return true;
    return db.customTrackingDefinitions.some(definition =>
      definition.projectId === projectId && definition.id === id.slice(7) && definition.status === "Active");
  }));
  const itemLists = [
    {
      needed: !siteUsesLegacyMaterials(db, projectId) &&
        workspaceTrackingGroups(siteTrackingWorkspace(db, projectId)).some(group => group.id === "Materials" && !group.hidden),
      ready: siteMaterials(db, projectId, null).length > 0,
      label: "Materials",
      href: "/tracking-groups/Materials",
    },
    {
      needed: enabled.has("daily-machinery-usage") || enabled.has("diesel"),
      ready: [...siteMachineRecords(db, projectId, null).values()].some(machine => machine.values.status === "Active"),
      label: "Machines",
      href: "/machinery",
    },
    {
      needed: enabled.has("work-log"),
      ready: workItems.length > 0,
      label: "Work items",
      href: "/work-log?tab=items",
    },
    {
      needed: enabled.has("stores"),
      ready: db.storeItems.some(item => item.projectId === projectId && item.status === "Active"),
      label: "Stores inventory",
      href: "/stores?tab=items",
    },
  ].filter(list => list.needed);

  const employeesReady = employeeGrants.some(({ viewIds, editIds }) => {
    const view = expandWorkSheetGrant(viewIds, db, projectId);
    const edit = expandWorkSheetGrant(editIds, db, projectId, viewIds.includes(WHOLE_WORK_SHEET));
    return edit?.some(id => view?.includes(id) && recordable.has(id) &&
      (linkedLists[id] ?? []).every(source => view.includes(source.id)));
  });
  const hasSiteRow = (records: readonly { projectId: string }[]) => records.some(row => row.projectId === projectId);
  const referenceIds = new Set(db.customTrackingDefinitions.filter(definition =>
    definition.projectId === projectId && definition.metricRole === "register").map(definition => definition.id));
  const firstEntrySaved = [
    db.attendance, db.labour, db.diesel, db.transactions, db.concrete, db.storeUsage,
    db.workLogs, db.accounts, db.issues,
  ].some(hasSiteRow) || db.defaultTrackingEntries.some(entry => entry.projectId === projectId &&
    (entry.metricId === "work-log" || hasActivitySummary(db, projectId, entry.metricId))) ||
    db.customTrackingEntries.some(entry =>
    entry.projectId === projectId && !entry.archivedAt && !referenceIds.has(entry.definitionId));
  return {
    employeesReady,
    trackingConfigured: hasSiteRow(db.trackingWorkspaces),
    itemLists,
    missingLists: itemLists.filter(list => !list.ready),
    firstEntrySaved,
  };
}
