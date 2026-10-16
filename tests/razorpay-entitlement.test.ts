import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { entitlementFacts, reconcileTestCharge, type TestEntitlementStore } from "@/lib/razorpay/entitlement";
import type { TestCharge } from "@/lib/supabase/razorpay-test.types";
import * as f from "./fixtures/razorpay";

const now = Date.parse("2026-01-02T00:00:00Z");
const charge: TestCharge = { payment_id: f.payment.id, invoice_id: f.invoice.id, link_id: f.link.id,
  first_event_id: "evt_unit", amount_paise: 299900, currency: "INR",
  period_start: "2026-01-01T00:00:00Z", period_end: "2026-02-01T00:00:00Z", verified_at: "2026-01-01T00:00:10Z" };
const scope = { subscriptionId: f.subscription.id, planId: f.plan.id };
const facts = (overrides: Partial<typeof f.payment> = {}) => entitlementFacts(f.link, charge, f.subscription, f.plan, f.invoice, { ...f.payment, ...overrides }, now);

describe("fresh evidence to Test Mode entitlement", () => {
  it("keeps a fresh replacement's full provider period across an unpaid gap and a delayed webhook", () => {
    const start = Date.parse("2026-11-04T18:30:00Z") / 1000; // 5 Nov IST
    const end = Date.parse("2026-12-04T18:30:00Z") / 1000; // 5 Dec IST
    const next = { ...f.link, replaces_link_id: "old-link", created_at: new Date(start * 1000).toISOString() };
    const invoice = { ...f.invoice, billing_start: start, billing_end: end, paid_at: start };
    const subscription = { ...f.subscription, created_at: start, current_start: start, current_end: end };
    const paid = { ...charge, period_start: new Date(start * 1000).toISOString(), period_end: new Date(end * 1000).toISOString() };
    const result = entitlementFacts(next, paid, subscription, f.plan, invoice, f.payment, start * 1000 + 3 * 86400000);
    expect(result).toMatchObject({ invoice: { start, end } });
    // Reusing the expired 29 October cycle would predate this replacement.
    const oldStart = Date.parse("2026-10-28T18:30:00Z") / 1000;
    expect(() => entitlementFacts(next, { ...paid, period_start: new Date(oldStart * 1000).toISOString() },
      subscription, f.plan, { ...invoice, billing_start: oldStart }, f.payment, start * 1000)).toThrow("period");
  });
  let store: TestEntitlementStore;
  const provider = { subscription: vi.fn(), plan: vi.fn(), invoice: vi.fn(), payment: vi.fn() };
  beforeEach(() => {
    vi.resetAllMocks();
    store = { charge: vi.fn().mockResolvedValue(charge), link: vi.fn().mockResolvedValue(f.link),
      latestCharge: vi.fn(), settle: vi.fn().mockResolvedValue("settled") };
    provider.subscription.mockResolvedValue(f.subscription); provider.plan.mockResolvedValue(f.plan);
    provider.invoice.mockResolvedValue(f.invoice); provider.payment.mockResolvedValue(f.payment);
  });
  const run = () => reconcileTestCharge(f.payment.id, store, provider, scope, f.link.organization_id, () => now);

  it("uses exact saved evidence and fresh GETs before one atomic RPC; keeps sensitive payload fields out", async () => {
    provider.payment.mockResolvedValue({ ...f.payment, email: "do-not-store@example.test", card: { number: "never-store" } });
    expect(await run()).toBe("settled");
    expect(provider.payment).toHaveBeenCalledWith(charge.payment_id);
    expect(provider.invoice).toHaveBeenCalledWith(charge.invoice_id);
    expect(store.settle).toHaveBeenCalledExactlyOnceWith(charge.payment_id, facts(), new Date(now).toISOString());
    expect(JSON.stringify(vi.mocked(store.settle).mock.calls)).not.toContain("never-store");
    expect(JSON.stringify(vi.mocked(store.settle).mock.calls)).not.toContain("do-not-store");
  });

  it.each(["missing", "company", "site", "plan", "quantity", "authorization", "invoice", "amount", "period", "uncaptured"])("blocks %s without settlement", async mismatch => {
    if (mismatch === "missing") vi.mocked(store.charge).mockResolvedValue(null);
    if (mismatch === "company") vi.mocked(store.link).mockResolvedValue({ ...f.link, organization_id: "other-company" });
    if (mismatch === "site") provider.subscription.mockResolvedValue({ ...f.subscription, notes: { ...f.subscription.notes, constat_test_sites: "wrong" } });
    if (mismatch === "plan") provider.plan.mockResolvedValue({ ...f.plan, item: { currency: "INR", amount: 10000 } });
    if (mismatch === "quantity") provider.subscription.mockResolvedValue({ ...f.subscription, quantity: 2 });
    if (mismatch === "authorization") provider.payment.mockResolvedValue({ ...f.payment, status: "authorized" });
    if (mismatch === "uncaptured") provider.payment.mockResolvedValue({ ...f.payment, captured: false });
    if (mismatch === "invoice") provider.invoice.mockResolvedValue({ ...f.invoice, status: "issued" });
    if (mismatch === "amount") provider.payment.mockResolvedValue({ ...f.payment, amount: 100 });
    if (mismatch === "period") provider.invoice.mockResolvedValue({ ...f.invoice, billing_end: f.invoice.billing_end! + 1000000 });
    await expect(run()).rejects.toThrow(); expect(store.settle).not.toHaveBeenCalled();
  });

  it("cannot adopt the earlier localhost checkout or an unapproved subscription", async () => {
    vi.mocked(store.link).mockResolvedValue({ ...f.link, subscription_id: "sub_OldLocalhost" });
    await expect(run()).rejects.toThrow("outside");
    expect(provider.payment).not.toHaveBeenCalled(); expect(store.settle).not.toHaveBeenCalled();
  });
  it.each([1, 299900])("passes a confirmed refund of %i as evidence for the shared database policy", async amount => {
    provider.payment.mockResolvedValue({ ...f.payment, amount_refunded: amount, status: amount === 299900 ? "refunded" : "captured" });
    await run();
    expect(store.settle).toHaveBeenCalledWith(charge.payment_id, expect.objectContaining({ payment: expect.objectContaining({ refunded: amount }) }), expect.any(String));
    expect(() => facts({ amount_refunded: -1 })).toThrow();
    expect(() => facts({ amount_refunded: 299901 })).toThrow();
  });
  it.each(["pending", "halted", "cancelled", "completed"])("%s never supplies an invented paid period", async status => {
    provider.subscription.mockResolvedValue({ ...f.subscription, status, current_end: 9999999999 });
    await run();
    expect(store.settle).toHaveBeenCalledWith(charge.payment_id, expect.objectContaining({
      subscription_status: status, invoice: expect.objectContaining({ end: f.invoice.billing_end }),
    }), expect.any(String));
  });
  it("blocks incomplete provider reads and propagates transaction failures for retry", async () => {
    provider.payment.mockRejectedValueOnce(new Error("temporary failure"));
    await expect(run()).rejects.toThrow(); expect(store.settle).not.toHaveBeenCalled();
    vi.mocked(store.settle).mockRejectedValueOnce(new Error("rollback"));
    await expect(run()).rejects.toThrow("rollback"); expect(await run()).toBe("settled");
  });
  it("rejects stale GET results and unsupported duration rather than extending from today", async () => {
    const clock = vi.fn().mockReturnValueOnce(now).mockReturnValue(now + 121000);
    await expect(reconcileTestCharge(f.payment.id, store, provider, scope, undefined, clock)).rejects.toThrow("Fresh");
    expect(store.settle).not.toHaveBeenCalled();
    const longEnd = f.invoice.billing_start! + 90 * 86400;
    expect(() => entitlementFacts(f.link, { ...charge, period_end: new Date(longEnd * 1000).toISOString() },
      f.subscription, f.plan, { ...f.invoice, billing_end: longEnd }, f.payment, now)).toThrow("period");
  });
});

const route = vi.hoisted(() => ({ admin: vi.fn(), scope: vi.fn(), settle: vi.fn(), siteCharge: vi.fn() }));
vi.mock("@/lib/razorpay/backend", () => ({ testSiteCharge: route.siteCharge }));
vi.mock("@/lib/razorpay/test-auth", () => ({ authenticatedCompanyAdmin: route.admin }));
vi.mock("@/lib/razorpay/settlement", () => ({ testEntitlementScope: route.scope, settleConfiguredTestCharge: route.settle }));
import { POST } from "@/app/api/razorpay/test-entitlement/route";
const request = (body: unknown = { organizationId: f.link.organization_id, paymentId: f.payment.id }, origin = "https://staging.example.test") =>
  new NextRequest("https://staging.example.test/api/razorpay/test-entitlement", { method: "POST", headers: { host: "staging.example.test", origin }, body: JSON.stringify(body) });
describe("explicit Test entitlement reconciliation HTTP boundary", () => {
  beforeEach(() => { vi.resetAllMocks(); route.scope.mockReturnValue(scope); route.admin.mockResolvedValue({ user: { id: f.link.created_by } }); route.settle.mockResolvedValue("settled"); });
  afterEach(() => vi.unstubAllEnvs());
  it("is disabled without explicit scope, without any privileged database read", async () => {
    route.scope.mockReturnValue(null); expect((await POST(request())).status).toBe(404);
    expect(route.admin).not.toHaveBeenCalled(); expect(route.settle).not.toHaveBeenCalled();
  });
  it("requires same origin, approved company Super Admin and no client-supplied payment facts", async () => {
    expect((await POST(request(undefined, "https://evil.example.test"))).status).toBe(403);
    route.admin.mockResolvedValue(null); expect((await POST(request())).status).toBe(403);
    expect((await POST(request({ organizationId: f.link.organization_id, paymentId: f.payment.id, paid: true }))).status).toBe(400);
    expect(route.settle).not.toHaveBeenCalled();
  });
  it("binds reconciliation to the authenticated company and sanitizes failure", async () => {
    expect((await POST(request())).status).toBe(200);
    expect(route.settle).toHaveBeenCalledWith(f.payment.id, f.link.organization_id);
    route.settle.mockRejectedValue(new Error("private provider details"));
    const response = await POST(request()); expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private provider details");
  });
  it("resolves site evidence only after company authorization; no evidence means no payment or entitlement", async () => {
    const body = { organizationId: f.link.organization_id, projectId: f.link.project_ids[0] };
    route.admin.mockResolvedValueOnce(null);
    expect((await POST(request(body))).status).toBe(403);
    expect(route.siteCharge).not.toHaveBeenCalled();
    route.siteCharge.mockResolvedValueOnce(null).mockResolvedValue(charge);
    expect(await (await POST(request(body))).json()).toEqual({ result: "awaiting_signed_evidence" });
    expect(route.settle).not.toHaveBeenCalled();
    expect((await POST(request(body))).status).toBe(200);
    expect(route.siteCharge).toHaveBeenCalledWith(body.organizationId, body.projectId);
    expect(route.settle).toHaveBeenCalledWith(charge.payment_id, body.organizationId);
  });
});
