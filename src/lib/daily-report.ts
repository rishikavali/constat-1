import type { Database } from "./models";
import { permittedTrackingItems } from "./tracking-access";
import { workspaceTrackingItems } from "./tracking-workspace";
import { visibleWorkItems } from "./work-item-selection";
import { workItemTotals } from "./work-sheet";

export function dailyReport(db: Database, projectId: string, date: string, viewMetricIds: readonly string[] | null) {
  const allowed = new Set(permittedTrackingItems(workspaceTrackingItems(db, projectId), viewMetricIds).map(item => item.id));
  const attendance = allowed.has("attendance")
    ? db.attendance.filter(row => row.projectId === projectId && row.date === date)
    : null;
  const labour = allowed.has("labour")
    ? db.labour.filter(row => row.projectId === projectId && row.date === date)
    : null;
  const visibleItems = visibleWorkItems(db, projectId, viewMetricIds);
  const workItems = visibleItems.flatMap(item => {
    const totals = workItemTotals(item.definition, db.customTrackingEntries, date);
    return totals.length ? [{ id: item.id, label: item.label, href: item.href, totals }] : [];
  });
  const diary = allowed.has("daily-work-notes")
    ? db.defaultTrackingEntries
      .filter(row => row.projectId === projectId && row.metricId === "daily-work-notes" && row.date === date)
      .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
    : undefined;
  return {
    canViewAttendance: attendance !== null,
    attendance: attendance?.length ? {
      present: attendance.filter(row => row.status === "Present").length,
      absent: attendance.filter(row => row.status === "Absent").length,
    } : null,
    canViewLabour: labour !== null,
    labour: labour?.length ? labour.reduce((sum, row) => sum + row.count, 0) : null,
    canViewWork: allowed.has("work-log") || visibleItems.length > 0,
    workItems,
    canViewDiary: diary !== undefined,
    diary: diary ?? null,
  };
}
