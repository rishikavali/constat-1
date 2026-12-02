import { describe, expect, it } from "vitest";
import {
  employeeMetricIds,
  employeeViewMetricIds,
  pathTrackingMetric,
  permittedTrackingItems,
  recordTrackingMetric,
  toggleTrackingGroup,
} from "@/lib/tracking-access";
import { createSeed } from "@/lib/seed";
import { workspaceTrackingItems } from "@/lib/tracking-workspace";
import { Repository } from "@/lib/repository";
import { AuthRepository } from "@/lib/auth-repository";
import type { Access } from "@/lib/auth-models";
const memory = () => {
  let value: string | null = null;
  return {
    read: () => value,
    write: (s: string) => {
      value = s;
    },
  };
};

describe("site employee metric permissions", () => {
  it("requires an explicit active assignment for this employee, company and site", () => {
    const rows = [
      {
        organization_id: "org",
        project_id: "a",
        profile_id: "u",
        status: "active",
        tracking_metric_ids: ["cement"],
      },
    ];
    expect(employeeMetricIds(rows, "org", "a", "u")).toEqual(["cement"]);
    expect(employeeViewMetricIds(rows, "org", "a", "u")).toEqual(["cement"]);
    expect(employeeViewMetricIds([{ ...rows[0], tracking_view_metric_ids: ["cement", "steel"] }], "org", "a", "u")).toEqual(["cement", "steel"]);
    for (const [org, site, user] of [
      ["other", "a", "u"],
      ["org", "b", "u"],
      ["org", "a", "v"],
    ])
      expect(employeeMetricIds(rows, org, site, user)).toEqual([]);
    expect(
      employeeMetricIds([{ ...rows[0], status: "revoked" }], "org", "a", "u"),
    ).toEqual([]);
  });
  it("group selection affects current metrics only and preserves hidden or moved assignments", () => {
    expect(
      toggleTrackingGroup(["custom:one", "steel"], ["cement", "steel"], true),
    ).toEqual(["custom:one", "steel", "cement"]);
    expect(
      toggleTrackingGroup(
        ["custom:one", "steel", "cement"],
        ["steel", "cement"],
        false,
      ),
    ).toEqual(["custom:one"]);
    expect(
      permittedTrackingItems([{ id: "cement" }, { id: "new" }], ["cement"]),
    ).toEqual([{ id: "cement" }]);
    expect(permittedTrackingItems([{ id: "cement" }], [])).toEqual([]);
  });
  it("filters the existing visible navigation with stable IDs, retaining configured names and placements", () => {
    const db = createSeed("data:image/jpeg;base64,test"),
      site = db.projects[0].id;
    const visible = workspaceTrackingItems(db, site);
    const renamed = visible.map((item) =>
      item.id === "cement"
        ? { ...item, label: "Site binder", group: "Accounts" }
        : item,
    );
    expect(permittedTrackingItems(renamed, ["cement"])).toEqual([
      expect.objectContaining({
        id: "cement",
        label: "Site binder",
        group: "Accounts",
      }),
    ]);
    expect(
      permittedTrackingItems(
        renamed.filter((x) => x.id !== "cement"),
        ["cement"],
      ),
    ).toEqual([]);
  });
  it("maps direct URLs and both record stores without changing historical identities", () => {
    expect(pathTrackingMetric("/custom-tracking/abc")).toBe("custom:abc");
    expect(pathTrackingMetric("/accounts")).toBe("accounts");
    expect(pathTrackingMetric("/accounts/history")).toBeNull();
    expect(pathTrackingMetric("/labour")).toBe("labour");
    expect(pathTrackingMetric("/dashboard")).toBeNull();
    expect(
      recordTrackingMetric("customTrackingEntries", { definitionId: "a" }),
    ).toBe("custom:a");
    expect(
      recordTrackingMetric("defaultTrackingEntries", { metricId: "cement" }),
    ).toBe("cement");
    expect(recordTrackingMetric("accounts", { type: "Receipt" })).toBe(
      "accounts",
    );
    expect(
      recordTrackingMetric("transactions", { material: "Fine Aggregate" }),
    ).toBe("fine-aggregate");
  });
  it("checks current grants on every demo save, including stale forms and empty attendance", () => {
    const repo = new Repository(memory());
    let access: Access = { role: "Super Admin", projectIds: [] };
    repo.setAccessProvider(() => access);
    repo.replace(createSeed("data:image/jpeg;base64,test"));
    const record = repo.getSnapshot().labour[0];
    const employee = repo.getSnapshot().employees[0];
    access = {
      role: "Employee",
      projectIds: [record.projectId],
      trackingMetricIds: { [record.projectId]: [] },
    };
    expect(repo.getSnapshot().labour.length).toBeGreaterThan(0);
    expect(() => repo.save("labour", record)).toThrow(
      /Tracking entry permission/,
    );
    access.trackingMetricIds![record.projectId] = ["labour"];
    repo.save("labour", { ...record, count: 0 });
    expect(
      repo.getSnapshot().labour.find((r) => r.id === record.id)?.count,
    ).toBe(0);
    access.trackingMetricIds![record.projectId] = [];
    expect(() => repo.save("labour", record)).toThrow(
      /Tracking entry permission/,
    );
    expect(() => repo.remove("labour", record.id)).toThrow(
      /Tracking entry permission/,
    );
    expect(() => repo.clearAttendance(record.projectId, "2026-10-15")).toThrow(
      /Tracking entry permission/,
    );
    expect(() =>
      repo.saveAttendance(record.projectId, "2026-10-15", []),
    ).toThrow(/Tracking entry permission/);
    expect(() =>
      repo.save("employees", employee),
    ).toThrow(/Tracking entry permission/);
  });
  it("separates no access, view only and edit grants for a demo employee", () => {
    const repo = new Repository(memory());
    let access: Access = { role: "Super Admin", projectIds: [] };
    repo.setAccessProvider(() => access);
    repo.replace(createSeed("data:image/jpeg;base64,test"));
    const record = repo.getSnapshot().labour[0];
    access = { role: "Employee", projectIds: [record.projectId], trackingMetricIds: { [record.projectId]: [] }, trackingViewMetricIds: { [record.projectId]: [] } };
    repo.refreshAccess();
    expect(repo.getSnapshot().labour).toHaveLength(0);
    access.trackingViewMetricIds![record.projectId] = ["labour"];
    repo.refreshAccess();
    expect(repo.getSnapshot().labour.some(row => row.id === record.id)).toBe(true);
    expect(() => repo.save("labour", record)).toThrow(/Tracking entry permission/);
    access.trackingMetricIds![record.projectId] = ["labour"];
    repo.save("labour", { ...record, count: 0 });
    expect(repo.getSnapshot().labour.find(row => row.id === record.id)?.count).toBe(0);
  });
  it("persists explicit demo assignments after reload and prevents employee self-grants", async () => {
    const storage = memory(),
      session = memory();
    const auth = new AuthRepository(storage, session, () => true);
    await auth.hydrate("project-demo");
    await auth.login("superadmin", "Admin@123");
    const employee = auth
      .getSnapshot()
      .users.find((u) => u.role === "employee")!;
    auth.setSiteAccess(employee.id, ["project-demo", "other"]);
    auth.setTrackingAccess(employee.id, "project-demo", [
      "cement",
      "custom:one",
    ]);
    auth.reload();
    await auth.login("siteemployee", "Employee@123");
    expect(auth.getAccess()?.trackingMetricIds).toEqual({
      "project-demo": ["cement", "custom:one"],
      other: [],
    });
    expect(auth.getAccess()?.trackingViewMetricIds).toEqual({
      "project-demo": ["cement", "custom:one"],
      other: [],
    });
    expect(() =>
      auth.setTrackingAccess(employee.id, "project-demo", ["labour"]),
    ).toThrow();
  });
  it("keeps two sites independent through edits, revocation, restoration and reload", async () => {
    const auth = new AuthRepository(memory(), memory(), () => true);
    await auth.hydrate("project-demo");
    await auth.login("superadmin", "Admin@123");
    const employee = auth.getSnapshot().users.find(u => u.role === "employee")!;
    auth.setSiteAccess(employee.id, ["project-demo", "other"]);
    expect(auth.getSnapshot().memberships.find(m => m.userId === employee.id && m.projectId === "other")?.trackingMetricIds ?? []).toEqual([]);
    auth.setTrackingAccess(employee.id, "project-demo", ["accounts"]);
    auth.setTrackingAccess(employee.id, "other", ["cement", "custom:one"]);
    auth.setTrackingAccess(employee.id, "project-demo", ["labour"]);
    auth.setSiteAccess(employee.id, ["other"]);
    expect(auth.getSnapshot().memberships.find(m => m.userId === employee.id && m.projectId === "project-demo")?.trackingMetricIds).toEqual(["labour"]);
    expect(() => auth.setTrackingAccess(employee.id, "project-demo", ["accounts"])).toThrow();
    auth.reload();
    await auth.login("siteemployee", "Employee@123");
    expect(auth.getAccess()?.projectIds).toEqual(["other"]);
    expect(auth.getAccess()?.trackingMetricIds).toEqual({other: ["cement", "custom:one"]});
    await auth.login("superadmin", "Admin@123");
    auth.setSiteAccess(employee.id, ["project-demo", "other"]);
    auth.reload();
    await auth.login("siteemployee", "Employee@123");
    expect(auth.getAccess()?.trackingMetricIds).toEqual({"project-demo": ["labour"], other: ["cement", "custom:one"]});
  });

});
