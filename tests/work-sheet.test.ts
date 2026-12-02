import { describe, expect, it, vi } from "vitest";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";
import { siteTrackingWorkspace, workspaceTrackingItems } from "@/lib/tracking-workspace";
import { customMetricSnapshot, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { isWorkItem, legacyWorkTotals, workItemPricedTotalsForRange, workItemRatesForSite, workItemSummaryForRange, workItemTotals, workItemTotalsForRange, WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED, type WorkItemRateEvent } from "@/lib/work-sheet";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { trackingAccessGroups, visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { groupMetricStatistics } from "@/lib/tracking-group-statistics";
import type { VersionedTrackingEntry } from "@/lib/versioned-tracking";
import { saveCloudRecord } from "@/lib/supabase/operations";
import type { createClient } from "@/lib/supabase/client";

const stamp = "2026-11-09T12:00:00.000Z";
const site = "project-demo";
const item: CustomTrackingDefinition = {
  id: "work-item-id", projectId: site, name: "Excavation", description: "", status: "Active",
  dataType: "text", unit: "", showOnDashboard: false, createdAt: stamp, updatedAt: stamp,
  parameters: [
    { id: WORK_QUANTITY, name: "Quantity executed", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
    { id: WORK_REMARKS, name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
    { id: WORK_REMOVED, name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
  ],
};
const entry = (id: string, date: string, quantity: string, definition = item): CustomTrackingEntry => ({
  id, projectId: site, definitionId: item.id, definition: customMetricSnapshot(definition),
  date, value: "", values: { [WORK_QUANTITY]: quantity, [WORK_REMARKS]: "", [WORK_REMOVED]: "No" },
  createdAt: stamp, updatedAt: stamp,
});

describe("Work Sheet identity and totals", () => {
  it("revalues earlier and later entries at the latest rate for the site and recorded unit", () => {
    const tonnes = { ...item, parameters: item.parameters!.map(field => field.id === WORK_QUANTITY ? { ...field, unit: "tonnes" } : field) };
    const rate = (id: string, unit: string, amount: number, effectiveAt: string): WorkItemRateEvent =>
      ({ id, projectId: site, definitionId: item.id, unit, rate: amount, effectiveAt });
    const events = [rate("first", "m³", 100, "2026-11-10T00:00:00.000Z"),
      rate("second", "m³", 120, "2026-11-12T00:00:00.000Z"),
      rate("other-unit", "tonnes", 0, "2026-11-10T00:00:00.000Z"),
      { ...rate("other-site", "m³", 900, "2026-11-14T00:00:00.000Z"), projectId: "other-site" }];
    const rows = [entry("older", "2026-11-08", "2"),
      { ...entry("newer", "2026-11-13", "3"), createdAt: "2026-11-13T12:00:00.000Z" },
      entry("tonnes", "2026-11-09", "4", tonnes),
      { ...entry("removed", "2026-11-09", "9"), values: { [WORK_QUANTITY]: "9", [WORK_REMOVED]: "Yes" } }];
    const rateFor = workItemRatesForSite(events, site);
    expect(workItemPricedTotalsForRange(item, rows, rateFor, "", "")).toEqual([
      { unit: "m³", quantity: 5, rate: 120, value: 600 },
      { unit: "tonnes", quantity: 4, rate: 0, value: 0 },
    ]);
    expect(workItemPricedTotalsForRange(item, rows, rateFor, "2026-11-12", "2026-11-13"))
      .toEqual([{ unit: "m³", quantity: 3, rate: 120, value: 360 }]);
    expect(workItemPricedTotalsForRange(item, rows, rateFor, "2026-11-08", "2026-11-08"))
      .toEqual([{ unit: "m³", quantity: 2, rate: 120, value: 240 }]);
    expect(rateFor(item.id, "m³")).toBe(120);
    expect(rateFor(item.id, "tonnes")).toBe(0);
    expect(rateFor(item.id, "metres")).toBeUndefined();
  });
  it("purges cached demo rates when the session becomes Employee, even with a legacy grant", () => {
    const repo = new Repository({ read: () => null, write: () => {} });
    let granted = false;
    let admin = true;
    repo.setAccessProvider(() => admin ? { role: "Super Admin", projectIds: [] } : ({ role: "Employee", projectIds: [site],
      trackingViewMetricIds: { [site]: [`custom:${item.id}`] },
      viewWorkValues: { [site]: granted } }));
    const db = createSeed("data:image/png;base64,test");
    db.customTrackingDefinitions.push(item);
    db.workItemRateEvents.push({ id: "local-rate", projectId: site, definitionId: item.id,
      unit: "m³", rate: 100, effectiveAt: stamp });
    repo.replace(db);
    expect(repo.getSnapshot().workItemRateEvents.map(row => row.rate)).toEqual([100]);
    admin = false;
    repo.refreshAccess();
    expect(repo.getSnapshot().workItemRateEvents).toEqual([]);
    granted = true;
    repo.refreshAccess();
    expect(repo.getSnapshot().workItemRateEvents).toEqual([]);
    admin = true;
    repo.refreshAccess();
    expect(repo.getSnapshot().workItemRateEvents.map(row => row.rate)).toEqual([100]);
  });
  it("uses active sidebar items for the period-independent overview count and sheet", () => {
    const repo = new Repository({ read: () => null, write: () => {} });
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    repo.replace(createSeed("data:image/png;base64,test"));
    const before = structuredClone(repo.getSnapshot());
    const workSheet = visibleTrackingGroups(before, site, null, true)
      .find(group => group.id === "Daily Work")!.items.find(row => row.id === "work-log")!;
    const historical: VersionedTrackingEntry = {
      id: "earlier-row", projectId: site, metricId: "work-log",
      definition: defaultMetricConfiguration(before, site, "work-log"), date: "2026-10-01",
      values: { date: "2026-10-01", description: "Earlier excavation", quantity: "3", unit: "m³", remarks: "" },
      createdAt: stamp, updatedAt: stamp,
    };
    before.defaultTrackingEntries.push(historical);
    expect(visibleWorkItems(before, site, null)).toHaveLength(0);
    expect(groupMetricStatistics(before, site, workSheet, "2026-11-01", "2026-11-09").values)
      .toEqual([{ key: "active-work-items", label: "Active work items", unit: "", value: 0 }]);

    repo.saveTrackingMetric(item, "Daily Work");
    const active = structuredClone(repo.getSnapshot());
    active.defaultTrackingEntries.push(historical);
    const permitted = ["work-log", `custom:${item.id}`];
    const selected = visibleWorkItems(active, site, permitted);
    expect(selected.map(row => [row.label, row.href])).toEqual([["Excavation", `/work-log?item=${item.id}`]]);
    expect(visibleTrackingGroups(active, site, null, true).find(group => group.id === "Daily Work")?.items.map(row => row.id))
      .toEqual(["work-log", "daily-work-notes"]);
    expect(visibleTrackingGroups(active, site, [`custom:${item.id}`], false).find(group => group.id === "Daily Work")?.items.map(row => row.id))
      .toEqual(["work-log"]);
    expect(groupMetricStatistics(active, site, workSheet, "2026-10-01", "2026-10-01", permitted).count).toBe(1);
    expect(groupMetricStatistics(active, site, workSheet, "2026-11-09", "2026-11-09", permitted).count).toBe(1);
    expect(visibleWorkItems(active, site, ["work-log"])).toHaveLength(0);
    expect(groupMetricStatistics(active, site, workSheet, "", "", ["work-log"]).count).toBe(0);
    expect(visibleWorkItems(active, site, [`custom:${item.id}`])).toHaveLength(1);
    const settings = siteTrackingWorkspace(active, site);
    active.trackingWorkspaces = [{ ...settings, customItems: settings.customItems.map(row => ({ ...row, hidden: true })) }];
    expect(visibleWorkItems(active, site, permitted)).toHaveLength(0);
  });

  it("starts empty, creates one sidebar metric, and totals saved entries across reporting dates", () => {
    const repo = new Repository({ read: () => null, write: () => {} });
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    repo.replace(createSeed("data:image/png;base64,test"));
    const before = repo.getSnapshot();
    expect(before.customTrackingDefinitions.some(isWorkItem)).toBe(false);
    repo.saveTrackingMetric(item, "Daily Work");
    expect(workspaceTrackingItems(repo.getSnapshot(), site).filter(row => row.id === `custom:${item.id}`)).toHaveLength(1);
    repo.save("customTrackingEntries", entry("first", "2026-10-01", "3"));
    repo.save("customTrackingEntries", entry("second", "2026-11-08", "5"));
    expect(workItemTotals(item, repo.getSnapshot().customTrackingEntries)).toEqual([{ unit: "m³", quantity: 8 }]);
    expect(workItemTotals(item, repo.getSnapshot().customTrackingEntries, "2026-11-08")).toEqual([{ unit: "m³", quantity: 5 }]);
    const renamed = { ...item, name: "Excavation works", updatedAt: "2026-11-09T12:01:00.000Z" };
    repo.saveTrackingMetric(renamed, "Daily Work");
    expect(workspaceTrackingItems(repo.getSnapshot(), site).find(row => row.id === `custom:${item.id}`)?.label).toBe("Excavation works");
    expect(workItemTotals(renamed, repo.getSnapshot().customTrackingEntries)).toEqual([{ unit: "m³", quantity: 8 }]);
    expect(siteTrackingWorkspace(repo.getSnapshot(), site).customItems).toHaveLength(1);
  });

  it.each(["m³", "running ft"])("rejects negative %s work quantities on add and edit without changing totals", unit => {
    const repo = new Repository({ read: () => null, write: () => {} });
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    repo.replace(createSeed("data:image/png;base64,test"));
    const definition = { ...item, parameters: item.parameters!.map(field => field.id === WORK_QUANTITY ? { ...field, unit } : field) };
    repo.saveTrackingMetric(definition, "Daily Work");

    expect(() => repo.save("customTrackingEntries", entry("negative-add", "2026-11-08", "-6", definition)))
      .toThrow("Quantity executed must be 0 or greater");
    expect(repo.getSnapshot().customTrackingEntries.some(row => row.id === "negative-add")).toBe(false);

    repo.save("customTrackingEntries", entry("zero", "2026-11-08", "0", definition));
    repo.save("customTrackingEntries", entry("decimal", "2026-11-09", "0.25", definition));
    const original = repo.getSnapshot().customTrackingEntries.find(row => row.id === "decimal")!;
    expect(() => repo.save("customTrackingEntries", { ...original,
      values: { ...original.values!, [WORK_QUANTITY]: "-6" } })).toThrow("Quantity executed must be 0 or greater");
    expect(repo.getSnapshot().customTrackingEntries.find(row => row.id === "decimal")?.values?.[WORK_QUANTITY]).toBe("0.25");
    expect(workItemTotals(definition, repo.getSnapshot().customTrackingEntries)).toEqual([{ unit, quantity: 0.25 }]);
  });

  it("rejects a negative registered work-item write before making a database request", async () => {
    const from = vi.fn();
    const cloud = { from } as unknown as ReturnType<typeof createClient>;
    await expect(saveCloudRecord(cloud, "customTrackingEntries", entry("direct", "2026-11-09", "-6"),
      "company", [item], false)).rejects.toThrow("Quantity executed must be 0 or greater");
    expect(from).not.toHaveBeenCalled();
  });

  it("does not classify a generic numeric custom metric as a work item", () => {
    const repo = new Repository({ read: () => null, write: () => {} });
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    repo.replace(createSeed("data:image/png;base64,test"));
    const generic = {
      ...item, id: "generic-numeric", name: "Concrete poured",
      parameters: [{ id: "quantity", name: "Quantity", dataType: "number" as const,
        unit: "m³", required: true, showOnDashboard: false }],
    };
    repo.saveTrackingMetric(generic, "Daily Work");
    expect(visibleTrackingGroups(repo.getSnapshot(), site, null, true)
      .find(group => group.id === "Daily Work")?.items.some(row => row.id === `custom:${generic.id}`)).toBe(true);
    expect(trackingAccessGroups(repo.getSnapshot(), site).find(group => group.id === "Daily Work")?.items
      .some(row => row.id === `custom:${generic.id}`)).toBe(true);
    expect(isWorkItem(generic)).toBe(false);
    expect(visibleWorkItems(repo.getSnapshot(), site, null)).toHaveLength(0);
  });

  it("keeps historical units separate and excludes removed entries without deleting history", () => {
    const tonnes = { ...item, parameters: item.parameters!.map(field => field.id === WORK_QUANTITY ? { ...field, unit: "tonnes" } : field) };
    const a = entry("a", "2026-10-01", "3");
    const b = entry("b", "2026-11-08", "5");
    const c = entry("c", "2026-11-09", "2", tonnes);
    expect(workItemTotals(tonnes, [a, b, c])).toEqual([{ unit: "m³", quantity: 8 }, { unit: "tonnes", quantity: 2 }]);
    expect(workItemTotals(tonnes, [a, { ...b, values: { ...b.values!, [WORK_REMOVED]: "Yes" } }, c]))
      .toEqual([{ unit: "m³", quantity: 3 }, { unit: "tonnes", quantity: 2 }]);
    expect(workItemTotalsForRange(tonnes, [a, b, c], "2026-11-01", "2026-11-09"))
      .toEqual([{ unit: "m³", quantity: 5 }, { unit: "tonnes", quantity: 2 }]);
    expect(workItemTotalsForRange(tonnes, [a, { ...b, values: { ...b.values!, [WORK_REMOVED]: "Yes" } }, c], "2026-11-01", "2026-11-09"))
      .toEqual([{ unit: "tonnes", quantity: 2 }]);
    expect(workItemTotalsForRange(tonnes, [{ ...a, projectId: "other-site" }, b, c], "2026-10-01", "2026-11-09"))
      .toEqual([{ unit: "m³", quantity: 5 }, { unit: "tonnes", quantity: 2 }]);
    expect(workItemSummaryForRange(tonnes, [a, b, c], "2026-11-08", "2026-11-09"))
      .toEqual({ totals: [{ unit: "m³", quantity: 5 }, { unit: "tonnes", quantity: 2 }], records: 2 });
    expect(workItemSummaryForRange(tonnes, [a, b, c], "2026-10-01", "2026-10-01"))
      .toEqual({ totals: [{ unit: "m³", quantity: 3 }], records: 1 });
    expect(workItemSummaryForRange(tonnes, [{ ...a, values: { ...a.values!, [WORK_QUANTITY]: "0" } },
      { ...b, values: { ...b.values!, [WORK_REMOVED]: "Yes" } }], "", ""))
      .toEqual({ totals: [{ unit: "m³", quantity: 0 }], records: 1 });
  });

  it("counts legacy rows once by stable work type, and leaves unmatched rows for history", () => {
    const db = createSeed("data:image/png;base64,test");
    const definition = defaultMetricConfiguration(db, site, "work-log");
    const make = (id: string, workTypeId: string | undefined, quantity: string, unit: string): VersionedTrackingEntry => ({
      id, projectId: site, metricId: "work-log", workTypeId, definition, date: "2026-11-05",
      values: { date: "2026-11-05", description: "Earlier excavation", quantity, unit, remarks: "" }, createdAt: stamp, updatedAt: stamp,
    });
    const totals = legacyWorkTotals([make("a", "same-id", "3", "m³"), make("b", "same-id", "5", "m³"),
      make("c", "same-id", "2", "tonnes"), make("orphan", undefined, "99", "m³")]);
    expect(totals).toHaveLength(1);
    expect(totals[0].totals).toEqual([{ unit: "m³", quantity: 8 }, { unit: "tonnes", quantity: 2 }]);
  });
});
