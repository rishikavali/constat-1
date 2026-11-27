import { describe, expect, it } from "vitest";
import { canChangeTrackingAccess, currentSiteAccess, currentTrackingAccess } from "@/lib/tracking-access-summary";
import { trackingAccessGroups } from "@/lib/tracking-group-navigation";
import { createSeed } from "@/lib/seed";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";

const groups = [
  { id: "Workforce", name: "Site team", items: [
    { id: "attendance", label: "Daily Attendance" },
    { id: "labour", label: "Labour Count" },
  ] },
  { id: "custom", name: "Quality checks", items: [
    { id: "custom:moisture", label: "Moisture reading" },
  ] },
];

describe("saved tracking access summary", () => {
  it("does not count an earlier Daily Work grant as access to current Work Log items", () => {
    const site = "project-demo";
    const db = createSeed("data:image/png;base64,test");
    const settings = siteTrackingWorkspace(db, site);
    const stamp = "2026-11-27T00:00:00Z";
    const workItems = ["EarthWork", "Steel", "Concrete", "Centering", "Piers", "Deck"];
    db.customTrackingDefinitions.push(...workItems.map((name, index) => ({
      id: `work-item-${index}`, projectId: site, name, description: "", dataType: "number" as const,
      unit: "m³", showOnDashboard: false, status: "Active" as const, createdAt: stamp, updatedAt: stamp,
    })));
    db.trackingWorkspaces = [{ ...settings, customItems: workItems.map((_, index) => ({ definitionId: `work-item-${index}`, group: "Daily Work" })) }];
    const groups = trackingAccessGroups(db, site);
    const summary = currentTrackingAccess(groups, { viewIds: ["work"], editIds: [] }, false);
    const current = summary.groups.find(group => group.id === "Daily Work")!;
    expect(current.items).toHaveLength(8);
    expect(current.items.every(item => item.level === "none")).toBe(true);
    expect(summary.groups.find(group => group.id === "earlier:work")?.items)
      .toEqual([{ id: "work", label: "Earlier Daily Work records", level: "view" }]);
    expect(summary.counts.view).toBe(1);
    expect(summary.retainedCount).toBe(0);
  });
  it("counts each enabled metric once and reports hidden or older grants separately", () => {
    const listed = currentTrackingAccess([...groups, groups[0]], {
      viewIds: ["attendance", "attendance", "custom:hidden", "work", "work"], editIds: ["attendance", "work"],
    }, false);
    expect(listed.counts).toEqual({ edit: 1, view: 0, none: 2 });
    expect(listed.retainedCount).toBe(2);
  });
  it("allows grant editing only while the latest site check permits writes", () => {
    expect(canChangeTrackingAccess("writable", false)).toBe(true);
    expect(canChangeTrackingAccess("writable", true)).toBe(false);
    for (const state of ["loading", "error", "readOnly", "unavailable"] as const) {
      expect(canChangeTrackingAccess(state, false)).toBe(false);
    }
  });
  it("shows saved edit permission as view-only for an active history-only site", () => {
    const siteAccess = currentSiteAccess({
      projectId: "site-a", completed: false, reopened: false, hasCompletion: false,
      periodEnd: null, requiresPayment: true, canTrack: false,
      renewalNeeded: true, access: "history",
    }, "site-a");
    expect(siteAccess).toBe("readOnly");
    const summary = currentTrackingAccess(groups, {
      viewIds: ["attendance"], editIds: ["attendance"],
    }, siteAccess === "readOnly");
    expect(summary.counts).toEqual({ edit: 0, view: 1, none: 2 });
    expect(summary.groups[0].items[0]).toMatchObject({ label: "Daily Attendance", level: "view" });
  });

  it("uses the saved view grant before edit and applies site read-only restrictions", () => {
    const saved = {
      viewIds: ["attendance", "custom:moisture"],
      editIds: ["attendance", "labour"],
    };
    const active = currentTrackingAccess(groups, saved, false);
    expect(active.counts).toEqual({ edit: 1, view: 1, none: 1 });
    expect(active.groups[0].items.map(item => item.level)).toEqual(["edit", "none"]);
    expect(active.groups[1].items[0]).toMatchObject({ label: "Moisture reading", level: "view" });

    const readOnly = currentTrackingAccess(groups, saved, true);
    expect(readOnly.counts).toEqual({ edit: 0, view: 2, none: 1 });
    expect(readOnly.groups[0].items.map(item => item.level)).toEqual(["view", "none"]);
  });

  it("does not change until the saved grant snapshot changes", () => {
    const saved = { viewIds: ["attendance"], editIds: [] };
    const draft = { viewIds: ["attendance", "labour"], editIds: ["labour"] };
    expect(currentTrackingAccess(groups, saved, false).counts).toEqual({ edit: 0, view: 1, none: 2 });
    expect(currentTrackingAccess(groups, draft, false).counts).toEqual({ edit: 1, view: 1, none: 1 });
    expect(currentTrackingAccess(groups, saved, false).counts).toEqual({ edit: 0, view: 1, none: 2 });
  });

  it("uses active site groups and configured metric names", () => {
    const site = "project-demo";
    const db = createSeed("data:image/png;base64,test");
    const settings = siteTrackingWorkspace(db, site);
    db.customTrackingDefinitions.push({
      id: "custom-moisture", projectId: site, name: "Moisture reading", description: "",
      dataType: "number", unit: "%", showOnDashboard: false, status: "Active",
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      parameters: [{ id: "moisture", name: "Moisture", dataType: "number", unit: "%", required: true, showOnDashboard: false }],
    });
    db.trackingWorkspaces = [{
      ...settings,
      defaultMetricOverrides: [{ ...defaultMetricConfiguration(db, site, "steel"), name: "Rebar" }],
      groups: [{ id: "quality", name: "Quality checks", description: "" }],
      customItems: [{ definitionId: "custom-moisture", group: "quality", hidden: false }],
    }];
    const listed = currentTrackingAccess(trackingAccessGroups(db, site), {
      viewIds: ["steel", "custom:custom-moisture"], editIds: ["steel"],
    }, false);
    expect(listed.groups.find(group => group.id === "Materials")?.items)
      .toContainEqual({ id: "steel", label: "Rebar", level: "edit" });
    expect(listed.groups.find(group => group.id === "quality")?.items)
      .toContainEqual({ id: "custom:custom-moisture", label: "Moisture reading", level: "view" });
  });
});
