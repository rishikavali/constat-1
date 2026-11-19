import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";
import {
  siteTrackingWorkspace,
  workspaceTrackingItems,
  loadTrackingDefaults,
} from "@/lib/tracking-workspace";
import {
  customMetricSummaries,
  type CustomTrackingDefinition,
} from "@/lib/custom-tracking";
import {
  permittedTrackingItems,
  pathTrackingMetric,
} from "@/lib/tracking-access";
import { todayOnSiteItems } from "@/lib/today-on-site";
import { defaultMetricConfiguration } from "@/lib/default-tracking";
const state = vi.hoisted(() => ({
  db: null as unknown as ReturnType<typeof createSeed>,
  role: "Super Admin",
  mode: "demo",
  selection: { companyId: "company-demo", projectId: "project-demo" },
  readOnly: false,
  trackingMetricIds: null as string[] | null,
}));
vi.mock("@/components/store", () => ({ useStore: () => state }));
vi.mock("@/components/reporting-period", () => ({
  useReportingPeriod: () => ({ from: "2026-10-01", to: "2026-10-31", period: { preset: "30 days" }, outsideBoundary: false }),
  ReportingDateRange: () => null,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
import { WorkActivitiesPage } from "@/components/work-activities";
const site = "project-demo",
  stamp = "2026-10-16T06:00:00Z";
const definition = (id: string, name: string): CustomTrackingDefinition => ({
  id,
  name,
  projectId: site,
  description: "",
  status: "Active",
  dataType: "text",
  unit: "",
  showOnDashboard: false,
  createdAt: stamp,
  updatedAt: stamp,
  parameters: [
    {
      id: "quantity",
      name: "Quantity",
      dataType: "number",
      unit: "m³",
      required: true,
      showOnDashboard: true,
    },
  ],
});
function setup() {
  let raw: string | null = null;
  const repo = new Repository({
    read: () => raw,
    write: (value) => {
      raw = value;
    },
  });
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  const db = createSeed("data:image/png;base64,test");
  db.projects.push({ ...db.projects[0], id: "other-site" });
  repo.replace(db);
  repo.save(
    "trackingWorkspaces",
    siteTrackingWorkspace(repo.getSnapshot(), site),
  );
  state.db = db;
  state.role = "Super Admin";
  state.readOnly = false;
  state.trackingMetricIds = null;
  return repo;
}
const record = (
  id: string,
  definitionId: string,
  value: string,
  date = "2026-10-16",
) => ({
  id,
  projectId: site,
  definitionId,
  value: "",
  values: { quantity: value },
  date,
  createdAt: stamp,
  updatedAt: stamp,
});
describe("individual Daily Work activities", () => {
  it("removes the redundant default from navigation without changing legacy data, routes or configurations", () => {
    const repo = setup(),
      before = structuredClone(repo.getSnapshot());
    expect(
      workspaceTrackingItems(before, site).some((item) => item.id === "work"),
    ).toBe(false);
    expect(
      workspaceTrackingItems(before, "other-site").some(
        (item) => item.id === "work",
      ),
    ).toBe(false);
    repo.save(
      "trackingWorkspaces",
      loadTrackingDefaults(siteTrackingWorkspace(before, site)),
    );
    expect(repo.getSnapshot().workLogs).toEqual(before.workLogs);
    expect(repo.getSnapshot().workActivities).toEqual(before.workActivities);
    expect(pathTrackingMetric("/work")).toBe("work");
    const html = renderToStaticMarkup(
      createElement(WorkActivitiesPage, { projectId: site }),
    );
    expect(html).toContain('href="/work-log?period=30+days"');
    expect(html).toContain("Work Diary");
    expect(html).not.toContain("Add work activity");
    expect(html).not.toContain('href="/work"');
    const legacy = {
      ...defaultMetricConfiguration(before, site, "work"),
      name: "Original site work",
    };
    expect(
      loadTrackingDefaults({
        ...siteTrackingWorkspace(before, site),
        defaultMetricOverrides: [legacy],
      }).defaultMetricOverrides,
    ).toContainEqual(legacy);
    expect(before.workActivities).toEqual(repo.getSnapshot().workActivities);
  });
  it("creates two independently dated metrics, persists on reload and keeps material stock and other sites unchanged", () => {
    const repo = setup(),
      before = structuredClone(repo.getSnapshot());
    repo.saveTrackingMetric(definition("earth", "Earthwork"), "Daily Work");
    repo.saveTrackingMetric(definition("blast", "Blasting"), "Daily Work");
    repo.save("customTrackingEntries", record("e1", "earth", "20"));
    repo.save(
      "customTrackingEntries",
      record("e2", "earth", "10", "2026-10-15"),
    );
    repo.save("customTrackingEntries", record("b1", "blast", "0"));
    repo.reload();
    const db = repo.getSnapshot();
    state.db = db;
    expect(
      workspaceTrackingItems(db, site)
        .filter((item) => item.group === "Daily Work")
        .map((item) => item.label),
    ).toEqual(["Work Sheet", "Work Diary", "Earthwork", "Blasting"]);
    expect(
      db.customTrackingEntries.filter((row) => row.definitionId === "earth"),
    ).toHaveLength(2);
    expect(
      db.customTrackingEntries.filter((row) => row.definitionId === "blast"),
    ).toHaveLength(1);
    expect(customMetricSummaries(db, site, "2026-10-16", "2026-10-16")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: "Earthwork · Quantity", total: 20 }),
        expect.objectContaining({ label: "Blasting · Quantity", total: 0 }),
      ]),
    );
    expect(db.transactions).toEqual(before.transactions);
    expect(db.workLogs).toEqual(before.workLogs);
    expect(
      workspaceTrackingItems(db, "other-site").some((item) =>
        item.id.startsWith("custom:"),
      ),
    ).toBe(false);
    expect(
      todayOnSiteItems(db, site, "2026-10-16").find(
        (item) => item.id === "work",
      ),
    ).toMatchObject({
      recorded: true,
      href: "/work-activities",
      source: "customTracking",
    });
    expect(
      todayOnSiteItems(db, site, "2026-10-14").find(
        (item) => item.id === "work",
      )?.recorded,
    ).toBe(false);
    const html = renderToStaticMarkup(
      createElement(WorkActivitiesPage, { projectId: site }),
    );
    expect(html).toContain('href="/work-log?period=30+days"');
    expect(html).toContain('href="/daily-work-notes?period=30+days"');
    expect(html).not.toContain('href="/custom-tracking/earth"');
    expect(html).not.toContain('href="/custom-tracking/blast"');
  });
  it("keeps a Steel work-output metric separate from Materials inventory Steel", () => {
    const repo = setup();
    repo.saveTrackingMetric(definition("steel-output", "Steel"), "Daily Work");
    repo.reload();
    const items = workspaceTrackingItems(repo.getSnapshot(), site);
    expect(items.find(item => item.id === "custom:steel-output")).toMatchObject({
      label: "Steel", group: "Daily Work", href: "/custom-tracking/steel-output",
    });
    expect(items.find(item => item.id === "steel")).toMatchObject({
      label: "Steel", group: "Materials", href: "/steel",
    });
  });
  it("uses explicit per-activity employee grants and rejects revocation, other-site entry and configuration", () => {
    const repo = setup();
    repo.saveTrackingMetric(definition("earth", "Earthwork"), "Daily Work");
    repo.saveTrackingMetric(definition("blast", "Blasting"), "Daily Work");
    let grants = ["custom:earth"];
    repo.setAccessProvider(() => ({
      role: "Employee",
      projectIds: [site],
      allProjects: false,
      trackingMetricIds: { [site]: grants },
    }));
    repo.save("customTrackingEntries", record("e1", "earth", "3"));
    expect(() =>
      repo.save("customTrackingEntries", record("b1", "blast", "2")),
    ).toThrow();
    expect(() =>
      repo.save("customTrackingEntries", {
        ...record("e2", "earth", "2"),
        projectId: "other-site",
      }),
    ).toThrow();
    expect(() =>
      repo.saveTrackingMetric(definition("new", "Forbidden"), "Daily Work"),
    ).toThrow();
    expect(
      permittedTrackingItems(
        workspaceTrackingItems(repo.getSnapshot(), site),
        grants,
      ).map((item) => item.id),
    ).toEqual(["custom:earth"]);
    grants = [];
    expect(() =>
      repo.save("customTrackingEntries", {
        ...repo.getSnapshot().customTrackingEntries[0],
        values: { quantity: "4" },
      }),
    ).toThrow();
    state.db = repo.getSnapshot();
    state.role = "Employee";
    state.trackingMetricIds = grants;
    const html = renderToStaticMarkup(
      createElement(WorkActivitiesPage, { projectId: site }),
    );
    expect(html).not.toContain("Save activity");
    expect(html).not.toContain('href="/work"');
  });
  it("does not open a new activity editor for read-only or hidden groups", () => {
    const repo = setup();
    state.readOnly = true;
    expect(
      renderToStaticMarkup(
        createElement(WorkActivitiesPage, { projectId: site }),
      ),
    ).not.toContain("Save activity");
    state.readOnly = false;
    repo.save("trackingWorkspaces", {
      ...siteTrackingWorkspace(state.db, site),
      hiddenGroups: ["Daily Work"],
    });
    state.db = repo.getSnapshot();
    expect(
      renderToStaticMarkup(
        createElement(WorkActivitiesPage, { projectId: site }),
      ),
    ).not.toContain("Save activity");
  });
});
