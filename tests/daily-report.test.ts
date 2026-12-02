import { describe, expect, it } from "vitest";
import { createSeed } from "@/lib/seed";
import { dailyReport } from "@/lib/daily-report";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { customMetricSnapshot, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED, workItemTotals } from "@/lib/work-sheet";

const site = "project-demo";
const date = "2026-11-09";
const stamp = "2026-11-09T12:00:00.000Z";
const item: CustomTrackingDefinition = {
  id: "earth-work", projectId: site, name: "Earth Work", description: "", status: "Active",
  dataType: "text", unit: "", showOnDashboard: false, createdAt: stamp, updatedAt: stamp,
  parameters: [
    { id: WORK_QUANTITY, name: "Quantity executed", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
    { id: WORK_REMARKS, name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
    { id: WORK_REMOVED, name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
  ],
};
const entry = (id: string, day: string, quantity: string, removed = "No", definition = item): CustomTrackingEntry => ({
  id, projectId: site, definitionId: item.id, definition: customMetricSnapshot(definition),
  date: day, value: "", values: { [WORK_QUANTITY]: quantity, [WORK_REMARKS]: "", [WORK_REMOVED]: removed },
  createdAt: stamp, updatedAt: stamp,
});

describe("Dashboard daily report", () => {
  it("uses saved attendance and labour separately, including zero and missing dates", () => {
    const db = createSeed("data:image/png;base64,test");
    db.attendance = [{ id: "person", projectId: site, employeeId: "employee", date, status: "Present", notes: "", createdAt: stamp, updatedAt: stamp }];
    db.labour = [{ id: "labour", projectId: site, date, count: 0, notes: "", createdAt: stamp, updatedAt: stamp }];
    const saved = dailyReport(db, site, date, ["attendance", "labour"]);
    expect(saved.attendance).toEqual({ present: 1, absent: 0 });
    expect(saved.labour).toBe(0);
    const missing = dailyReport(db, site, "2026-11-08", ["attendance", "labour"]);
    expect(missing.attendance).toBeNull();
    expect(missing.labour).toBeNull();
    const attendanceOnly = dailyReport(db, site, date, ["attendance"]);
    expect(attendanceOnly.canViewAttendance).toBe(true);
    expect(attendanceOnly.canViewLabour).toBe(false);
    expect(attendanceOnly.labour).toBeNull();
  });

  it("shows only permitted work on the selected day, retaining historical units and private diary metadata", () => {
    const db = createSeed("data:image/png;base64,test");
    const tonnes = { ...item, parameters: item.parameters!.map(field => field.id === WORK_QUANTITY ? { ...field, unit: "tonnes" } : field) };
    db.customTrackingDefinitions.push(tonnes);
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, site), customItems: [{ definitionId: item.id, group: "Daily Work" }] }];
    db.customTrackingEntries.push(entry("prior", "2026-11-08", "3"), entry("today", date, "5"),
      entry("other-unit", date, "2", "No", tonnes), entry("removed", date, "9", "Yes"), entry("blank", date, ""));
    db.defaultTrackingEntries.push({
      id: "diary", projectId: site, metricId: "daily-work-notes", date,
      definition: defaultMetricConfiguration(db, site, "daily-work-notes"), values: { works: "PCC\nExcavation", remarks: "On schedule" },
      diaryPhotos: [{ id: "photo", path: "private/path", caption: "Foundation" }], createdAt: stamp, updatedAt: stamp,
    });
    const permitted = dailyReport(db, site, date, [`custom:${item.id}`, "daily-work-notes"]);
    expect(permitted.workItems).toEqual([{ id: `custom:${item.id}`, label: "Earth Work", href: `/work-log?item=${item.id}`,
      totals: [{ unit: "m³", quantity: 5 }, { unit: "tonnes", quantity: 2 }], records: 2 }]);
    expect(workItemTotals(tonnes, db.customTrackingEntries)).toEqual([{ unit: "m³", quantity: 8 }, { unit: "tonnes", quantity: 2 }]);
    expect(permitted.diary?.diaryPhotos?.[0].caption).toBe("Foundation");
    const hidden = dailyReport(db, site, date, ["attendance"]);
    expect(hidden.workItems).toEqual([]);
    expect(hidden.canViewDiary).toBe(false);
    expect(dailyReport(db, "other-site", date, null).workItems).toEqual([]);
  });
});
