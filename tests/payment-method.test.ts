import { describe, it, expect } from "vitest";
import { methodConfirmation, methodSnapshot, paymentMethodRestriction, paymentMethodTimingRestriction, paymentMethodCutoff, maskedMethod, sameMethodCycle } from "@/lib/razorpay/payment-method";
import { subscription, payment } from "./fixtures/razorpay";
import type { SiteRenewalState } from "@/lib/site-renewal";
const now = Date.parse("2026-01-10T00:00:00Z");
const site: SiteRenewalState = { projectId: "site", completed: false, reopened: true, hasCompletion: true, periodEnd: "2026-02-01T00:00:00Z", requiresPayment: true, canTrack: true, renewalNeeded: false, billingHold: "active" };
const s = { ...subscription, customer_id: "cust_Fixture", card_mandate_id: "old", payment_method: "card" };
const before = methodSnapshot(s);
const after = { ...s, card_mandate_id: "new" };
const auth = { ...payment, id: "pay_Auth", amount: 500, customer_id: s.customer_id, token_id: "token_New", method: "card", created_at: now / 1000, invoice_id: null };
const token = { id: "token_New", method: "card", recurring: true, recurring_details: { status: "confirmed" }, card: { last4: "1111", network: "Visa" } };
describe("future-renewal method eligibility", () => {
  it("allows only an active paid subscription without changing the cycle", () => {
    expect(paymentMethodRestriction(site, s, "none", now)).toBeNull();
    expect(methodSnapshot(s)).toEqual(before);
  });
  it.each(["paused", "cancelled", "completed", "expired", "created", "authenticated", "pending", "halted"])("does not update or resume %s subscriptions", status => {
    expect(paymentMethodRestriction(site, { ...s, status }, "none", now)).toBeTruthy();
  });
  it.each(["requested", "accepted", "review"])("respects %s cancellation", cancellation => {
    expect(paymentMethodRestriction(site, s, cancellation, now)).toBeTruthy();
  });
  it.each([{ completed: true }, { deleting: true }, { canTrack: false }, { periodEnd: "2026-01-09T00:00:00Z" }, { billingHold: "pausing" as const }, { requiresPayment: false }])("keeps site restriction %o", patch => {
    expect(paymentMethodRestriction({ ...site, ...patch }, s, "none", now)).toBeTruthy();
  });
  it("separates overdue collection from future billing", () => {
    expect(paymentMethodRestriction(site, { ...s, status: "pending" }, "none", now)).toContain("outstanding payment");
  });
  it("blocks unknown binding and scheduled changes", () => {
    for (const patch of [{ card_mandate_id: undefined }, { has_scheduled_changes: true }, { current_start: now / 1000 + 1 }])
      expect(paymentMethodRestriction(site, { ...s, ...patch }, "none", now)).toBeTruthy();
  });
  it("explains an advanced provider cycle without suggesting current site access is lost", () => {
    expect(paymentMethodRestriction(site, { ...s, current_start: now / 1000 + 1 }, "none", now)).toContain("Your separately verified current site access is unchanged");
  });
  it("labels the exact 72-hour boundary as a ConStat safeguard, independent of token age", () => {
    const due = { ...s, charge_at: now / 1000 + 72 * 3600 };
    expect(paymentMethodCutoff(due)).toBe(now);
    expect(paymentMethodTimingRestriction(due, now - 1)).toBeNull();
    for (const time of [now, now + 1]) {
      const message = paymentMethodTimingRestriction(due, time)!;
      expect(message).toContain("ConStat safeguard");
      expect(message).toContain("10 Jan 2026");
      expect(message).toContain("IST");
      expect(message).toContain("no outstanding invoice");
    }
    expect(paymentMethodTimingRestriction({ ...s, charge_at: null }, now)).toContain("not confirmed");
    // An old token does not cause the cutoff; a freshly confirmed new billing
    // date outside the safeguard clears it, subject to other server checks.
    expect(paymentMethodTimingRestriction({ ...due, charge_at: due.charge_at + 86400 }, now)).toBeNull();
  });
});
describe("provider confirmation", () => {
  it("confirms small authorization only after mandate replacement, retaining all cycle values", () => {
    expect(methodConfirmation(before, after, auth, token, now / 1000)).toBe("verified");
    expect(sameMethodCycle(before, methodSnapshot(after))).toBe(true);
    expect(maskedMethod(token)).toBe("Visa •••• 1111");
  });
  it("repeated callbacks make the same decision; no monthly payment or entitlement is synthesized", () => {
    for (let i = 0; i < 3; i++) expect(methodConfirmation(before, after, auth, token, now / 1000)).toBe("verified");
    expect(methodConfirmation(before, after, { ...auth, amount: 299900 }, token, now / 1000)).toBe("pending");
  });
  it.each(["charge_at", "current_start", "current_end", "paid_count", "quantity"] as const)("never confirms unchanged billing when %s changes", key => {
    expect(methodConfirmation(before, { ...after, [key]: after[key]! + 1 }, auth, token, now / 1000)).toBe("review");
  });
  it("rejects another subscription, plan or customer", () => {
    for (const patch of [{ id: "sub_Other" }, { plan_id: "plan_Other" }, { customer_id: "cust_Other" }])
      expect(methodConfirmation(before, { ...after, ...patch }, auth, token, now / 1000)).toBe("review");
  });
  it("waits for authoritative token binding and successful authorization", () => {
    expect(methodConfirmation(before, s, auth, token, now / 1000)).toBe("pending");
    for (const patch of [{ customer_id: "cust_Other" }, { created_at: now / 1000 - 3600 }, { status: "created" }, { token_id: "token_Other" }])
      expect(methodConfirmation(before, after, { ...auth, ...patch }, token, now / 1000)).toBe("pending");
    expect(methodConfirmation(before, after, { ...auth, status: "failed" }, token, now / 1000)).toBe("failed");
    expect(methodConfirmation(before, after, auth, { ...token, recurring_details: { status: "initiated" } }, now / 1000)).toBe("pending");
  });
  it("only returns masked details and does not expose a full UPI handle or account", () => {
    expect(maskedMethod({ ...token, method: "upi", vpa: "private.person@bank" })).toBe("UPI ••••@bank");
    expect(maskedMethod({ ...token, method: "emandate", bank_account: { account_number: "1234567890" } })).toBe("Bank account •••• 7890");
  });
});
