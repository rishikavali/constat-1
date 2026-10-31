import { describe, expect, it } from "vitest";
import { createSeed } from "../src/lib/seed";
import { Repository } from "../src/lib/repository";
import {
  addMissingTrackingDefaults,
  missingTrackingDefaults,
  loadTrackingDefaults,
  siteTrackingWorkspace,
  workspaceTrackingItems,
  trackingWorkspaceSchema,
} from "../src/lib/tracking-workspace";

function setup() {
  let stored: string | null = null;
  const repo = new Repository({
    read: () => stored,
    write: (value) => {
      stored = value;
    },
  });
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  repo.replace(createSeed("data:image/png;base64,test"));
  repo.save("trackingWorkspaces", siteTrackingWorkspace(repo.getSnapshot(), repo.getSnapshot().projects[0].id));
  return repo;
}
describe("site workspace tracking", () => {
  it("re-adds only permanently deleted defaults while preserving soft removals and customization", () => {
    const repo = setup();
    const db = repo.getSnapshot();
    const site = db.projects[0].id;
    const settings = {
      ...siteTrackingWorkspace(db, site),
      hiddenItems: ["steel", "labour"] as ("steel" | "labour")[],
      deletedItems: ["steel"] as ["steel"],
      hiddenGroups: ["Materials", "Accounts"],
      deletedGroups: ["Materials"] as ["Materials"],
      defaultGroupOverrides: [{ id: "Machinery" as const, name: "Equipment", description: "Custom name" }],
    };
    expect(missingTrackingDefaults(settings)).toEqual({ groups: ["Materials"], items: ["steel"] });
    const next = addMissingTrackingDefaults(settings);
    expect(next.hiddenItems).toEqual(["labour"]);
    expect(next.hiddenGroups).toEqual(["Accounts"]);
    expect(next.defaultGroupOverrides).toEqual(settings.defaultGroupOverrides);
    expect(next.customItems).toEqual(settings.customItems);
    expect(addMissingTrackingDefaults(next)).toEqual(next);
    repo.save("trackingWorkspaces", next);
    expect(workspaceTrackingItems(repo.getSnapshot(), site).some((item) => item.id === "steel")).toBe(true);
    expect(workspaceTrackingItems(repo.getSnapshot(), site).some((item) => item.id === "labour")).toBe(false);
    expect(repo.getSnapshot().accounts).toEqual(db.accounts);
    expect(repo.getSnapshot().accountCategories).toEqual(db.accountCategories);
  });
  it("hides a link while preserving records, scopes choices, and restores defaults idempotently", () => {
    const repo = setup();
    const before = structuredClone(repo.getSnapshot());
    const site = before.projects[0].id;
    const settings = {
      ...siteTrackingWorkspace(before, site),
      hiddenItems: ["labour" as const],
    };
    repo.save("trackingWorkspaces", settings);
    expect(
      workspaceTrackingItems(repo.getSnapshot(), site).some(
        (item) => item.id === "labour",
      ),
    ).toBe(false);
    expect(
      workspaceTrackingItems(repo.getSnapshot(), "other-site").some(
        (item) => item.id === "labour",
      ),
    ).toBe(true);
    expect(repo.getSnapshot().labour).toEqual(before.labour);
    repo.save("trackingWorkspaces", loadTrackingDefaults(settings));
    repo.save("trackingWorkspaces", loadTrackingDefaults(settings));
    expect(workspaceTrackingItems(repo.getSnapshot(), site)).toHaveLength(13);
    expect(repo.getSnapshot().trackingWorkspaces).toHaveLength(1);
  });
  it("preserves custom selections and zero-valued entries when restoring defaults", () => {
    const repo = setup();
    const db = repo.getSnapshot();
    const site = db.projects[0].id;
    const stamp = new Date().toISOString();
    repo.save("customTrackingDefinitions", {
      id: "custom-hours",
      projectId: site,
      name: "Pump hours",
      description: "",
      dataType: "number",
      unit: "hours",
      showOnDashboard: true,
      status: "Active",
      createdAt: stamp,
      updatedAt: stamp,
    });
    repo.save("customTrackingEntries", {
      id: "entry",
      projectId: site,
      definitionId: "custom-hours",
      date: "2026-10-11",
      value: "0",
      createdAt: stamp,
      updatedAt: stamp,
    });
    const settings = {
      ...siteTrackingWorkspace(repo.getSnapshot(), site),
      customItems: [
        { definitionId: "custom-hours", group: "Machinery" as const },
      ],
    };
    repo.save("trackingWorkspaces", loadTrackingDefaults(settings));
    expect(workspaceTrackingItems(repo.getSnapshot(), site).at(-1)?.href).toBe(
      "/custom-tracking/custom-hours",
    );
    repo.save("trackingWorkspaces", { ...settings, customItems: [] });
    expect(repo.getSnapshot().customTrackingEntries[0].value).toBe("0");
    expect(repo.getSnapshot().customTrackingDefinitions).toHaveLength(1);
  });
  it("prevents employee configuration, cross-site custom links and duplicate items", () => {
    const repo = setup();
    const site = repo.getSnapshot().projects[0].id;
    const settings = siteTrackingWorkspace(repo.getSnapshot(), site);
    expect(
      trackingWorkspaceSchema.safeParse({
        ...settings,
        hiddenItems: ["work", "work"],
      }).success,
    ).toBe(false);
    expect(() =>
      repo.save("trackingWorkspaces", {
        ...settings,
        customItems: [{ definitionId: "other", group: "Materials" }],
      }),
    ).toThrow("belonging to this site");
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [site],
      allProjects: false,
    }));
    expect(() => repo.save("trackingWorkspaces", settings)).toThrow(
      "Super Admin",
    );
  });
});
