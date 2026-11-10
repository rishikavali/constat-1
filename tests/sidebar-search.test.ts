import { describe, expect, it } from "vitest";
import { createSeed } from "@/lib/seed";
import { searchSidebarGroups, trackingSearchEmptyMessage } from "@/lib/sidebar-search";
import {
  siteTrackingWorkspace,
  workspaceTrackingGroups,
  workspaceTrackingItems,
} from "@/lib/tracking-workspace";
import { defaultMetricConfiguration } from "@/lib/default-tracking";

function fixture() {
  const db = createSeed("data:image/jpeg;base64,test");
  const site = db.projects[0].id;
  const navigation = (projectId = site) => {
    const items = workspaceTrackingItems(db, projectId);
    return [
      {
        id: "dashboard",
        label: "",
        items: [{ label: "Dashboard", href: "/dashboard" }],
      },
      ...workspaceTrackingGroups(siteTrackingWorkspace(db, projectId))
        .filter((g) => !g.hidden)
        .map((g) => ({
          id: g.id,
          label: g.name,
          items: items.filter((i) => i.group === g.id),
        })),
      {
        id: "settings",
        label: "Settings",
        items: [{ label: "Manage Metrics", href: "/custom-tracking" }],
      },
    ];
  };
  return { db, site, navigation };
}
const visibleTracking = (groups: ReturnType<typeof searchSidebarGroups>) =>
  groups.filter((g) => !g.hidden && !["dashboard", "settings"].includes(g.id));

describe("sidebar group and metric search", () => {
  it("distinguishes an unassigned site from a search with no matches", () => {
    expect(trackingSearchEmptyMessage("", true, [])).toBe(
      "No tracking access assigned for this site. Ask your site administrator for access.",
    );
    expect(trackingSearchEmptyMessage("steel", true, [])).toBe("No matching groups or metrics");
    expect(trackingSearchEmptyMessage("", true, ["attendance"])).toBe("No active tracking groups or metrics for this site.");
  });
  it("matches a group case-insensitively with surrounding spaces and keeps all visible metrics", () => {
    const { navigation } = fixture();
    const result = visibleTracking(
      searchSidebarGroups(navigation(), "  mAtErIaLs  "),
    );
    expect(result.map((g) => g.label)).toEqual(["Materials"]);
    expect(result[0].items.map((i) => i.label)).toEqual([
      "Steel",
      "Cement",
      "Fine Aggregate",
      "Coarse Aggregate",
    ]);
  });
  it("reveals Cement under its current parent with only matching metrics", () => {
    const { navigation } = fixture();
    const result = visibleTracking(searchSidebarGroups(navigation(), "cement"));
    expect(result.map((g) => g.label)).toEqual(["Materials"]);
    expect(result[0].items.map((i) => i.label)).toEqual(["Cement"]);
  });
  it("supports partial metric matches and preserves their original order", () => {
    const { navigation } = fixture();
    const result = visibleTracking(
      searchSidebarGroups(navigation(), "  AGGREG  "),
    );
    expect(result[0].items.map((i) => i.label)).toEqual([
      "Fine Aggregate",
      "Coarse Aggregate",
    ]);
  });
  it("uses configured default names, custom names and effective placement for the selected site only", () => {
    const { db, site, navigation } = fixture();
    const stamp = new Date().toISOString();
    const definition = {
      id: "drilling",
      projectId: site,
      name: "Bore holes",
      description: "",
      status: "Active" as const,
      dataType: "number" as const,
      unit: "holes",
      showOnDashboard: false,
      createdAt: stamp,
      updatedAt: stamp,
    };
    db.customTrackingDefinitions.push(definition, {
      ...definition,
      id: "other-metric",
      projectId: "other-site",
      name: "Other bore holes",
    });
    db.trackingWorkspaces = [
      {
        ...siteTrackingWorkspace(db, site),
        groups: [{ id: "blasting", name: "Excavation", description: "" }],
        customItems: [
          { definitionId: definition.id, group: "blasting", hidden: false },
        ],
        defaultGroupOverrides: [
          { id: "Accounts", name: "Site costs", description: "" },
        ],
        defaultMetricOverrides: [
          {
            ...defaultMetricConfiguration(db, site, "cement"),
            name: "Bag stock",
            group: "Accounts",
          },
        ],
      },
    ];
    const cement = visibleTracking(searchSidebarGroups(navigation(), "bag"));
    expect(cement.map((g) => g.label)).toEqual(["Site costs"]);
    expect(cement[0].items.map((i) => i.label)).toEqual(["Bag stock"]);
    expect(
      visibleTracking(searchSidebarGroups(navigation(), "cement")),
    ).toEqual([]);
    const custom = visibleTracking(searchSidebarGroups(navigation(), "bore"));
    expect(custom.map((g) => g.label)).toEqual(["Excavation"]);
    expect(custom[0].items.map((i) => i.label)).toEqual(["Bore holes"]);
    expect(
      visibleTracking(searchSidebarGroups(navigation("other-site"), "bag")),
    ).toEqual([]);
  });
  it("does not reintroduce hidden items and keeps non-tracking navigation visible for no matches", () => {
    const { db, site, navigation } = fixture();
    db.trackingWorkspaces = [
      { ...siteTrackingWorkspace(db, site), hiddenItems: ["cement"] },
    ];
    const result = searchSidebarGroups(navigation(), "cement");
    expect(visibleTracking(result)).toEqual([]);
    expect(result.filter((g) => !g.hidden).map((g) => g.id)).toEqual([
      "dashboard",
      "settings",
    ]);
    expect(
      visibleTracking(searchSidebarGroups(navigation(), "no-such-item")),
    ).toEqual([]);
  });
  it("clears filtering without mutating the loaded navigation or its order", () => {
    const { navigation } = fixture();
    const groups = navigation(),
      before = structuredClone(groups);
    searchSidebarGroups(groups, "cement");
    const cleared = searchSidebarGroups(groups, "   ");
    expect(
      cleared.map((g) => ({ id: g.id, label: g.label, items: g.items })),
    ).toEqual(before);
    expect(cleared.every((g) => !g.hidden)).toBe(true);
    expect(groups).toEqual(before);
  });
});
