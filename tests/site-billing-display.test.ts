import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { siteBillingDisplay, type SubscriptionDetails } from "../src/lib/site-billing-display";
import type { SiteRenewalState } from "../src/lib/site-renewal";
import { SiteBillingSummary } from "../src/components/site-billing-summary";

const now = Date.parse("2026-10-17T06:00:00Z");
const paid: SiteRenewalState = { projectId: "site-a", completed: false, reopened: true, hasCompletion: true,
  canTrack: true, requiresPayment: true, renewalNeeded: false, access: "covered",
  periodEnd: "2026-11-15T18:30:00Z", billingHold: "active" };
const renewing: SubscriptionDetails = { result: "status", subscriptionStatus: "active", cancellation: "none", nextRenewal: paid.periodEnd };
const display = (site: Partial<SiteRenewalState> = {}, subscription: Partial<SubscriptionDetails> = {}) =>
  siteBillingDisplay({ ...paid, ...site }, { ...renewing, ...subscription }, now);

describe("shared customer billing state", () => {
  it("shows HLB-PRED's confirmed resumption as Active with its confirmed next payment", () => {
    const result = display();
    expect(result).toMatchObject({ label: "Active", attention: false, refreshUseful: false, action: "Manage subscription", nextPayment: paid.periodEnd });
    expect(result.detail).toBe("Next payment 16 Nov 2026, 12:00 am IST.");
    expect(renderToStaticMarkup(createElement(SiteBillingSummary, { display: result }))).not.toMatch(/resume|Renew site|warning/);
  });
  it("accepted cancellation overrides active provider status and next charge", () => {
    expect(display({}, { cancellation: "accepted" })).toMatchObject({ label: "Renewal cancelled", accessEnd: paid.periodEnd });
    expect(display({}, { cancellation: "accepted" }).nextPayment).toBeUndefined();
  });
  it.each(["requested", "review"])("never labels %s cancellation accepted", cancellation => {
    expect(display({}, { cancellation })).toMatchObject({ label: "Cancellation awaiting confirmation", refreshUseful: true });
    expect(display({}, { cancellation }).nextPayment).toBeUndefined();
  });
  it("completion is read-only even during a paid period with active provider status", () => {
    expect(display({ completed: true, canTrack: false, billingHold: "paused" })).toMatchObject({ label: "Completed — read-only", action: "Renew site", accessEnd: paid.periodEnd });
    expect(display({ completed: true }).nextPayment).toBeUndefined();
  });
  it.each(["pausing", "resuming", "ending"] as const)("shows unconfirmed %s accurately without leaking internal errors", billingHold => {
    const result = display({ billingHold, canTrack: false, billingHoldError: "internal subscription id and SQL details" });
    expect(result.label).toBe("Billing confirmation pending — read-only");
    expect(result.detail).not.toContain("internal");
    expect(result.nextPayment).toBeUndefined();
  });
  it("a free site's past billing metadata does not create a renewal warning", () => {
    expect(display({ requiresPayment: false, periodEnd: null }, { cancellation: "accepted" })).toMatchObject({ label: "Free access", detail: "No subscription required.", attention: false });
  });
  it("locks the display at expiry even if cached access and provider status are active", () => {
    const result = siteBillingDisplay(paid, renewing, Date.parse(paid.periodEnd!));
    expect(result).toMatchObject({ label: "Expired — read-only", action: "Renew site", refreshUseful: true });
    expect(result.nextPayment).toBeUndefined();
  });
  it("future coverage and refund restrictions do not become current access", () => {
    expect(display({ canTrack: false, periodEnd: null, nextPeriodStart: "2026-11-15T18:30:00Z" }).label).toBe("Paid access scheduled — read-only");
    expect(display({ canTrack: false, periodEnd: null, accessReason: "refund_review" }).label).toBe("Payment restricted — read-only");
  });
  it("authorization alone is pending, not paid", () => {
    expect(display({ canTrack: false, periodEnd: null, access: "uncovered" }, { subscriptionStatus: "authenticated" })).toMatchObject({ label: "Payment pending — read-only", action: "Continue payment" });
  });
  it("keeps payment difficulties separate from remaining paid time", () => {
    expect(display({}, { subscriptionStatus: "halted" })).toMatchObject({ label: "Payment needs attention", accessEnd: paid.periodEnd, refreshUseful: true });
  });
  it("does not invent next-payment dates from access expiry or an old hold", () => {
    const result = siteBillingDisplay(paid, null, now);
    expect(result.label).toBe("Active");
    expect(result.nextPayment).toBeUndefined();
    expect(result.refreshUseful).toBe(true);
  });
  it("keeps deletion and site-specific restrictions ahead of provider metadata", () => {
    expect(display({ deleting: true }).label).toBe("Deletion pending — read-only");
    const other = { ...paid, projectId: "site-b", canTrack: false, periodEnd: null, access: "history" };
    expect(siteBillingDisplay(other, renewing, now).label).toBe("Expired — read-only");
    expect(display().label).toBe("Active");
  });
});
