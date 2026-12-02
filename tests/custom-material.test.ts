import { describe, expect, it } from "vitest";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";
import { customMetricSnapshot, type CustomTrackingDefinition, type CustomTrackingEntry } from "@/lib/custom-tracking";
import { customMaterialStock, isCustomMaterial } from "@/lib/custom-material";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { visibleTrackingGroups } from "@/lib/tracking-group-navigation";
import { groupMetricStatistics, materialClosingStock } from "@/lib/tracking-group-statistics";

const site = "project-demo";
const stamp = "2026-11-18T08:00:00.000Z";
const material: CustomTrackingDefinition = {
  id: "custom-material-id", projectId: site, name: "Rebar offcuts", description: "", status: "Active",
  dataType: "text", unit: "", metricRole: "activity", showOnDashboard: false,
  createdAt: stamp, updatedAt: stamp,
  parameters: [
    { id: "type", name: "Transaction type", dataType: "text", unit: "", required: true, showOnDashboard: false },
    { id: "quantity", name: "Quantity", dataType: "number", unit: "running ft", required: true, showOnDashboard: false },
    { id: "supplier", name: "Supplier", dataType: "text", unit: "", required: false, showOnDashboard: false },
    { id: "reference", name: "Reference", dataType: "text", unit: "", required: false, showOnDashboard: false },
    { id: "notes", name: "Notes", dataType: "text", unit: "", required: false, showOnDashboard: false },
  ],
};
const entry = (id: string, type: string, quantity: string, date: string): CustomTrackingEntry => ({
  id, projectId: site, definitionId: material.id, date, value: "",
  definition: customMetricSnapshot(material), values: { type, quantity, supplier: "", reference: "", notes: "" },
  createdAt: stamp, updatedAt: stamp,
});

describe("site-created material tracking", () => {
  it("uses prior movements for closing stock, keeping historical units and zero balances separate", () => {
    const db = createSeed("data:image/png;base64,test");
    db.customTrackingDefinitions.push(material);
    db.trackingWorkspaces.push({ ...siteTrackingWorkspace(db, site), customItems: [{ definitionId: material.id, group: "Materials" }] });
    const kilograms = { ...material, parameters: material.parameters!.map(field =>
      field.id === "quantity" ? { ...field, unit: "kg" } : field) };
    db.customTrackingEntries.push(
      entry("opening", "Received", "15", "2026-11-01"),
      entry("consumption", "Consumed", "4", "2026-11-17"),
      { ...entry("kg-received", "Received", "5", "2026-11-17"), definition: customMetricSnapshot(kilograms) },
      { ...entry("kg-used", "Consumed", "5", "2026-11-18"), definition: customMetricSnapshot(kilograms) },
      entry("future", "Received", "10", "2026-11-19"),
      { ...entry("other-site-receipt", "Received", "500", "2026-11-18"), projectId: "other-site" },
    );
    const item = visibleTrackingGroups(db, site, null, true).flatMap(group => group.items)
      .find(metric => metric.id === `custom:${material.id}`)!;
    expect(groupMetricStatistics(db, site, item, "2026-11-18", "2026-11-18").values)
      .toContainEqual({ key: "net:kg", label: "Net movement", unit: "kg", value: -5 });
    expect(materialClosingStock(db, site, item, "2026-11-18", "2026-11-01"))
      .toEqual([{ unit: "running ft", balance: 11 }, { unit: "kg", balance: 0 }]);
    expect(materialClosingStock(db, site, item, "2026-11-18", "2026-11-19")).toEqual([]);
    expect(materialClosingStock(db, site, item, "2026-10-31", null)).toEqual([{ unit: "running ft", balance: null }]);
  });

  it("persists the sidebar item, period summaries, receipts, consumption, and site isolation", () => {
    let saved: string | null = null;
    const repo = new Repository({ read: () => saved, write: value => { saved = value; } });
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    const seed = createSeed("data:image/png;base64,test");
    seed.projects.push({ ...seed.projects[0], id: "other-site" });
    repo.replace(seed);
    repo.saveTrackingMetric(material, "Materials");
    const created = repo.getSnapshot();
    expect(isCustomMaterial(created, material)).toBe(true);
    const item = visibleTrackingGroups(created, site, null, true).find(group => group.id === "Materials")!.items
      .find(row => row.id === `custom:${material.id}`)!;
    expect(item).toMatchObject({ label: "Rebar offcuts", href: `/custom-tracking/${material.id}` });
    expect(groupMetricStatistics(created, site, item, "", "")).toMatchObject({ count: 0, note: "No transactions yet." });
    repo.save("customTrackingEntries", entry("receipt", "Received", "12.5", "2026-11-17"));
    repo.save("customTrackingEntries", entry("use", "Consumed", "2.5", "2026-11-18"));
    expect(customMaterialStock(repo.getSnapshot().customTrackingEntries, material)).toEqual([
      { unit: "running ft", received: 12.5, consumed: 2.5, count: 2, available: 10 },
    ]);
    expect(groupMetricStatistics(repo.getSnapshot(), site, item, "2026-11-18", "2026-11-18").values)
      .toEqual(expect.arrayContaining([{ key: "consumed:running ft", label: "Consumed", unit: "running ft", value: 2.5 }]));
    expect(visibleTrackingGroups(repo.getSnapshot(), "other-site", null, true).find(group => group.id === "Materials")!.items)
      .not.toContainEqual(expect.objectContaining({ id: `custom:${material.id}` }));
    const reopened = new Repository({ read: () => saved, write: value => { saved = value; } });
    reopened.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    reopened.reload();
    expect(reopened.getSnapshot().customTrackingEntries).toHaveLength(2);
    expect(visibleTrackingGroups(reopened.getSnapshot(), site, null, true).find(group => group.id === "Materials")!.items)
      .toContainEqual(expect.objectContaining({ id: `custom:${material.id}` }));
  });

  it("rejects over-consumption and leaves the saved receipt intact", () => {
    const repo = new Repository({ read: () => null, write: () => {} });
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    repo.replace(createSeed("data:image/png;base64,test"));
    repo.saveTrackingMetric(material, "Materials");
    repo.save("customTrackingEntries", entry("receipt", "Received", "3", "2026-11-17"));
    expect(() => repo.save("customTrackingEntries", entry("use", "Consumed", "4", "2026-11-18"))).toThrow(/Insufficient stock/);
    expect(repo.getSnapshot().customTrackingEntries).toHaveLength(1);
    repo.setAccessProvider(() => ({ role: "Employee", projectIds: [site],
      trackingViewMetricIds: { [site]: [`custom:${material.id}`] }, trackingMetricIds: { [site]: [] } }));
    expect(() => repo.save("customTrackingEntries", entry("use", "Consumed", "1", "2026-11-18")))
      .toThrow(/Tracking entry permission/);
  });
});
