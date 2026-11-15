import { beforeEach, expect, it, vi } from "vitest";
import { saveProjectAssignment } from "../src/lib/supabase/projects";
import { projectAssignmentRestriction, replacementRestriction, renewalMessage, type SiteRenewalState } from "../src/lib/site-renewal";

const covered: SiteRenewalState = { projectId: "site", completed: false, reopened: true, hasCompletion: true,
  periodEnd: "2026-10-28T18:30:00Z", requiresPayment: true, canTrack: true, renewalNeeded: false };
const refund: SiteRenewalState = { ...covered, periodEnd: null, canTrack: false, renewalNeeded: true,
  accessReason: "refund_review", nextPeriodStart: "2026-10-28T18:30:00Z" };
const input = { organizationId: "company", projectId: "site", profileId: "employee", enabled: true, actorId: "owner" };
const query = { insert: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn() };
const client = { rpc: vi.fn(), from: vi.fn() };
const db = client as unknown as Parameters<typeof saveProjectAssignment>[0];
beforeEach(() => {
  vi.resetAllMocks();
  client.rpc.mockResolvedValue({ data: covered, error: null });
  client.from.mockReturnValue(query);
  for (const fn of [query.insert, query.update, query.eq, query.select]) fn.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({ data: { id: "membership" }, error: null });
});

it("saves an eligible site's exact employee assignment without granting tracking metrics", async () => {
  await saveProjectAssignment(db, input);
  expect(client.rpc).toHaveBeenCalledWith("project_renewal_status", { target_project_id: "site" });
  expect(query.insert).toHaveBeenCalledWith({ organization_id: "company", project_id: "site", profile_id: "employee", status: "active", granted_by: "owner", tracking_metric_ids: [], tracking_view_metric_ids: [] });
  expect(query.select).toHaveBeenCalledWith("id");
});
it("updates only the supplied site/company/employee and preserves metric grants", async () => {
  await saveProjectAssignment(db, { ...input, enabled: false, existingId: "membership" });
  expect(query.update).toHaveBeenCalledWith({ status: "revoked", granted_at: expect.any(String) });
  expect(query.eq.mock.calls).toEqual([["id", "membership"], ["organization_id", "company"], ["project_id", "site"], ["profile_id", "employee"]]);
});
it("rechecks an already-open form and blocks suspended, future, expired and completed sites", async () => {
  for (const data of [refund, { ...refund, accessReason: "scheduled" }, { ...refund, nextPeriodStart: null, accessReason: "no_current_period" }, { ...covered, completed: true, canTrack: false }]) {
    client.rpc.mockResolvedValue({ data, error: null });
    await expect(saveProjectAssignment(db, input)).rejects.toThrow();
  }
  expect(client.from).not.toHaveBeenCalled();
});
it("fails closed for lookup failure or mismatched site state", async () => {
  client.rpc.mockResolvedValueOnce({ data: null, error: { message: "denied" } });
  await expect(saveProjectAssignment(db, input)).rejects.toThrow("No assignment was changed");
  client.rpc.mockResolvedValueOnce({ data: { ...covered, projectId: "other-site" }, error: null });
  await expect(saveProjectAssignment(db, input)).rejects.toThrow();
  expect(client.from).not.toHaveBeenCalled();
});
it("never reports success when RLS rejects or filters the write", async () => {
  query.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
  await expect(saveProjectAssignment(db, { ...input, existingId: "membership" })).rejects.toThrow("was not saved");
  query.maybeSingle.mockResolvedValueOnce({ data: null, error: { message: "RLS" } });
  await expect(saveProjectAssignment(db, input)).rejects.toThrow("was not saved");
});
it("explains the actual refund hold without promising access or offering duplicate checkout", () => {
  expect(renewalMessage(refund)).toContain("suspended for refund review");
  expect(renewalMessage(refund)).toContain("29 Oct 2026");
  expect(renewalMessage(refund)).not.toContain("Tracking is available");
  expect(projectAssignmentRestriction(refund)).toContain("site-data changes (including Project access) are unavailable");
  expect(replacementRestriction(refund)).toContain("Renewal checkout is currently unavailable");
  expect(replacementRestriction({ ...refund, accessReason: "scheduled" })).toContain("future paid period");
  expect(replacementRestriction({ ...refund, accessReason: "no_current_period", nextPeriodStart: null })).toBeNull();
  expect(projectAssignmentRestriction(covered)).toBeNull();
});
