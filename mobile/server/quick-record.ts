import { isCustomMaterial } from "@/lib/custom-material";
import { isWorkItem } from "@/lib/work-sheet";
import { visibleWorkItems } from "@/lib/work-item-selection";
import type { QuickRecordChoices } from "../shared/contracts";
import { isMaterialMetric, recordingScopeFromTracking } from "./recording-data";
import { hasMaterialMovement } from "./recording-fields";
import { recordingNotice } from "./recording-write";
import { readTracking, type Client, type SiteContext } from "./workspace";

export async function quickRecord(client: Client, context: SiteContext, date: string): Promise<QuickRecordChoices> {
  if (context.site.readOnly || context.editIds?.length === 0) return { actions: [], materials: [] };
  const tracking = await readTracking(client, context);
  const { items, db, access } = tracking;
  const allowed = (id: string) => !recordingNotice(access, id, date);
  const names = new Map(items.map(item => [item.id, item.label]));
  const actions: QuickRecordChoices["actions"] = [
    { id: "attendance", label: "Attendance" },
    { id: "work-log", label: "Work Sheet" },
    { id: "accounts", label: "Daily Expenses" },
    { id: "daily-machinery-usage", label: "Machinery Usage" },
    { id: "diesel", label: "Diesel Log" },
    { id: "issues", label: "Site Issues" },
    { id: "daily-work-notes", label: "Work Diary" },
    { id: "stores", label: "Stores usage" },
    { id: "labour", label: "Labour Count" },
    ...items.flatMap(item => {
      if (!item.id.startsWith("custom:")) return [];
      const definition = db.customTrackingDefinitions.find(row => row.id === item.id.slice(7));
      return definition?.status === "Active" && definition.metricRole !== "register" &&
        !isWorkItem(definition) && !isCustomMaterial(db, definition) ? [{ id: item.id, label: item.label }] : [];
    }),
  ];
  return {
    actions: actions.filter(action => action.id === "work-log"
      ? visibleWorkItems(db, context.site.id, access.viewIds).some(item => allowed(item.id))
      : names.has(action.id) && allowed(action.id)).map(action => ({ ...action, label: names.get(action.id) ?? action.label })),
    materials: items.flatMap(item => {
      if (!allowed(item.id)) return [];
      const definition = item.id.startsWith("custom:") ? db.customTrackingDefinitions.find(row => row.id === item.id.slice(7)) : undefined;
      if (!isMaterialMetric(item.id) && (!definition || definition.status === "Inactive" ||
        definition.metricRole === "register" || !isCustomMaterial(db, definition))) return [];
      const scope = recordingScopeFromTracking(tracking, item.id);
      return hasMaterialMovement(scope) ? [{ id: item.id, label: item.label }] : [];
    }),
  };
}
