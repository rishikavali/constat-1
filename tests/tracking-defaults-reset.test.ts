import { describe, expect, it } from "vitest";
import { defaultMetricConfiguration, validateDefaultConfiguration } from "../src/lib/default-tracking";
import { createSeed } from "../src/lib/seed";
import {
  resetTrackingMetricsToDefaults,
  siteTrackingWorkspace,
  trackingDefaultsResetPlan,
  trackingWorkspaceSchema,
  workspaceTrackingItems,
} from "../src/lib/tracking-workspace";
import type { CustomTrackingDefinition } from "../src/lib/custom-tracking";
import { trackingLayout } from "../src/lib/tracking-removal";

const stamp = "2026-11-10T00:00:00.000Z";

function custom(id: string, projectId: string): CustomTrackingDefinition {
  return {
    id, projectId, name: id, description: "", status: "Active",
    dataType: "number", unit: "m³", showOnDashboard: false,
    createdAt: stamp, updatedAt: stamp,
  };
}

describe("reset tracking metrics to defaults", () => {
  it("previews actual custom names and stable built-in IDs, then removes and restores without touching records", () => {
    const db = createSeed("data:image/png;base64,test");
    const projectId = db.projects[0].id;
    const welding = custom("welding", projectId);
    welding.name = "Welding rods";
    const earth = custom("earth", projectId);
    earth.name = "Earth Work";
    const archived = custom("archived", projectId);
    const ownGroupMetric = custom("site-pour", projectId);
    ownGroupMetric.name = "Site pour";
    db.customTrackingDefinitions.push(welding, earth, archived, ownGroupMetric);
    db.customTrackingEntries.push({
      id: "welding-entry", projectId, definitionId: welding.id, date: "2026-11-09",
      value: "0", createdAt: stamp, updatedAt: stamp,
    });
    const originalEntries = structuredClone(db.customTrackingEntries);
    const steel = { ...defaultMetricConfiguration(db, projectId, "steel"), name: "Site rebar" };
    const cement = { ...defaultMetricConfiguration(db, projectId, "cement"), name: "Bulk cement" };
    db.trackingWorkspaces.push({
      ...siteTrackingWorkspace(db, projectId),
      defaultMetricOverrides: [steel, cement],
      hiddenItems: ["steel", "work-log"],
      deletedItems: ["work-log"],
      groups: [
        { id: "custom-group", name: "Other tracking", description: "" },
        { id: "empty-group", name: "Empty test group", description: "" },
      ],
      customItems: [
        { definitionId: welding.id, group: "Materials" },
        { definitionId: earth.id, group: "Daily Work" },
        { definitionId: archived.id, group: "custom-group", hidden: true },
        { definitionId: ownGroupMetric.id, group: "custom-group" },
      ],
      createdAt: stamp, updatedAt: stamp,
    });

    const plan = trackingDefaultsResetPlan(db, projectId);
    expect(plan.removeGroups.map(item => item.name)).toEqual(["Other tracking", "Empty test group"]);
    expect(plan.remove.map(item => item.name)).toEqual(["Welding rods", "Earth Work", "Site pour"]);
    expect(plan.restoreOrAdd).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "steel", name: "Site rebar", action: "Restore" }),
      expect.objectContaining({ id: "work-log", name: "Work Sheet", action: "Add" }),
    ]));
    expect(plan.restoreOrAdd).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "cement" }),
    ]));
    const next = resetTrackingMetricsToDefaults(db, projectId);
    trackingWorkspaceSchema.parse(next);
    validateDefaultConfiguration(db, projectId, next);
    expect(next.customItems).toEqual([
      { definitionId: welding.id, group: "Materials", hidden: true },
      { definitionId: earth.id, group: "Daily Work", hidden: true },
      { definitionId: archived.id, group: "custom-group", hidden: true },
      { definitionId: ownGroupMetric.id, group: "custom-group", hidden: true },
    ]);
    expect(next.defaultMetricOverrides).toEqual([steel, cement]);
    expect(next.groups).toEqual([
      { id: "custom-group", name: "Other tracking", description: "" },
      { id: "empty-group", name: "Empty test group", description: "" },
    ]);
    expect(next.hiddenGroups).toEqual(expect.arrayContaining(["custom-group", "empty-group"]));
    expect(next.hiddenItems).not.toContain("steel");
    expect(next.deletedItems).not.toContain("work-log");
    db.trackingWorkspaces = [next];
    expect(workspaceTrackingItems(db, projectId).some(item => item.id === "custom:welding" || item.id === "custom:earth")).toBe(false);
    expect(workspaceTrackingItems(db, projectId).some(item => item.id === "steel")).toBe(true);
    expect(db.customTrackingEntries).toEqual(originalEntries);
    expect(trackingLayout(db, projectId).removedGroups.map(group => group.name)).toEqual(["Other tracking", "Empty test group"]);
    expect(trackingLayout(db, projectId).removedMetrics.map(item => item.label)).toEqual(["Welding rods", "Earth Work"]);
    expect(trackingDefaultsResetPlan(db, projectId)).toEqual({ removeGroups: [], remove: [], restoreOrAdd: [] });
    expect(resetTrackingMetricsToDefaults(db, projectId).customItems).toEqual(next.customItems);
  });

  it("returns a renamed built-in from a removed custom group without replacing its definition", () => {
    const db = createSeed("data:image/png;base64,test");
    const projectId = db.projects[0].id;
    const steel = { ...defaultMetricConfiguration(db, projectId, "steel"), name: "Site rebar", group: "field-registers" };
    db.trackingWorkspaces.push({
      ...siteTrackingWorkspace(db, projectId),
      groups: [{ id: "field-registers", name: "Field registers", description: "" }],
      defaultMetricOverrides: [steel],
    });
    const plan = trackingDefaultsResetPlan(db, projectId);
    expect(plan.removeGroups).toEqual([{ id: "field-registers", name: "Field registers" }]);
    expect(plan.restoreOrAdd).toContainEqual(expect.objectContaining({
      id: "steel", name: "Site rebar", action: "Restore", destination: "Materials",
    }));
    const next = resetTrackingMetricsToDefaults(db, projectId);
    expect(next.defaultMetricOverrides).toEqual([{ ...steel, group: "Materials" }]);
    db.trackingWorkspaces = [next];
    expect(workspaceTrackingItems(db, projectId).filter(item => item.id === "steel")).toEqual([
      expect.objectContaining({ label: "Site rebar", group: "Materials" }),
    ]);
    expect(trackingDefaultsResetPlan(db, projectId)).toEqual({ removeGroups: [], remove: [], restoreOrAdd: [] });
  });

  it("offers reset when an empty custom group is the only difference", () => {
    const db = createSeed("data:image/png;base64,test");
    const projectId = db.projects[0].id;
    db.trackingWorkspaces.push({ ...siteTrackingWorkspace(db, projectId),
      groups: [{ id: "empty-test", name: "Empty test group", description: "" }],
    });
    expect(trackingDefaultsResetPlan(db, projectId)).toEqual({
      removeGroups: [{ id: "empty-test", name: "Empty test group" }], remove: [], restoreOrAdd: [],
    });
    db.trackingWorkspaces = [resetTrackingMetricsToDefaults(db, projectId)];
    expect(trackingLayout(db, projectId).removedGroups.map(group => group.id)).toContain("empty-test");
    expect(trackingDefaultsResetPlan(db, projectId).removeGroups).toEqual([]);
  });

  it("restores a removed default parent without reactivating its custom children", () => {
    const db = createSeed("data:image/png;base64,test");
    const projectId = db.projects[0].id;
    db.customTrackingDefinitions.push(custom("site-metric", projectId));
    db.trackingWorkspaces.push({
      ...siteTrackingWorkspace(db, projectId),
      hiddenGroups: ["Materials"],
      customItems: [{ definitionId: "site-metric", group: "Materials" }],
    });
    const plan = trackingDefaultsResetPlan(db, projectId);
    expect(plan.remove).toEqual([]);
    expect(plan.restoreOrAdd).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "Materials", kind: "group", action: "Restore" }),
      expect.objectContaining({ id: "steel", kind: "metric", action: "Restore" }),
    ]));
    const next = resetTrackingMetricsToDefaults(db, projectId);
    expect(next.hiddenGroups).not.toContain("Materials");
    expect(next.customItems).toEqual([{ definitionId: "site-metric", group: "Materials", hidden: true }]);
  });

  it("does not change a different site's configuration or expense categories", () => {
    const db = createSeed("data:image/png;base64,test");
    const projectId = db.projects[0].id;
    const otherId = "other-site";
    db.projects.push({ ...db.projects[0], id: otherId, name: "Other site" });
    db.trackingWorkspaces.push({
      ...siteTrackingWorkspace(db, otherId), id: otherId, projectId: otherId,
      hiddenItems: ["steel"],
    });
    const otherSettings = structuredClone(siteTrackingWorkspace(db, otherId));
    const categories = structuredClone(db.accountCategories);
    resetTrackingMetricsToDefaults(db, projectId);
    expect(siteTrackingWorkspace(db, otherId)).toEqual(otherSettings);
    expect(db.accountCategories).toEqual(categories);
  });
});
