import { describe, expect, it } from "vitest";
import { DEMO_EARTH_WORK_ID, DEMO_PROJECT_ID } from "@/lib/demo-sample";
import { createDemoSeed } from "@/lib/seed";
import { emptyCloudWorkspace, profileWorkValueAccess, workspaceWorkValueAccess,
  type OrganizationMembership, type ProjectMembership } from "@/lib/supabase/workspace";
import { canChangeTrackingAccess, currentSiteAccess, registerAccessCounts } from "@/lib/tracking-access-summary";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import { WHOLE_WORK_SHEET } from "@/lib/whole-work-sheet-access";

describe("saved site access summary", () => {
  const site = DEMO_PROJECT_ID;
  const workItem = `custom:${DEMO_EARTH_WORK_ID}`;

  it("counts combined registers once and ignores hidden, retired and ungranted metrics", () => {
    const db = createDemoSeed("data:image/png;base64,test");
    db.trackingWorkspaces = [{ ...siteTrackingWorkspace(db, site), hiddenItems: ["diesel"] }];
    const grants = {
      viewIds: ["employees", "non-technical-employees", "store-items", "stores", "work-log", workItem,
        "labour", "labour", "attendance", "diesel", "work", "custom:missing"],
      editIds: ["employees", "stores", "store-items", workItem, "labour", "diesel", "machinery"],
    };
    expect(registerAccessCounts(db, site, grants, "writable")).toEqual({ editable: 4, viewOnly: 1 });
    expect(registerAccessCounts(db, site, grants, "readOnly")).toEqual({ editable: 0, viewOnly: 5 });
    expect(registerAccessCounts(db, site, grants, "unavailable")).toEqual({ editable: 0, viewOnly: 0 });
  });

  it("respects the saved whole Work Sheet choice over older item grants", () => {
    const db = createDemoSeed("data:image/png;base64,test");
    const grants = { viewIds: [WHOLE_WORK_SHEET, workItem], editIds: [workItem] };
    expect(registerAccessCounts(db, site, grants, "writable")).toEqual({ editable: 0, viewOnly: 1 });
    expect(registerAccessCounts(db, site, { ...grants, editIds: [WHOLE_WORK_SHEET] }, "writable"))
      .toEqual({ editable: 1, viewOnly: 0 });
  });

  it("uses the staff member's approved role and active site grant independently of the signed-in owner", () => {
    const workspace = emptyCloudWorkspace();
    workspace.authUser = { id: "owner" } as NonNullable<typeof workspace.authUser>;
    const staff = { profile_id: "staff", organization_id: "org", status: "approved", role: "employee",
      can_view_summaries: false } as OrganizationMembership;
    const grant = { profile_id: "staff", organization_id: "org", project_id: site,
      status: "active", view_work_values: true } as ProjectMembership;
    workspace.organizationMemberships = [staff, { ...staff, profile_id: "owner", role: "super_admin" }];
    workspace.projectMemberships = [grant];
    const visible = () => profileWorkValueAccess(workspace, "org", site, "staff");
    expect(workspaceWorkValueAccess(workspace, "org", site)).toBe(true);
    expect(visible()).toBe(false);
    staff.can_view_summaries = true;
    expect(visible()).toBe(true);
    expect(profileWorkValueAccess(workspace, "org", "other", "staff")).toBe(false);
    grant.view_work_values = false;
    expect(visible()).toBe(false);
    grant.view_work_values = true;
    staff.status = "pending";
    expect(visible()).toBe(false);
  });
});

describe("tracking access site restrictions", () => {
  it("allows editing only while the latest site check permits writes", () => {
    expect(canChangeTrackingAccess("writable", false)).toBe(true);
    expect(canChangeTrackingAccess("writable", true)).toBe(false);
    for (const state of ["loading", "error", "readOnly", "unavailable"] as const)
      expect(canChangeTrackingAccess(state, false)).toBe(false);
  });
  it("keeps a history-only site read-only even when it is not marked completed", () => {
    expect(currentSiteAccess({
      projectId: "site-a", completed: false, reopened: false, hasCompletion: false,
      periodEnd: null, requiresPayment: true, canTrack: false,
      renewalNeeded: true, access: "history",
    }, "site-a")).toBe("readOnly");
  });
});
