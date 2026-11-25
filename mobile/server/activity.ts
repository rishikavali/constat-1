import { dailyReportActivity } from "@/lib/daily-report";
import { entryWindowLocked } from "@/lib/entry-edit-window";
import { readDailySite } from "@/lib/supabase/on-site";
import type { DailyActivity } from "../shared/contracts";
import { ApiError } from "./errors";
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
  if (report.canViewMachinery) activity.machinery = {
    recorded: report.hasMachinerySheet,
    rows: report.machinery.map(({ id, name, type, quantity, unit }) => ({ id, name, type, quantity, unit })),
  };
  if (report.canViewDiary) activity.diary = report.diary ? {
    works: report.diary.works ?? "",
    remarks: report.diary.remarks ?? "",
    photoCount: report.diary.photos.length,
  } : null;
  return activity;
}
