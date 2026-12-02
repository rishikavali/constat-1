import { describe, expect, it } from "vitest";
import { canChangeTrackingAccess, currentSiteAccess } from "@/lib/tracking-access-summary";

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
