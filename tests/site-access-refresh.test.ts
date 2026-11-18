import { afterEach, expect, it, vi } from "vitest";
import { entitlementFingerprint, notifySiteAccessChanged, onSiteAccessChanged } from "../src/lib/site-access-refresh";
import { expireCachedSiteAccess, nextAccessCheck, renewalState, siteHistoryMessage, stalledRenewalEligible, type SiteRenewalState } from "../src/lib/site-renewal";
const state: SiteRenewalState = { projectId: "site-a", completed: false, reopened: false, hasCompletion: false, periodEnd: null,
  requiresPayment: true, canTrack: false, renewalNeeded: true, access: "history" };
afterEach(() => vi.unstubAllGlobals());
it("invalidates the affected site only, without fabricating paid access; unsubscribes cleanly", () => {
  vi.stubGlobal("window", new EventTarget());
  const calls: string[] = [];
  const stop = onSiteAccessChanged(site => { if (site === "site-a") calls.push(site); });
  notifySiteAccessChanged("site-b"); expect(calls).toEqual([]);
  notifySiteAccessChanged("site-a"); expect(calls).toEqual(["site-a"]);
  stop(); notifySiteAccessChanged("site-a"); expect(calls).toHaveLength(1);
});
it("only changes the entitlement fingerprint when access evidence changes", () => {
  const paid = { status: "paid", effective_slots: 1, period_end: "2026-10-29T18:30:00Z", requires_payment: true, subscription_status: "active" };
  expect(entitlementFingerprint(paid)).toBe(entitlementFingerprint({ ...paid, ...{ subscription_status: "cancelled" } }));
  expect(entitlementFingerprint(paid)).not.toBe(entitlementFingerprint({ ...paid, status: "refund_review", effective_slots: 0 }));
  expect(entitlementFingerprint(paid)).not.toBe(entitlementFingerprint({ ...paid, period_end: "2026-11-29T18:30:00Z" }));
});
it("explains refund suspension and scheduled paid time without calling it expired or granting early access", () => {
  const actual = renewalState({ ...state, accessReason: "refund_review", nextPeriodStart: "2026-10-28T18:30:00Z" }, "site-a");
  expect(siteHistoryMessage(actual)).toContain("suspended for refund review");
  expect(siteHistoryMessage(actual)).toContain("29 Oct 2026");
  expect(siteHistoryMessage(actual)).toContain("does not grant access before then");
  expect(actual.canTrack).toBe(false);
});
it("keeps expired history visible, distinct from completed construction", () => {
  expect(siteHistoryMessage(state)).toContain("read-only history");
  expect(siteHistoryMessage(state)).toContain("verified renewal payment");
  expect(state.completed).toBe(false);
});
it("offers stalled renewal only for an expired writable site without paid coverage or refund review", () => {
  const expired = { ...state, accessReason: "no_current_period" as const, billingHold: "active" as const };
  expect(stalledRenewalEligible(expired)).toBe(true);
  expect(stalledRenewalEligible({ ...expired, canTrack: true, renewalNeeded: false })).toBe(false);
  expect(stalledRenewalEligible({ ...expired, nextPeriodStart: "2026-12-01T00:00:00Z" })).toBe(false);
  expect(stalledRenewalEligible({ ...expired, accessReason: "refund_review" })).toBe(false);
  expect(stalledRenewalEligible({ ...expired, completed: true })).toBe(false);
});
it("rejects invalid scheduled timestamps and unknown access reasons", () => {
  expect(() => renewalState({ ...state, nextPeriodStart: "bad" }, "site-a")).toThrow();
  expect(() => renewalState({ ...state, accessReason: "paid-anyway" }, "site-a")).toThrow();
});
it("rechecks ordinary and reopened sites at expiry or the next verified start without a timer loop", () => {
  const now = Date.parse("2026-10-16T00:00:00Z");
  const periodEnd = "2026-10-16T01:00:00Z";
  expect(nextAccessCheck({ ...state, periodEnd }, now)).toBe(3_600_000);
  expect(nextAccessCheck({ ...state, nextPeriodStart: periodEnd }, now)).toBe(3_600_000);
  expect(nextAccessCheck({ ...state, periodEnd: "2026-10-15T00:00:00Z" }, now)).toBeNull();
  expect(nextAccessCheck({ ...state, periodEnd: "2099-01-01T00:00:00Z" }, now)).toBe(2_147_483_647);
});
it("expires a cached grant exactly at the boundary, without granting a future period or changing another site", () => {
  const end = Date.parse("2026-10-29T18:30:00Z");
  const paid = { ...state, access: "covered", canTrack: true, renewalNeeded: false, periodEnd: new Date(end).toISOString() };
  expect(expireCachedSiteAccess(paid, end - 1)).toBe(paid);
  expect(expireCachedSiteAccess(paid, end)).toMatchObject({ access: "history", canTrack: false, periodEnd: null, completed: false });
  expect(expireCachedSiteAccess({ ...paid, nextPeriodStart: paid.periodEnd }, end).canTrack).toBe(false);
  const other = { ...paid, projectId: "site-b", periodEnd: new Date(end + 1000).toISOString() };
  expect(expireCachedSiteAccess(other, end)).toBe(other);
  expect(expireCachedSiteAccess({ ...paid, periodEnd: null }, end).canTrack).toBe(false);
  const completed = { ...paid, completed: true, canTrack: false, access: "completed" };
  expect(expireCachedSiteAccess(completed, end)).toBe(completed);
});

it('finishes Add Site only for server-confirmed current paid access',async()=>{
 const {verifiedSitePayment}=await import('../src/lib/site-access-refresh');
 const now=Date.parse('2026-10-16T00:00:00Z');const paid={status:'paid',effective_slots:1,period_end:'2026-11-16T00:00:00Z'};
 expect(verifiedSitePayment(paid,now)).toBe(true);
 for(const status of ['pending','authenticated','failed','refund_review','future','expired'])expect(verifiedSitePayment({...paid,status},now)).toBe(false);
 expect(verifiedSitePayment({...paid,effective_slots:0},now)).toBe(false);
 expect(verifiedSitePayment({...paid,period_end:new Date(now).toISOString()},now)).toBe(false);
});
