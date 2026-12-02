import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSeed } from "@/lib/seed";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
import { trackingLayout } from "@/lib/tracking-removal";
import {
  builtInMetricRoles,
  hasActivitySummary,
  trackingAccessGroups,
  sidebarTrackingGroups,
  trackingGroupHref,
  trackingGroupIdFromPath,
  trackingMetricRole,
  visibleTrackingGroups,
} from "@/lib/tracking-group-navigation";
import { WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED } from "@/lib/work-sheet";
import { trackingItems } from "@/lib/tracking-workspace";

const state = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createSeed>,
  role: "Super Admin",
  canViewSummaries: true,
  summaryAccess: "allowed",
  trackingMetricIds: null as string[] | null,
  ready: true,
  error: "",
  mode: "demo",
  selection: { companyId: "company-demo", projectId: "project-demo" },
  selectWorkspace: vi.fn(),
}));
vi.mock("@/components/store", () => ({ useStore: () => state }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/tracking-groups/Materials",
}));
vi.mock("@/components/account-menu", () => ({ AccountMenu: () => null }));
import { AppShell } from "@/components/app-shell";
import { TrackingGroupPage } from "@/components/tracking-group-page";
import { ReportingPeriodProvider } from "@/components/reporting-period";

const site = "project-demo";
const navigation = () =>
  visibleTrackingGroups(
    state.db,
    site,
    state.trackingMetricIds,
    state.role === "Super Admin",
  );
const renderGroup = (groupId: string) =>
  renderToStaticMarkup(
    createElement(ReportingPeriodProvider, {
      actorId: "admin", companyId: state.selection.companyId, projectId: site, mode: "demo",
    }, createElement(TrackingGroupPage, { projectId: site, groupId })),
  );

beforeEach(() => {
  state.db = createSeed("data:image/png;base64,test");
  state.role = "Super Admin";
  state.trackingMetricIds = null;
});

describe("tracking group main pages", () => {
  it("assigns every built-in a stable role and keeps Stores as one destination", () => {
    expect(Object.keys(builtInMetricRoles).toSorted()).toEqual(trackingItems.map(item => item.id).toSorted());
    expect(trackingMetricRole(state.db, site, "machinery")).toBe("register");
    expect(trackingMetricRole(state.db, site, "employees")).toBe("register");
    expect(trackingMetricRole(state.db, site, "work-log")).toBe("register");
    expect(trackingMetricRole(state.db, site, "stores")).toBe("register");
    expect(hasActivitySummary(state.db, site, "stores")).toBe(true);
    for (const id of ["diesel", "daily-machinery-usage", "attendance", "labour", "steel", "cement", "accounts", "daily-work-notes", "issues"])
      expect(trackingMetricRole(state.db, site, id)).toBe("activity");
    expect(navigation().find(group => group.id === "Site Operations")!.items.filter(item => item.id === "stores")).toHaveLength(1);
  });
  it("puts stable register IDs before activity logs without changing routes or same-role order", () => {
    const machinery = navigation().find(group => group.id === "Machinery")!;
    expect(machinery.items.map(item => item.id)).toEqual(["machinery", "diesel", "daily-machinery-usage"]);
    expect(trackingLayout(state.db, site).groups.find(group => group.id === "Machinery")!.items.map(item => item.id))
      .toEqual(["machinery", "diesel", "daily-machinery-usage"]);
    const workforce = navigation().find(group => group.id === "Attendance")!;
    expect(workforce.items.map(item => item.id)).toEqual(["employees", "non-technical-employees", "attendance", "labour"]);
    const operations = navigation().find(group => group.id === "Site Operations")!;
    expect(operations.items.map(item => item.id)).toEqual(["stores", "issues"]);
  });
  it("gives renamed default groups their stable routes and IDs", () => {
    expect(navigation().map((group) => group.name)).toEqual([
      "Machinery",
      "Workforce",
      "Materials",
      "Accounts",
      "Work Log",
      "Site Operations",
    ]);
    for (const group of navigation()) {
      expect(trackingGroupIdFromPath(group.href)).toBe(group.id);
    }
    expect(trackingGroupHref("Attendance")).toBe("/tracking-groups/Attendance");
    expect(trackingGroupHref("Daily Work")).toBe("/work-activities");
    expect(trackingGroupIdFromPath("/tracking-groups/%E0%A4")).toBe("");
    expect(trackingGroupIdFromPath("/tracking-groups/a/b")).toBe("");
  });

  it("renders separate group links and chevrons while preserving metric routes and Settings", () => {
    const html = renderToStaticMarkup(createElement(AppShell));
    for (const group of navigation()) {
      expect(html).toContain(`href="${group.href}"`);
      expect(html).toContain(
        `aria-label="Expand ${group.name}"`,
      );
    }
    expect(html).toContain('href="/cement"');
    expect(html.match(/href="\/custom-tracking"/g)).toHaveLength(1);
    expect(renderGroup("Materials")).not.toContain('href="/custom-tracking"');
    expect(html).not.toContain("Activities &amp; history");
    expect(html).not.toContain('href="/tracking-groups/settings"');
  });

  it("uses current custom group names, custom metrics and effective default placement for this site only", () => {
    const db = state.db;
    const stamp = "2026-10-16T06:00:00Z";
    db.customTrackingDefinitions.push({
      id: "drilling",
      projectId: site,
      name: "Drilling",
      description: "",
      status: "Active",
      dataType: "number",
      unit: "holes",
      showOnDashboard: false,
      createdAt: stamp,
      updatedAt: stamp,
    });
    db.trackingWorkspaces = [
      {
        ...siteTrackingWorkspace(db, site),
        groups: [
          { id: "blasting", name: "Excavation", description: "Site work" },
        ],
        customItems: [
          { definitionId: "drilling", group: "blasting", hidden: false },
        ],
        defaultMetricOverrides: [
          {
            ...defaultMetricConfiguration(db, site, "cement"),
            name: "Bag stock",
            group: "blasting",
          },
        ],
      },
    ];
    const group = navigation().find((group) => group.id === "blasting")!;
    expect(group.items.map((item) => item.label)).toEqual([
      "Bag stock",
      "Drilling",
    ]);
    expect(group.href).toBe("/tracking-groups/blasting");
    expect(renderGroup("blasting")).toContain(
      'href="/custom-tracking/drilling?period=Today&amp;reportSite=project-demo"',
    );
    expect(renderGroup("blasting")).toContain("Excavation");
    expect(renderGroup("Materials")).not.toContain("Bag stock");
    expect(
      visibleTrackingGroups(db, "other-site", null, true).some(
        (group) => group.id === "blasting",
      ),
    ).toBe(false);
  });

  it("limits employee group pages to permitted visible metrics and denies empty, hidden and unknown groups", () => {
    state.role = "Employee";
    state.trackingMetricIds = ["cement", "steel", "diesel"];
    state.db.trackingWorkspaces = [
      {
        ...siteTrackingWorkspace(state.db, site),
        hiddenItems: ["steel"],
        hiddenGroups: ["Machinery"],
      },
    ];
    expect(navigation().map((group) => group.id)).toEqual(["Materials"]);
    const html = renderGroup("Materials");
    expect(html).toContain('href="/cement?period=Today&amp;reportSite=project-demo"');
    expect(html).not.toMatch(/href="\/steel[?"]/);
    expect(html).not.toContain("Manage Metrics");
    for (const id of ["Machinery", "Accounts", "unknown"])
      expect(renderGroup(id)).toContain("Tracking group unavailable");
    state.trackingMetricIds = [];
    expect(renderGroup("Materials")).toContain("Tracking group unavailable");
  });

  it("keeps empty groups reachable for the Super Admin and changes no records", () => {
    state.db.trackingWorkspaces = [
      {
        ...siteTrackingWorkspace(state.db, site),
        groups: [{ id: "empty", name: "New group", description: "" }],
      },
    ];
    const before = structuredClone(state.db);
    expect(renderGroup("empty")).toContain("No active metrics in this group");
    expect(renderGroup("empty")).not.toContain('href="/custom-tracking"');
    expect(navigation().find((group) => group.id === "empty")?.items).toEqual(
      [],
    );
    expect(state.db).toEqual(before);
  });

  it("uses exactly the sidebar groups and metrics, with work items represented by Work Sheet", () => {
    const db = state.db;
    const stamp = "2026-10-16T06:00:00Z";
    db.customTrackingDefinitions.push({
      id: "foundation-work", projectId: site, name: "Foundation pour", description: "",
      status: "Active", dataType: "number", unit: "m³", showOnDashboard: false,
      createdAt: stamp, updatedAt: stamp,
      parameters: [
        { id: WORK_QUANTITY, name: "Quantity", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
        { id: WORK_REMARKS, name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
        { id: WORK_REMOVED, name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
      ],
    });
    db.trackingWorkspaces = [{
      ...siteTrackingWorkspace(db, site),
      groups: [{ id: "site-quality", name: "Site quality", description: "" }],
      customItems: [{ definitionId: "foundation-work", group: "Daily Work" }],
      defaultMetricOverrides: [{ ...defaultMetricConfiguration(db, site, "cement"), name: "Site binder", group: "site-quality" }],
      hiddenItems: ["diesel"],
    }];
    const before = structuredClone(db);
    const groups = trackingAccessGroups(db, site);
    const outline = (rows: typeof groups) => rows.map(({ id, name, items }) => ({ id, name, items: items.map(({ id, label }) => ({ id, label })) }));
    expect(outline(groups)).toEqual(outline(sidebarTrackingGroups(db, site, null, true)));
    expect(groups.find(group => group.id === "Daily Work")?.items.map(item => item.label)).toEqual(["Work Sheet", "Work Diary"]);
    expect(groups.find(group => group.id === "Daily Work")?.items[0].members).toEqual([
      { id: "work-log", label: "Work Sheet" }, { id: "custom:foundation-work", label: "Foundation pour" },
    ]);
    expect(groups.find(group => group.id === "Attendance")?.items.map(item => item.label)).toEqual(["Employees", "Daily Attendance", "Labour Count / Day"]);
    expect(groups.find(group => group.id === "Attendance")?.items[0].members.map(item => item.id)).toEqual(["employees", "non-technical-employees"]);
    expect(groups.find(group => group.id === "Site Operations")?.items[0].members.map(item => item.id)).toEqual(["store-items", "stores"]);
    expect(groups.find(group => group.id === "site-quality")?.items[0]).toMatchObject({ id: "cement", label: "Site binder" });
    expect(groups.flatMap(group => group.items).some(item => item.id === "diesel")).toBe(false);
    expect(groups.some(group => group.id === "earlier:work")).toBe(false);
    expect(trackingAccessGroups(db, "other-site").some(group => group.id === "site-quality")).toBe(false);
    expect(db).toEqual(before);
    db.trackingWorkspaces[0].customItems[0].hidden = true;
    expect(trackingAccessGroups(db, site).find(group => group.id === "Daily Work")?.items[0].members.map(item => item.id)).toEqual(["work-log", "custom:foundation-work"]);
  });

  it("keeps Employees reachable with either category grant, without duplicating navigation", () => {
    for (const grants of [["employees"], ["non-technical-employees"], ["employees", "non-technical-employees"]]) {
      const groups = sidebarTrackingGroups(state.db, site, grants, false);
      const employees = groups.flatMap(group => group.items).filter(item => item.href === "/employees");
      expect(employees).toHaveLength(1);
      expect(employees[0].label).toBe("Employees");
      expect(employees[0].members.map(item => item.id)).toEqual(grants);
    }
  });

  it("includes both Employees grants in the editor when the sidebar hides one category", () => {
    const db = state.db;
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, site), hiddenItems: ["employees"] }];
    const employees = trackingAccessGroups(db, site).flatMap(group => group.items).find(item => item.id === "employees");
    expect(employees?.members.map(item => item.id)).toEqual(["employees", "non-technical-employees"]);
  });
});
