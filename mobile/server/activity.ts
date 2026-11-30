import { dailyReportActivity } from "@/lib/daily-report";
import { defaultMetricLabel } from "@/lib/default-tracking";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { expandWorkSheetGrant } from "@/lib/whole-work-sheet-access";
import { entryWindowLocked } from "@/lib/entry-edit-window";
import { readPermittedDailySite } from "@/lib/supabase/on-site";
import { permittedTrackingItems } from "@/lib/tracking-access";
import { workspaceTrackingItems } from "@/lib/tracking-workspace";
import type { DailyActivity } from "../shared/contracts";
import { machineChoices } from "./machine-choices";
import { diaryPreview } from "./journal";
import { writable, type Client, type SiteContext } from "./workspace";

export async function dailyActivity(client: Client, context: SiteContext, day: string): Promise<DailyActivity> {
  const siteId = context.site.id;
  const source = await readPermittedDailySite(client, {
    siteId, companyId: context.companyId, viewIds: context.viewIds, trackingWorkspace: context.trackingWorkspace,
  }, day);
  const report = dailyReportActivity(source.db, siteId, day, source.viewIds, source.fleetNames);
  const activity: DailyActivity = {};
  const unlocked = context.editIds === null || !entryWindowLocked({ date: day }, Date.now());
  const canRecord = (id: string) => unlocked && writable(context, id);
  if (report.canViewAttendance || report.canViewLabour) {
    activity.workforce = {
      attendance: report.canViewAttendance ? report.attendance : undefined,
      labour: report.canViewLabour ? report.labour : undefined,
      attendanceWritable: report.canViewAttendance && canRecord("attendance"),
    };
  }
  if (report.canViewWork) {
    activity.work = report.workItems.flatMap(item => item.totals.map(total => ({
      id: item.id + ":" + total.unit, itemId: item.id, label: item.label, quantity: total.quantity, unit: total.unit,
    })));
    const editIds = expandWorkSheetGrant(context.editIds, source.db, siteId, context.viewIds?.includes("work-sheet-all"));
    activity.workWritable = unlocked && !context.site.readOnly &&
      visibleWorkItems(source.db, siteId, source.viewIds).some(item => editIds === null || editIds.includes(item.id));
  }
  if (report.canViewMachinery) {
    const needsPickerNames = report.machinery.length > 0 && context.viewIds !== null && !context.viewIds.includes("machinery");
    const references = needsPickerNames ? await machineChoices(client, context, "daily-machinery-usage") : [];
    const fleet = new Map(references.map(machine => [machine.id, machine]));
    activity.machinery = {
      label: defaultMetricLabel(source.db, siteId, "daily-machinery-usage"),
      recorded: report.hasMachinerySheet, writable: canRecord("daily-machinery-usage"),
      rows: report.machinery.map(({ id, machineId, name, type, quantity, unit }) => ({
        id, name: fleet.get(machineId)?.name ?? name, type: fleet.get(machineId)?.type || type, quantity, unit,
      })),
    };
  }
  if (report.canViewDiary) {
    activity.diary = report.diary ? diaryPreview(report.diary) : null;
    activity.diaryWritable = canRecord("daily-work-notes");
  }
  const quick = new Set(["accounts", "steel", "cement", "fine-aggregate", "coarse-aggregate", "stores", "issues"]);
  const links = permittedTrackingItems(workspaceTrackingItems(source.db, siteId), source.viewIds)
    .filter(item => quick.has(item.id)).map(item => ({ id: item.id, label: item.label }));
  if (links.length) activity.recordingLinks = links;
  return activity;
}
