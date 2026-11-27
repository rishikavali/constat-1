import { describe, expect, it } from "vitest";
import { createDemoSeed, createSeed } from "../src/lib/seed";
import { DEMO_EARTH_WORK_ID } from "../src/lib/demo-sample";
import { defaultMetricConfiguration } from "../src/lib/default-tracking";
import { siteTrackingWorkspace } from "../src/lib/tracking-workspace";
import { visibleTrackingGroups } from "../src/lib/tracking-group-navigation";
import {
  canonicalDashboardTotalId,
  dashboardTotalOptions,
  demoDashboardPreferenceKey,
  visibleDashboardTotalIds,
} from "../src/lib/dashboard-totals";

const seed = () => createSeed("data:image/png;base64,test");

describe("personal Dashboard totals", () => {
  it("keeps the initial eligible totals, honors an intentionally empty choice, and excludes inaccessible saved IDs", () => {
    const db = seed();
    const site = db.projects[0].id;
    const all = dashboardTotalOptions(db, site, null);
    expect(all.some((row) => row.id === "diesel:filled")).toBe(true);
    expect(all.some((row) => row.id.startsWith("summary:default:machinery:") || row.id.startsWith("summary:default:employees:"))).toBe(false);
    expect(all.some((row) => row.id.startsWith("stock:steel:"))).toBe(true);
    expect(visibleDashboardTotalIds(all, null).size).toBe(all.length);
    expect(visibleDashboardTotalIds(all, []).size).toBe(0);
    const dieselOnly = dashboardTotalOptions(db, site, ["diesel"]);
    expect(dieselOnly.map((row) => row.id)).toContain("diesel:cost");
    expect(dieselOnly.some((row) => row.id.startsWith("stock:"))).toBe(false);
    expect([...visibleDashboardTotalIds(dieselOnly, ["diesel:cost", "workforce:present"])]).toEqual(["diesel:cost"]);
    expect(dashboardTotalOptions(db, site, ["attendance"]).some((row) => row.id === "workforce:combined")).toBe(false);
    expect(dashboardTotalOptions(db, site, ["attendance", "labour"]).some((row) => row.id === "workforce:combined")).toBe(true);
    expect(all.some((row) => row.id === "operations:concrete" || row.id === "operations:work")).toBe(false);
    expect(canonicalDashboardTotalId("summary:default:diesel:litres:L")).toBe("diesel:filled");
    expect(visibleDashboardTotalIds(all, ["summary:default:diesel:litres:L"])).toEqual(new Set(["diesel:filled"]));
  });

  it("keeps stable IDs when a configured metric is renamed and separates users and sites in demo storage", () => {
    const db = seed();
    const site = db.projects[0].id;
    const before = dashboardTotalOptions(db, site, null).find((row) => row.id.startsWith("stock:steel:"));
    expect(before).toBeDefined();
    const settings = siteTrackingWorkspace(db, site);
    db.trackingWorkspaces = [{
      ...settings,
      defaultMetricOverrides: [{ ...defaultMetricConfiguration(db, site, "steel"), name: "Rebar steel" }],
    }];
    const after = dashboardTotalOptions(db, site, null).find((row) => row.id === before?.id);
    expect(after?.label).toMatch(/Rebar steel/);
    expect(demoDashboardPreferenceKey("person-a", site)).not.toBe(demoDashboardPreferenceKey("person-b", site));
    expect(demoDashboardPreferenceKey("person-a", site)).not.toBe(demoDashboardPreferenceKey("person-a", "another-site"));
  });

  it("lists an eligible configured custom numeric total with its actual unit and a field-based ID", () => {
    const db = seed();
    const site = db.projects[0].id;
    const stamp = "2026-10-31T00:00:00.000Z";
    db.customTrackingDefinitions.push({
      id: "custom-hours", projectId: site, name: "Pump hours", description: "",
      dataType: "number", unit: "hours", showOnDashboard: true,
      status: "Active", createdAt: stamp, updatedAt: stamp,
    });
    db.trackingWorkspaces = [{
      ...siteTrackingWorkspace(db, site),
      customItems: [{ definitionId: "custom-hours", group: "Daily Work" }],
    }];
    const total = dashboardTotalOptions(db, site, null).find((row) => row.id === "summary:custom-hours:value:hours");
    expect(total).toMatchObject({ group: "Work Log", label: "Pump hours", unit: "hours" });
    expect(dashboardTotalOptions(db, site, ["diesel"]).some((row) => row.id === total?.id)).toBe(false);
    db.customTrackingDefinitions.find((row) => row.id === "custom-hours")!.status = "Inactive";
    expect(dashboardTotalOptions(db, site, null).some((row) => row.id === total?.id)).toBe(false);
  });

  it("offers activity totals but omits a custom register's setup total", () => {
    const db = seed();
    const site = db.projects[0].id;
    const stamp = "2026-11-11T00:00:00.000Z";
    const base = { projectId: site, description: "", dataType: "number" as const, unit: "m³",
      showOnDashboard: true, status: "Active" as const, createdAt: stamp, updatedAt: stamp };
    db.customTrackingDefinitions.push(
      { ...base, id: "bridge-piers", name: "Bridge piers", metricRole: "register" },
      { ...base, id: "concrete-pours", name: "Concrete pours", metricRole: "activity" },
    );
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, site), customItems: [
      { definitionId: "concrete-pours", group: "Daily Work" },
      { definitionId: "bridge-piers", group: "Daily Work" },
    ] }];
    const group = visibleTrackingGroups(db, site, null, true).find(row => row.id === "Daily Work")!;
    expect(group.items.map(row => row.id)).toEqual(["work-log", "custom:bridge-piers", "daily-work-notes", "custom:concrete-pours"]);
    const options = dashboardTotalOptions(db, site, null);
    expect(options.some(row => row.id.startsWith("summary:bridge-piers:"))).toBe(false);
    expect(options.some(row => row.id.startsWith("summary:concrete-pours:"))).toBe(true);
  });

  it("uses active configured groups and sources, current labels, and stable IDs", () => {
    const db = seed();
    const site = db.projects[0].id;
    const before = dashboardTotalOptions(db, site, null);
    const dieselId = before.find((row) => row.id === "diesel:filled")?.id;
    const settings = siteTrackingWorkspace(db, site);
    const diesel = defaultMetricConfiguration(db, site, "diesel");
    db.trackingWorkspaces = [{
      ...settings,
      defaultGroupOverrides: [{ id: "Machinery", name: "Fleet", description: "" }],
      defaultMetricOverrides: [{
        ...diesel,
        name: "Fuel log",
        parameters: diesel.parameters.map((field) => field.id === "litres" ? { ...field, name: "Fuel dispensed (L)" } : field),
      }],
    }];
    const renamed = dashboardTotalOptions(db, site, null).find((row) => row.id === dieselId);
    expect(renamed).toMatchObject({ group: "Fleet", label: "Fuel log · Fuel dispensed", unit: "L" });
    db.trackingWorkspaces[0].hiddenItems = ["diesel"];
    expect(dashboardTotalOptions(db, site, null).some((row) => row.id === dieselId)).toBe(false);
    expect(visibleDashboardTotalIds(dashboardTotalOptions(db, site, null), [dieselId!]).size).toBe(0);
  });

  it("offers one choice when a configured field also powers an existing card", () => {
    const db = seed();
    const site = db.projects[0].id;
    const settings = siteTrackingWorkspace(db, site);
    const diesel = defaultMetricConfiguration(db, site, "diesel");
    db.trackingWorkspaces = [{
      ...settings,
      defaultMetricOverrides: [{
        ...diesel,
        parameters: diesel.parameters.map((field) => field.id === "litres" ? { ...field, showOnDashboard: true } : field),
      }],
    }];
    const options = dashboardTotalOptions(db, site, null);
    expect(options.filter((row) => row.id === "diesel:filled")).toHaveLength(1);
    expect(options.some((row) => row.id === "summary:default:diesel:litres:L")).toBe(false);
  });

  it("offers active permitted Work Sheet items even when their quantity field is not a generic dashboard total", () => {
    const db = createDemoSeed("data:image/png;base64,test");
    const site = db.projects[0].id;
    const id = `work-item:${DEMO_EARTH_WORK_ID}`;
    const all = dashboardTotalOptions(db, site, null);
    expect(all.find(row => row.id === id)).toMatchObject({ group: "Work Log", label: "Earth Work · quantity executed", unit: "m³" });
    expect(all.some(row => row.id.includes(`${DEMO_EARTH_WORK_ID}:${"work_sheet_quantity"}`))).toBe(false);
    expect(visibleDashboardTotalIds(all, null).has(id)).toBe(true);
    expect(visibleDashboardTotalIds(all, []).has(id)).toBe(false);
    expect(dashboardTotalOptions(db, site, ["work-log"]).some(row => row.id === id)).toBe(false);
    expect(dashboardTotalOptions(db, site, [`custom:${DEMO_EARTH_WORK_ID}`]).some(row => row.id === id)).toBe(true);
    db.customTrackingDefinitions.find(row => row.id === DEMO_EARTH_WORK_ID)!.status = "Inactive";
    expect(dashboardTotalOptions(db, site, null).some(row => row.id === id)).toBe(false);
  });
});
