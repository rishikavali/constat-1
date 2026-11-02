import { describe, expect, it } from "vitest";
import { createSeed } from "../src/lib/seed";
import { defaultMetricConfiguration } from "../src/lib/default-tracking";
import { siteTrackingWorkspace } from "../src/lib/tracking-workspace";
import {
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
    expect(all.some((row) => row.id.startsWith("stock:steel:"))).toBe(true);
    expect(visibleDashboardTotalIds(all, null).size).toBe(all.length);
    expect(visibleDashboardTotalIds(all, []).size).toBe(0);
    const dieselOnly = dashboardTotalOptions(db, site, ["diesel"]);
    expect(dieselOnly.map((row) => row.id)).toContain("diesel:cost");
    expect(dieselOnly.some((row) => row.id.startsWith("stock:"))).toBe(false);
    expect([...visibleDashboardTotalIds(dieselOnly, ["diesel:cost", "workforce:present"])]).toEqual(["diesel:cost"]);
    expect(dashboardTotalOptions(db, site, ["attendance"]).some((row) => row.id === "workforce:combined")).toBe(false);
    expect(dashboardTotalOptions(db, site, ["attendance", "labour"]).some((row) => row.id === "workforce:combined")).toBe(true);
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
    expect(total).toMatchObject({ group: "Daily Work", label: "Pump hours", unit: "hours" });
    expect(dashboardTotalOptions(db, site, ["diesel"]).some((row) => row.id === total?.id)).toBe(false);
  });
});
