import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { AuthRepository } from "@/lib/auth-repository";
import { dailyReport } from "@/lib/daily-report";
import { DEMO_EARTH_WORK_ID, DEMO_PROJECT_ID } from "@/lib/demo-sample";
import { Repository, type StorageAdapter } from "@/lib/repository";
import { createDemoSeed, createSeed } from "@/lib/seed";
import { today } from "@/lib/format";
import { dieselAmount } from "@/lib/diesel-amount";
import { machineryUsageEntries } from "@/lib/machinery-usage";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { WORK_QUANTITY } from "@/lib/work-sheet";

const photo = "data:image/png;base64,test";
class Memory implements StorageAdapter {
  value: string | null = null;
  read() { return this.value; }
  write(value: string) { this.value = value; }
}

describe("browser-local sample day", () => {
  it("uses saved records for the same business date and keeps the ordinary seed unchanged", () => {
    expect(visibleWorkItems(createSeed(photo), DEMO_PROJECT_ID, null)).toHaveLength(0);
    const db = createDemoSeed(photo);
    const date = db.labour.find(row => row.id === "labour-0")!.date;
    const item = visibleWorkItems(db, DEMO_PROJECT_ID, null);
    expect(item.map(row => row.label)).toEqual(["Earth Work"]);
    expect(db.customTrackingEntries.filter(row => row.definitionId === DEMO_EARTH_WORK_ID && row.date === date)).toHaveLength(1);
    expect(db.customTrackingEntries.some(row => row.definitionId === DEMO_EARTH_WORK_ID && row.date < date)).toBe(true);
    const report = dailyReport(db, DEMO_PROJECT_ID, date, null);
    expect(report.attendance).not.toBeNull();
    expect(report.labour).not.toBeNull();
    expect(report.workItems).toEqual([{
      id: `custom:${DEMO_EARTH_WORK_ID}`, label: "Earth Work",
      href: `/work-log?item=${DEMO_EARTH_WORK_ID}`,
      totals: [{ unit: "m³", quantity: 12 }], records: 1,
    }]);
    expect(report.diary?.values.works).toBe("Completed excavation for the pier footing.");
    expect(report.diary?.diaryPhotos).toEqual([expect.objectContaining({
      path: "/images/demo-earth-work.jpg", caption: expect.stringContaining("illustrative demo photo"),
    })]);
    expect(existsSync("public/images/demo-earth-work.jpg")).toBe(true);
  });

  it("keeps the recent demo examples and their recorded units consistent", () => {
    const db = createDemoSeed(photo);
    const todayInKolkata = today();
    expect(db.diesel.every(fill => fill.meterUnit === db.machines.find(machine => machine.id === fill.machineId)?.meterUnit &&
      fill.amount === dieselAmount({ ...fill, amount: null }))).toBe(true);
    const usage = machineryUsageEntries(db, DEMO_PROJECT_ID);
    expect(usage.some(row => row.date === todayInKolkata)).toBe(true);
    expect(usage.some(row => row.date < todayInKolkata)).toBe(true);
    for (const record of usage) {
      expect(db.diesel.some(fill => fill.date === record.date && fill.machineId === record.values.machineId)).toBe(true);
      expect(Number(record.values.quantity)).toBe(Number(record.values.closing) - Number(record.values.opening));
      expect(record.date <= todayInKolkata).toBe(true);
    }
    expect(new Set(usage.map(row => row.values.unit))).toEqual(new Set(["Hours", "Kilometres"]));
    expect(db.issues.map(issue => issue.status)).toEqual(["Open", "Resolved"]);
    expect(db.issues.every(issue => !issue.severity)).toBe(true);
    expect(db.workItemRateEvents).toMatchObject([{ definitionId: DEMO_EARTH_WORK_ID, unit: "m³", rate: 285 }]);
  });

  it("gives only the sample employee Earth Work editing and permitted read access, without resetting saved grants on login", async () => {
    const records = new Memory(), accounts = new Memory(), session = new Memory();
    const repo = new Repository(records);
    repo.hydrate(() => createDemoSeed(photo));
    const auth = new AuthRepository(accounts, session, id => repo.projectExists(id));
    repo.setAccessProvider(auth.getAccess);
    auth.subscribe(repo.refreshAccess);
    await auth.hydrate(DEMO_PROJECT_ID, true);
    auth.enterDemo("employee");
    const access = auth.getAccess()!;
    expect(access.trackingMetricIds?.[DEMO_PROJECT_ID]).toEqual([`custom:${DEMO_EARTH_WORK_ID}`]);
    expect(access.trackingViewMetricIds?.[DEMO_PROJECT_ID]).toEqual([
      "attendance", "labour", "work-log", "daily-work-notes", "daily-machinery-usage", "issues", `custom:${DEMO_EARTH_WORK_ID}`,
    ]);
    const visible = repo.getSnapshot();
    const date = visible.labour.find(row => row.id === "labour-0")!.date;
    const employeeReport = dailyReport(visible, DEMO_PROJECT_ID, date, access.trackingViewMetricIds![DEMO_PROJECT_ID]);
    expect(employeeReport.attendance).not.toBeNull();
    expect(employeeReport.labour).not.toBeNull();
    expect(employeeReport.diary?.diaryPhotos).toHaveLength(1);
    const saved = visible.customTrackingEntries.find(row => row.definitionId === DEMO_EARTH_WORK_ID)!;
    repo.save("customTrackingEntries", { ...saved, id: "employee-sample-entry", values: { ...saved.values, [WORK_QUANTITY]: "2" } });
    expect(dailyReport(repo.getSnapshot(), DEMO_PROJECT_ID, date, access.trackingViewMetricIds![DEMO_PROJECT_ID]).workItems[0].totals)
      .toEqual([{ unit: "m³", quantity: 14 }]);
    const diary = visible.defaultTrackingEntries.find(row => row.metricId === "daily-work-notes")!;
    expect(() => repo.save("defaultTrackingEntries", { ...diary, values: { ...diary.values, works: "Changed" } })).toThrow(/permission/);

    auth.enterDemo("super_admin");
    auth.setTrackingAccess("user-demo-employee", DEMO_PROJECT_ID, [], []);
    await auth.hydrate(DEMO_PROJECT_ID);
    auth.enterDemo("employee");
    expect(auth.getAccess()?.trackingViewMetricIds?.[DEMO_PROJECT_ID]).toEqual([]);
    auth.enterDemo("super_admin");
    auth.restoreDemoSampleAccess(DEMO_PROJECT_ID);
    auth.enterDemo("employee");
    expect(auth.getAccess()?.trackingViewMetricIds?.[DEMO_PROJECT_ID]).toContain("daily-work-notes");
  });

  it("does not replace an existing browser-local demo on hydration", () => {
    const records = new Memory();
    const repo = new Repository(records);
    repo.hydrate(() => createSeed(photo));
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    expect(repo.hydrate(() => createDemoSeed(photo))).toBe(true);
    expect(visibleWorkItems(repo.getSnapshot(), DEMO_PROJECT_ID, null)).toHaveLength(0);
  });
});
