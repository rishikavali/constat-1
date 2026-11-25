import { dailyReportActivity } from "@/lib/daily-report";
import { entryWindowLocked } from "@/lib/entry-edit-window";
import { readDailySite } from "@/lib/supabase/on-site";
import { permittedTrackingItems } from "@/lib/tracking-access";
import { workspaceTrackingItems } from "@/lib/tracking-workspace";
import type { DailyActivity } from "../shared/contracts";
import { ApiError } from "./errors";
import { machineChoices } from "./machine-choices";
import { writable, type Client, type SiteContext } from "./workspace";

export async function dailyActivity(client: Client, userId: string, context: SiteContext, day: string): Promise<DailyActivity> {
  const siteId = context.site.id;
  const source = await readDailySite(client, userId, siteId, day, false);
  if (!source) throw new ApiError(403, "On site is unavailable for this site.");
  const report = dailyReportActivity(source.db, siteId, day, source.viewIds, source.fleetNames);
  const activity: DailyActivity = {};
  if (report.canViewAttendance || report.canViewLabour) {
    activity.workforce = {
      attendance: report.canViewAttendance ? report.attendance : undefined,
      labour: report.canViewLabour ? report.labour : undefined,
      attendanceWritable: report.canViewAttendance && writable(context, "attendance") &&
        (context.editIds === null || !entryWindowLocked({ date: day }, Date.now())),
    };
  }
  if (report.canViewWork) activity.work = report.workItems.flatMap(item =>
    item.totals.map(total => ({ id: item.id + ":" + total.unit, label: item.label, quantity: total.quantity, unit: total.unit })));
  if (report.canViewMachinery) {
    const needsPickerNames = report.machinery.length > 0 && context.viewIds !== null && !context.viewIds.includes("machinery");
    const references = needsPickerNames ? await machineChoices(client, context, "daily-machinery-usage") : [];
    const fleet = new Map(references.map(machine => [machine.id, machine]));
    activity.machinery = {
      recorded: report.hasMachinerySheet,
      rows: report.machinery.map(({ id, machineId, name, type, quantity, unit }) => ({
        id, name: fleet.get(machineId)?.name ?? name, type: fleet.get(machineId)?.type || type, quantity, unit,
      })),
    };
  }
  if (report.canViewDiary) activity.diary = report.diary ? {
    works: report.diary.works ?? "",
    remarks: report.diary.remarks ?? "",
    photoCount: report.diary.photos.length,
  } : null;
  const quick = new Set(["accounts", "steel", "cement", "fine-aggregate", "coarse-aggregate", "stores", "issues"]);
  const links = permittedTrackingItems(workspaceTrackingItems(source.db, siteId), context.viewIds)
    .filter(item => quick.has(item.id)).map(item => ({ id: item.id, label: item.label }));
  if (links.length) activity.recordingLinks = links;
  return activity;
}
