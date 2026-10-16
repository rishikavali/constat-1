import { expect, it } from "vitest";
import { cancellationAccessMessage, projectAssignmentRestriction, type SiteRenewalState } from "../src/lib/site-renewal";

const paid: SiteRenewalState = { projectId: "fixture", completed: false, reopened: false, hasCompletion: false,
  periodEnd: "2026-10-28T18:30:00Z", requiresPayment: true, canTrack: true, renewalNeeded: false };

it("explains continued permitted operations until the original expiry in IST", () => {
  const message = cancellationAccessMessage(paid);
  expect(message).toContain("29 Oct 2026, 12:00 am IST");
  expect(message).toContain("Adding employees, assigning Project access, and creating or editing records remain available within your permissions");
  expect(message).toContain("further tracking requires a verified renewal payment");
  expect(message).toContain("does not issue a refund");
  expect(projectAssignmentRestriction(paid)).toBeNull();
});
it("keeps completion immediately read-only even with remaining paid time", () => {
  const completed = { ...paid, completed: true, canTrack: false };
  expect(cancellationAccessMessage(completed)).toContain("separately marked completed and stays read-only");
  expect(projectAssignmentRestriction(completed)).toContain("Completed site");
});
it("never promises access for a separately refunded, expired or future-only period", () => {
  for (const accessReason of ["refund_review", "scheduled", "no_current_period"] as const) {
    const state = { ...paid, canTrack: false, renewalNeeded: true, periodEnd: null, accessReason,
      nextPeriodStart: "2026-10-28T18:30:00Z" };
    const message = cancellationAccessMessage(state);
    expect(message).toContain("does not grant access before then");
    expect(message).toContain("read-only history");
    expect(message).not.toContain("remain available within your permissions");
    expect(projectAssignmentRestriction(state)).not.toBeNull();
    if (accessReason === "refund_review") expect(message).toContain("separately recorded refund");
  }
});
it("does not infer access while the shared guard is loading", () => {
  expect(cancellationAccessMessage(null)).toContain("being checked");
});
