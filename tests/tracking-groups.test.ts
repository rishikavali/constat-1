import { describe, expect, it } from "vitest";
import { Repository } from "../src/lib/repository";
import { createSeed } from "../src/lib/seed";
import {
  loadTrackingDefaults,
  siteTrackingWorkspace,
  trackingWorkspaceSchema,
  workspaceTrackingGroups,
  workspaceTrackingItems,
} from "../src/lib/tracking-workspace";
import { trackingWorkspaceFromRow } from "../src/lib/supabase/operations";
import type { CustomTrackingDefinition } from "../src/lib/custom-tracking";

const stamp = "2026-10-12T10:00:00Z";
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
  return repo;
}
function metric(id: string, projectId: string): CustomTrackingDefinition {
  return {
    id,
    projectId,
    name: id,
    description: "",
    status: "Active",
    dataType: "number",
    unit: "kg",
    showOnDashboard: true,
    createdAt: stamp,
    updatedAt: stamp,
  };
}
function addGroup(repo: Repository, site: string) {
  const settings = {
    ...siteTrackingWorkspace(repo.getSnapshot(), site),
    groups: [
      {
        id: "blasting-group",
        name: "Blasting",
        description: "Site blasting records",
      },
    ],
  };
  repo.save("trackingWorkspaces", settings);
  return settings;
}
describe("site tracking groups", () => {
  it("creates one independent group with multiple metrics, preserving existing default placements", () => {
    const repo = setup();
    const site = repo.getSnapshot().projects[0].id;
    repo.saveTrackingMetric(metric("Pump hours", site), "Machinery");
    addGroup(repo, site);
    expect(
      workspaceTrackingGroups(siteTrackingWorkspace(repo.getSnapshot(), site)),
    ).toHaveLength(7);
    expect(
      workspaceTrackingItems(repo.getSnapshot(), site).filter(
        (item) => item.group === "blasting-group",
      ),
    ).toHaveLength(0);
    repo.saveTrackingMetric(metric("Drilling", site), "blasting-group");
    repo.saveTrackingMetric(metric("Explosives", site), "blasting-group");
    const settings = siteTrackingWorkspace(repo.getSnapshot(), site);
    expect(settings.groups).toHaveLength(1);
    expect(
      settings.customItems.find((item) => item.definitionId === "Pump hours")
        ?.group,
    ).toBe("Machinery");
    expect(
      workspaceTrackingItems(repo.getSnapshot(), site)
        .filter((item) => item.group === "blasting-group")
        .map((item) => item.href),
    ).toEqual(["/custom-tracking/Drilling", "/custom-tracking/Explosives"]);
  });
  it("hides and restores a group without restoring individually hidden metrics or losing recorded zero", () => {
    const repo = setup();
    const site = repo.getSnapshot().projects[0].id;
    addGroup(repo, site);
    repo.saveTrackingMetric(metric("Drilling", site), "blasting-group");
    repo.saveTrackingMetric(metric("Explosives", site), "blasting-group");
    repo.save("customTrackingEntries", {
      id: "entry",
      projectId: site,
      definitionId: "Drilling",
      date: "2026-10-12",
      value: "0",
      createdAt: stamp,
      updatedAt: stamp,
    });
    const settings = siteTrackingWorkspace(repo.getSnapshot(), site);
    const individuallyHidden = {
      ...settings,
      customItems: settings.customItems.map((item) => ({
        ...item,
        hidden: item.definitionId === "Explosives",
      })),
    };
    repo.save("trackingWorkspaces", {
      ...individuallyHidden,
      hiddenGroups: ["blasting-group"],
    });
    expect(
      workspaceTrackingItems(repo.getSnapshot(), site).filter(
        (item) => item.group === "blasting-group",
      ),
    ).toHaveLength(0);
    repo.save("trackingWorkspaces", {
      ...individuallyHidden,
      hiddenGroups: [],
    });
    expect(
      workspaceTrackingItems(repo.getSnapshot(), site)
        .filter((item) => item.group === "blasting-group")
        .map((item) => item.label),
    ).toEqual(["Drilling"]);
    expect(repo.getSnapshot().customTrackingEntries[0].value).toBe("0");
  });
  it("load defaults restores default groups and retains custom group visibility, metrics and records", () => {
    const repo = setup();
    const site = repo.getSnapshot().projects[0].id;
    const settings = addGroup(repo, site);
    const hidden = {
      ...settings,
      hiddenGroups: ["Machinery", "blasting-group"],
      hiddenItems: ["work" as const],
    };
    repo.save("trackingWorkspaces", loadTrackingDefaults(hidden));
    repo.save(
      "trackingWorkspaces",
      loadTrackingDefaults(siteTrackingWorkspace(repo.getSnapshot(), site)),
    );
    const restored = siteTrackingWorkspace(repo.getSnapshot(), site);
    expect(restored.groups).toEqual(settings.groups);
    expect(restored.hiddenGroups).toEqual(["blasting-group"]);
    expect(restored.hiddenItems).toEqual([]);
  });
  it("rejects duplicate names, missing groups and removing a group that still has metric placements", () => {
    const repo = setup();
    const site = repo.getSnapshot().projects[0].id;
    const settings = addGroup(repo, site);
    for (const name of ["Blasting", " machinery ", "Site Settings"]) {
      expect(
        trackingWorkspaceSchema.safeParse({
          ...settings,
          groups: [
            ...settings.groups,
            { id: "another", name, description: "" },
          ],
        }).success,
      ).toBe(false);
    }
    expect(() =>
      repo.saveTrackingMetric(metric("bad", site), "missing-group"),
    ).toThrow("belonging to this site");
    expect(repo.getSnapshot().customTrackingDefinitions).toHaveLength(0);
    repo.saveTrackingMetric(metric("Drilling", site), "blasting-group");
    expect(() =>
      repo.save("trackingWorkspaces", {
        ...siteTrackingWorkspace(repo.getSnapshot(), site),
        groups: [],
      }),
    ).toThrow("belonging to this site");
  });
  it("keeps groups site-specific and denies employee configuration", () => {
    const repo = setup();
    const db = repo.getSnapshot();
    const site = db.projects[0].id;
    addGroup(repo, site);
    const other = { ...db.projects[0], id: "other-site", name: "Other site" };
    repo.save("projects", other);
    expect(
      workspaceTrackingGroups(
        siteTrackingWorkspace(repo.getSnapshot(), other.id),
      ),
    ).toHaveLength(6);
    expect(() =>
      repo.saveTrackingMetric(metric("Drilling", other.id), "blasting-group"),
    ).toThrow("belonging to this site");
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [site],
      allProjects: false,
    }));
    expect(() =>
      repo.save(
        "trackingWorkspaces",
        siteTrackingWorkspace(repo.getSnapshot(), site),
      ),
    ).toThrow("Super Admin");
    expect(() =>
      repo.saveTrackingMetric(metric("Drilling", site), "blasting-group"),
    ).toThrow("Super Admin");
  });
  it("round-trips cloud group metadata without changing metric placement", () => {
    const result = trackingWorkspaceFromRow({
      defaults_version: 2,
      id: "site",
      project_id: "site",
      organization_id: "org",
      tracking_groups: [
        { id: "group", name: "Blasting", description: "Notes" },
      ],
      hidden_groups: ["group"],
    deleted_groups: [],
    deleted_items: [],
      hidden_items: [],
      custom_items: [{ definitionId: "metric", group: "group", hidden: false }],
      created_at: stamp,
      updated_at: stamp,
      created_by: null,
      updated_by: null,
    });
    expect(result.groups?.[0].name).toBe("Blasting");
    expect(result.hiddenGroups).toEqual(["group"]);
    expect(result.customItems[0].group).toBe("group");
  });
});
