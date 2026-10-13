import { describe, expect, it } from "vitest";
import { Repository } from "../src/lib/repository";
import { createSeed } from "../src/lib/seed";
import {
  loadTrackingDefaults,
  siteTrackingWorkspace,
  workspaceTrackingItems,
} from "../src/lib/tracking-workspace";
import {
  trackingLayout,
  setMetricRemoved,
  restoreTrackingMetric,
} from "../src/lib/tracking-removal";
const site = "project-demo";
function setup() {
  let saved: string | null = null;
  const repo = new Repository({
    read: () => saved,
    write: (s) => {
      saved = s;
    },
  });
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  repo.replace(createSeed("data:image/png;base64,test"));
  repo.save("projects", {
    ...repo.getSnapshot().projects[0],
    id: "other-site",
    name: "Other",
  });
  const stamp = new Date().toISOString();
  repo.save("trackingWorkspaces", {
    ...siteTrackingWorkspace(repo.getSnapshot(), site),
    groups: [{ id: "blasting", name: "Blasting", description: "" }],
  });
  for (const id of ["drilling", "explosives", "pump"]) {
    repo.saveTrackingMetric(
      {
        id,
        projectId: site,
        name: id,
        description: "",
        dataType: "number",
        unit: "kg",
        showOnDashboard: true,
        status: "Active",
        createdAt: stamp,
        updatedAt: stamp,
      },
      id === "pump" ? "Machinery" : "blasting",
    );
    repo.save("customTrackingEntries", {
      id: id + "-entry",
      projectId: site,
      definitionId: id,
      date: "2026-10-13",
      value: "0",
      createdAt: stamp,
      updatedAt: stamp,
    });
  }
  return repo;
}
function removeGroup(repo: Repository, group: string) {
  repo.save("trackingWorkspaces", {
    ...siteTrackingWorkspace(repo.getSnapshot(), site),
    hiddenGroups: [group],
  });
}
describe("removed tracking items", () => {
  it("keeps removed groups and their recorded children out of active views and nests them in the archive", () => {
    const repo = setup();
    const before = repo.getSnapshot().customTrackingEntries;
    removeGroup(repo, "blasting");
    const layout = trackingLayout(repo.getSnapshot(), site);
    expect(layout.active.map((g) => g.name)).not.toContain("Blasting");
    expect(layout.removedGroups[0].items.map((item) => item.label)).toEqual([
      "drilling",
      "explosives",
    ]);
    expect(
      workspaceTrackingItems(repo.getSnapshot(), site).some(
        (item) => item.label === "drilling",
      ),
    ).toBe(false);
    expect(repo.getSnapshot().customTrackingEntries).toEqual(before);
  });
  it("removes individual rows and restores one child with its parent without restoring siblings", () => {
    const repo = setup();
    const originalOrder = siteTrackingWorkspace(repo.getSnapshot(), site).customItems.map((item) => item.definitionId);
    removeGroup(repo, "blasting");
    const child = trackingLayout(repo.getSnapshot(), site).removedGroups[0]
      .items[0];
    repo.save(
      "trackingWorkspaces",
      restoreTrackingMetric(repo.getSnapshot(), site, child),
    );
    const layout = trackingLayout(repo.getSnapshot(), site);
    expect(
      layout.active
        .find((group) => group.id === "blasting")
        ?.items.filter((item) => !item.hidden)
        .map((item) => item.label),
    ).toEqual(["drilling"]);
    expect(layout.removedMetrics.map((item) => item.label)).toEqual([
      "explosives",
    ]);
    expect(repo.getSnapshot().customTrackingEntries).toHaveLength(3);
    expect(siteTrackingWorkspace(repo.getSnapshot(), site).customItems.map((item) => item.definitionId)).toEqual(originalOrder);
  });
  it("loads defaults while keeping custom items from a removed default group archived", () => {
    const repo = setup();
    removeGroup(repo, "Machinery");
    repo.save(
      "trackingWorkspaces",
      loadTrackingDefaults(siteTrackingWorkspace(repo.getSnapshot(), site)),
    );
    const layout = trackingLayout(repo.getSnapshot(), site);
    expect(
      layout.active
        .find((g) => g.id === "Machinery")
        ?.items.filter((item) => !item.hidden)
        .map((item) => item.label),
    ).toEqual(["Diesel Log", "Machinery"]);
    expect(layout.removedMetrics.map((item) => item.label)).toContain("pump");
    expect(repo.getSnapshot().customTrackingEntries).toHaveLength(3);
  });
  it("permanently deletes a custom group and only its records, preserving other metrics and sites", () => {
    const repo = setup();
    removeGroup(repo, "blasting");
    const target = { kind: "group" as const, id: "blasting" };
    const plan = repo.previewTrackingDeletion(site, target);
    expect(plan.recordCount).toBe(2);
    repo.permanentlyDeleteTracking(site, target, plan.signature);
    expect(
      repo.getSnapshot().customTrackingDefinitions.map((row) => row.id),
    ).toEqual(["pump"]);
    expect(
      repo.getSnapshot().customTrackingEntries.map((row) => row.value),
    ).toEqual(["0"]);
    expect(
      trackingLayout(repo.getSnapshot(), site).groups.some(
        (g) => g.id === "blasting",
      ),
    ).toBe(false);
    expect(repo.getSnapshot().projects).toHaveLength(2);
    expect(
      workspaceTrackingItems(repo.getSnapshot(), "other-site"),
    ).toHaveLength(13);
  });
  it("deletes machinery with diesel dependencies, keeps reports, and never changes another site's data", () => {
    const repo = setup();
    const db = repo.getSnapshot();
    const before = db.diesel.length;
    repo.save("machines", {
      ...db.machines[0],
      id: "other-machine",
      projectId: "other-site",
    });
    repo.save("diesel", {
      ...db.diesel[0],
      id: "other-diesel",
      machineId: "other-machine",
      projectId: "other-site",
    });
    const item = trackingLayout(repo.getSnapshot(), site)
      .groups.flatMap((g) => g.items)
      .find((item) => item.id === "machinery")!;
    repo.save(
      "trackingWorkspaces",
      setMetricRemoved(
        siteTrackingWorkspace(repo.getSnapshot(), site),
        item,
        true,
      ),
    );
    const target = { kind: "metric" as const, id: "machinery" };
    const plan = repo.previewTrackingDeletion(site, target);
    expect(plan.recordCount).toBe(before + db.machines.length);
    repo.permanentlyDeleteTracking(site, target, plan.signature);
    expect(repo.getSnapshot().diesel.map((row) => row.id)).toEqual([
      "other-diesel",
    ]);
    expect(repo.getSnapshot().machines.map((row) => row.id)).toEqual([
      "other-machine",
    ]);
    expect(repo.getSnapshot().issues).toHaveLength(db.issues.length);
    expect(repo.getSnapshot().issues.every((row) => !row.machineId)).toBe(true);
    expect(
      trackingLayout(repo.getSnapshot(), site)
        .groups.flatMap((g) => g.items)
        .some((item) => item.id === "machinery"),
    ).toBe(false);
  });
  it("treats Inventory as a derived view and Steel as consumption only", () => {
    const repo = setup();
    const db = repo.getSnapshot();
    for (const id of ["inventory", "steel"]) {
      const item = trackingLayout(repo.getSnapshot(), site)
        .groups.flatMap((g) => g.items)
        .find((row) => row.id === id)!;
      repo.save(
        "trackingWorkspaces",
        setMetricRemoved(
          siteTrackingWorkspace(repo.getSnapshot(), site),
          item,
          true,
        ),
      );
      const target = { kind: "metric" as const, id };
      const plan = repo.previewTrackingDeletion(site, target);
      if (id === "inventory") expect(plan.recordCount).toBe(0);
      repo.permanentlyDeleteTracking(site, target, plan.signature);
      if (id === "inventory")
        expect(repo.getSnapshot().transactions).toEqual(db.transactions);
    }
    expect(
      repo
        .getSnapshot()
        .transactions.some(
          (row) => row.material === "Steel" && row.type === "Consumed",
        ),
    ).toBe(false);
    expect(
      repo
        .getSnapshot()
        .transactions.some(
          (row) => row.material === "Steel" && row.type === "Received",
        ),
    ).toBe(true);
  });
  it("rejects active targets, stale confirmation, employees and cross-site targets atomically", () => {
    const repo = setup();
    const target = { kind: "metric" as const, id: "custom:drilling" };
    expect(() => repo.previewTrackingDeletion(site, target)).toThrow(
      "Remove this item",
    );
    removeGroup(repo, "blasting");
    const plan = repo.previewTrackingDeletion(site, target);
    repo.save("customTrackingEntries", {
      ...repo.getSnapshot().customTrackingEntries[0],
      value: "5",
      updatedAt: "2026-10-13T12:00:00Z",
    });
    expect(() =>
      repo.permanentlyDeleteTracking(site, target, plan.signature),
    ).toThrow("changed");
    expect(() => repo.previewTrackingDeletion("other-site", target)).toThrow(
      "Remove this item",
    );
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [site],
      allProjects: false,
    }));
    expect(() => repo.previewTrackingDeletion(site, target)).toThrow(
      "Super Admin",
    );
    expect(() =>
      repo.permanentlyDeleteTracking(site, target, plan.signature),
    ).toThrow("Super Admin");
    expect(repo.getSnapshot().customTrackingDefinitions).toHaveLength(3);
  });
});
