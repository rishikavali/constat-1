import { describe, expect, it } from "vitest";
import { createSeed } from "../src/lib/seed";
import { defaultMetricConfiguration } from "../src/lib/default-tracking";
import { dashboardTotalOptions, visibleDashboardTotalIds } from "../src/lib/dashboard-totals";
import { siteTrackingWorkspace, workspaceTrackingItems } from "../src/lib/tracking-workspace";
import { acknowledgeMachineryUsageEntry, calculatedMeterUsage, machineryOverviewRows, machineryUsageDrafts, machineryUsageForDate, machineryUsageMachines, machineryUsageTotals, machineryUsageUnitIsLocked, machineryUsageValues, pendingMachineryUsageDrafts } from "../src/lib/machinery-usage";

const setup = () => {
  const db = createSeed("data:image/png;base64,test");
  const site = db.projects[0].id;
  const excavator = db.machines.find(row => row.status === "Active")!;
  excavator.meterUnit = "Hours";
  return { db, site, excavator };
};

describe("Machinery Usage", () => {
  it("calculates decimal meter usage and leaves invalid or incomplete readings blank", () => {
    expect(calculatedMeterUsage("56", "58.25")).toBe(2.25);
    expect(calculatedMeterUsage("0", "0")).toBe(0);
    expect(calculatedMeterUsage("", "58")).toBeNull();
    expect(calculatedMeterUsage("56", "55")).toBeNull();
    expect(calculatedMeterUsage("-1", "58")).toBeNull();
  });
  it("shows every site machine, separates historical units, and distinguishes zero from no usage", () => {
    const { db, site, excavator } = setup();
    const definition = defaultMetricConfiguration(db, site, "daily-machinery-usage");
    const second = db.machines.find(row => row.projectId === site && row.id !== excavator.id)!;
    const add = (id: string, machineId: string, name: string, date: string, quantity: string, unit: "Hours" | "Kilometres") =>
      db.defaultTrackingEntries.push({ id, projectId: site, metricId: "daily-machinery-usage", definition, date,
        values: { date, machineId, machineName: name, status: "Used", method: "Direct entry", unit,
          opening: "", closing: "", quantity, remarks: "" },
        createdAt: "2026-11-09T12:00:00.000Z", updatedAt: "2026-11-09T12:00:00.000Z" });
    add("usage-a", excavator.id, excavator.name, "2026-11-08", "0", "Hours");
    add("usage-b", excavator.id, excavator.name, "2026-11-09", "3", "Hours");
    add("usage-c", excavator.id, excavator.name, "2026-11-10", "2", "Kilometres");
    add("usage-d", second.id, second.name, "2026-11-09", "8", "Kilometres");
    const fleet = machineryUsageMachines(db, site);
    const firstDay = machineryOverviewRows(fleet, machineryUsageTotals(db, site, "2026-11-08", "2026-11-08"));
    expect(firstDay.find(row => row.id === excavator.id)?.totals).toMatchObject([{ quantity: 0, unit: "Hours" }]);
    expect(firstDay.find(row => row.id === second.id)?.totals).toEqual([]);
    const bothDays = machineryOverviewRows(fleet, machineryUsageTotals(db, site, "2026-11-08", "2026-11-10"));
    expect(bothDays.find(row => row.id === excavator.id)?.totals.map(total => [total.quantity, total.unit])).toEqual([[3, "Hours"], [2, "Kilometres"]]);
    expect(bothDays).toHaveLength(fleet.length);
    expect(machineryOverviewRows([...fleet, { ...fleet[0] }], machineryUsageTotals(db, site, "2026-11-08", "2026-11-10"))).toHaveLength(fleet.length);
    const newMachine = { ...fleet[0], id: "new-machine", name: "New pump" };
    expect(machineryOverviewRows([...fleet, newMachine], []).at(-1)).toMatchObject({ name: "New pump", totals: [] });
  });
  it("starts active machines unmarked and never treats a blank row as Not used", () => {
    const { db, site, excavator } = setup();
    const drafts = machineryUsageDrafts(db, site, "2026-11-09");
    expect(drafts.find(row => row.machineId === excavator.id)).toMatchObject({ status: "Not recorded", unit: "Hours" });
    expect(drafts.some(row => row.status === "Not used")).toBe(false);
    const used = { ...drafts[0], status: "Used" as const, opening: "1248", closing: "1254" };
    expect(machineryUsageValues(used, "2026-11-09")).toMatchObject({ quantity: "6", unit: "Hours", method: "Meter readings" });
    expect(machineryUsageValues({ ...drafts[1], status: "Not used" }, "2026-11-09").quantity).toBe("");
  });

  it("requires an explicit unit when unknown, rejects negative use, and permits saved zero", () => {
    const { db, site } = setup();
    const draft = machineryUsageDrafts(db, site, "2026-11-09")[1];
    expect(() => machineryUsageValues({ ...draft, status: "Used", method: "Direct entry", quantity: "0" }, "2026-11-09")).toThrow(/Choose Hours or Kilometres/);
    expect(machineryUsageValues({ ...draft, status: "Used", method: "Direct entry", unit: "Kilometres", quantity: "0" }, "2026-11-09").quantity).toBe("0");
    expect(() => machineryUsageValues({ ...draft, status: "Used", unit: "Hours", opening: "1254", closing: "1248" }, "2026-11-09")).toThrow(/Closing meter must be greater than or equal to opening meter/);
    expect(() => machineryUsageValues({ ...draft, status: "Used", method: "Direct entry", unit: "Hours", quantity: "-1" }, "2026-11-09")).toThrow(/zero or greater/);
  });

  it("lets a saved unmetered row become Used while retaining a historical unit when present", () => {
    const { db, site, excavator } = setup();
    excavator.meterUnit = "";
    const definition = defaultMetricConfiguration(db, site, "daily-machinery-usage");
    const saved = { id: "saved-unused", projectId: site, metricId: "daily-machinery-usage" as const, definition,
      date: "2026-11-09", values: { date: "2026-11-09", machineId: excavator.id, machineName: excavator.name,
        status: "Not used", method: "", unit: "", opening: "", closing: "", quantity: "", remarks: "" },
      createdAt: "2026-11-09T12:00:00.000Z", updatedAt: "2026-11-09T12:00:00.000Z" };
    db.defaultTrackingEntries.push(saved);
    const draft = machineryUsageDrafts(db, site, saved.date).find(row => row.machineId === excavator.id)!;
    expect(machineryUsageUnitIsLocked(draft)).toBe(false);
    expect(machineryUsageValues({ ...draft, status: "Used", method: "Direct entry", unit: "Hours", quantity: "3" }, saved.date).unit).toBe("Hours");
    saved.values.status = "Not recorded";
    expect(machineryUsageUnitIsLocked(machineryUsageDrafts(db, site, saved.date).find(row => row.machineId === excavator.id)!)).toBe(false);
    saved.values.status = "Used";
    saved.values.unit = "Kilometres";
    const historical = machineryUsageDrafts(db, site, saved.date).find(row => row.machineId === excavator.id)!;
    expect(machineryUsageUnitIsLocked(historical)).toBe(true);
    expect(() => machineryUsageValues({ ...historical, unit: "Hours", method: "Direct entry", quantity: "3" }, saved.date)).toThrow(/Preserve the saved Kilometres unit/);
  });

  it("keeps successful rows acknowledged when a later row fails, so retry includes only the unsaved row", () => {
    const { db, site } = setup();
    const date = "2026-11-09";
    const drafts = machineryUsageDrafts(db, site, date);
    const marked = drafts.slice(0, 2).map((row, index) => ({ ...row, status: "Not used" as const, remarks: `Row ${index + 1}` }));
    expect(pendingMachineryUsageDrafts(marked, date)).toHaveLength(2);
    const saved = { id: "first-saved", projectId: site, metricId: "daily-machinery-usage" as const,
      definition: defaultMetricConfiguration(db, site, "daily-machinery-usage"), date,
      values: machineryUsageValues(marked[0], date), createdAt: "2026-11-09T12:00:00.000Z", updatedAt: "2026-11-09T12:00:00.000Z" };
    const retryDrafts = acknowledgeMachineryUsageEntry(marked, saved);
    expect(pendingMachineryUsageDrafts(retryDrafts, date).map(row => row.machineId)).toEqual([marked[1].machineId]);
  });

  it("saves only the changed machine when editing a day with other saved rows", () => {
    const { db, site } = setup();
    const date = "2026-11-09";
    const definition = defaultMetricConfiguration(db, site, "daily-machinery-usage");
    const rows = machineryUsageDrafts(db, site, date).slice(0, 2).map((row, index) => ({
      ...row, status: "Used" as const, method: "Direct entry" as const,
      unit: "Hours" as const, quantity: String(index + 2),
    }));
    for (const [index, row] of rows.entries()) db.defaultTrackingEntries.push({
      id: `saved-${index}`, projectId: site, metricId: "daily-machinery-usage", definition, date,
      values: machineryUsageValues(row, date), createdAt: "2026-11-09T12:00:00.000Z",
      updatedAt: "2026-11-09T12:00:00.000Z",
    });
    const savedDrafts = machineryUsageDrafts(db, site, date).filter(row => row.saved);
    expect(pendingMachineryUsageDrafts(savedDrafts, date)).toHaveLength(0);
    const changed = savedDrafts.map((row, index) => index === 0 ? { ...row, quantity: "5" } : row);
    expect(pendingMachineryUsageDrafts(changed, date).map(row => row.machineId)).toEqual([savedDrafts[0].machineId]);
    expect(db.defaultTrackingEntries.find(row => row.id === "saved-1")?.values.quantity).toBe("3");
  });

  it("keeps inactive historical machines, replaces a same-day contribution, and separates units", () => {
    const { db, site, excavator } = setup();
    const definition = defaultMetricConfiguration(db, site, "daily-machinery-usage");
    const now = "2026-11-09T12:00:00.000Z";
    db.defaultTrackingEntries.push({ id: "usage-1", projectId: site, metricId: "daily-machinery-usage", definition,
      date: "2026-11-08", values: { date: "2026-11-08", machineId: excavator.id, machineName: excavator.name,
        status: "Used", method: "Direct entry", unit: "Hours", opening: "", closing: "", quantity: "3", remarks: "" }, createdAt: now, updatedAt: now });
    db.defaultTrackingEntries.push({ id: "usage-2", projectId: site, metricId: "daily-machinery-usage", definition,
      date: "2026-11-09", values: { date: "2026-11-09", machineId: excavator.id, machineName: excavator.name,
        status: "Used", method: "Direct entry", unit: "Hours", opening: "", closing: "", quantity: "5", remarks: "" }, createdAt: now, updatedAt: now });
    db.machines.find(row => row.id === excavator.id)!.status = "Inactive";
    expect(machineryUsageDrafts(db, site, "2026-11-09").find(row => row.machineId === excavator.id)?.saved?.id).toBe("usage-2");
    expect(machineryUsageForDate(db, site, "2026-11-09")).toHaveLength(1);
    expect(machineryUsageTotals(db, site, "2026-11-08", "2026-11-09")).toMatchObject([{ machineId: excavator.id, unit: "Hours", quantity: 8 }]);
    db.defaultTrackingEntries[db.defaultTrackingEntries.length - 1].values.quantity = "4";
    expect(machineryUsageTotals(db, site, "2026-11-08", "2026-11-09")[0].quantity).toBe(7);
    db.defaultTrackingEntries.push({ id: "usage-3", projectId: site, metricId: "daily-machinery-usage", definition,
      date: "2026-11-10", values: { date: "2026-11-10", machineId: excavator.id, machineName: excavator.name,
        status: "Used", method: "Direct entry", unit: "Kilometres", opening: "", closing: "", quantity: "2", remarks: "" }, createdAt: now, updatedAt: now });
    expect(machineryUsageTotals(db, site, "", "").map(row => [row.unit, row.quantity])).toEqual([["Hours", 7], ["Kilometres", 2]]);
  });

  it("offers two independent dashboard choices only to viewers of this metric", () => {
    const { db, site } = setup();
    const all = dashboardTotalOptions(db, site, null);
    const ids = all.filter(row => row.id.startsWith("machinery-usage:")).map(row => row.id);
    expect(ids).toEqual(["machinery-usage:daily", "machinery-usage:standing"]);
    expect(all.filter(row => ids.includes(row.id)).map(row => row.label)).toEqual([
      "Machinery Usage · Today on site", "Machinery Usage · Site standing",
    ]);
    expect(visibleDashboardTotalIds(all, null).has(ids[0])).toBe(true);
    expect(visibleDashboardTotalIds(all, [ids[1]]).has(ids[0])).toBe(false);
    expect(dashboardTotalOptions(db, site, ["diesel"]).some(row => row.id.startsWith("machinery-usage:"))).toBe(false);
    expect(workspaceTrackingItems(db, site).find(row => row.id === "daily-machinery-usage")?.label).toBe("Machinery Usage");
    const config = defaultMetricConfiguration(db, site, "daily-machinery-usage");
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, site), defaultMetricOverrides: [{ ...config, name: "Fleet time" }] }];
    expect(workspaceTrackingItems(db, site).find(row => row.id === "daily-machinery-usage")?.label).toBe("Fleet time");
    expect(dashboardTotalOptions(db, site, null).filter(row => ids.includes(row.id)).map(row => row.label)).toEqual([
      "Fleet time · Today on site", "Fleet time · Site standing",
    ]);
  });
});
