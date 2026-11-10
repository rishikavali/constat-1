import { describe, expect, it } from "vitest";
import { currentSiteAccess, currentTrackingAccess } from "@/lib/tracking-access-summary";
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
