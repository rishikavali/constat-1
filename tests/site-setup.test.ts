import { describe, expect, it } from "vitest";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { emptyDatabase } from "@/lib/models";
import { siteSetupProgress } from "@/lib/site-setup";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";

const projectId = "north";
const date = "2026-12-08";
const timestamp = `${date}T00:00:00.000Z`;
const record = { id: "entry", projectId, createdAt: timestamp, updatedAt: timestamp, date };
const attendanceGrant = { viewIds: ["attendance"], editIds: ["attendance"] };

describe("site setup progress", () => {
  it("requires an enabled activity with both view and edit access", () => {
    const db = emptyDatabase();
    expect(siteSetupProgress(db, projectId, [{ ...attendanceGrant, editIds: [] }]).employeesReady).toBe(false);
    expect(siteSetupProgress(db, projectId, [{ ...attendanceGrant, viewIds: [] }]).employeesReady).toBe(false);
    expect(siteSetupProgress(db, projectId, [attendanceGrant]).employeesReady).toBe(true);
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, projectId), hiddenGroups: ["Attendance"] }];
    expect(siteSetupProgress(db, projectId, [attendanceGrant]).employeesReady).toBe(false);
  });

  it("only requires lists used by enabled activities", () => {
    const db = emptyDatabase();
    const defaults = siteSetupProgress(db, projectId, []);
    expect(defaults.trackingConfigured).toBe(false);
    expect(defaults.missingLists.map(list => list.label)).toEqual([
      "Machines", "Work items", "Stores inventory",
    ]);
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, projectId),
      hiddenItems: ["diesel", "daily-machinery-usage", "work-log", "stores"] }];
    expect(siteSetupProgress(db, projectId, [])).toMatchObject({
      missingLists: [], trackingConfigured: true, firstEntrySaved: false,
    });
  });

  it("ignores configured lists and activity stored for another site", () => {
    const db = emptyDatabase();
    db.defaultTrackingEntries = [{ ...record, metricId: "machinery",
      definition: defaultMetricConfiguration(db, projectId, "machinery"), values: { name: "Excavator", status: "Active" } }];
    db.attendance = [{ ...record, id: "south-attendance", projectId: "south", employeeId: "worker", status: "Present", notes: "" }];
    const progress = siteSetupProgress(db, projectId, []);
    expect(progress.missingLists.map(list => list.label)).toEqual(["Work items", "Stores inventory"]);
    expect(progress.itemLists.map(list => list.label)).toEqual(["Machines", "Work items", "Stores inventory"]);
    expect(progress.firstEntrySaved).toBe(false);
    db.attendance.push({ ...record, id: "north-attendance", employeeId: "worker", status: "Present", notes: "" });
    expect(siteSetupProgress(db, projectId, []).firstEntrySaved).toBe(true);
  });
});
