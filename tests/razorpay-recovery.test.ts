import { beforeEach, describe, expect, it, vi } from "vitest";
import { recoverSubscription, type RecoveryProvider, type RecoveryStore } from "@/lib/razorpay/recovery";
import { cancelAtPaidPeriodEnd, safeSubscriptionUrl, type CancellationStore } from "@/lib/razorpay/management";
import * as f from "./fixtures/razorpay";

describe("API recovery without manufacturing signed webhook evidence", () => {
  const now = Date.parse("2026-01-02T00:00:00Z");
  let store: RecoveryStore, provider: RecoveryProvider;
  beforeEach(() => {
    store = { claim: vi.fn().mockResolvedValue({ lease: "lease-fixture", cursor: 0 }), finish: vi.fn(), recover: vi.fn().mockResolvedValue("settled") };
    provider = { subscription: vi.fn().mockResolvedValue(f.subscription), plan: vi.fn().mockResolvedValue(f.plan),
      invoice: vi.fn().mockResolvedValue(f.invoice), payment: vi.fn().mockResolvedValue(f.payment),
      invoices: vi.fn().mockResolvedValue({ items: [f.invoice] }) };
  });
  const run = () => recoverSubscription(f.link, { planId: f.plan.id }, store, provider, () => now);
  it("recovers a missed paid invoice into one atomic RPC using fresh bound facts", async () => {
    expect(await run()).toEqual({ result: "checked", verified: 1, more: false });
    expect(store.recover).toHaveBeenCalledExactlyOnceWith(f.link.id, expect.objectContaining({
      binding: expect.objectContaining({ company: f.link.organization_id, sites_digest: f.subscription.notes.constat_test_sites }),
      payment: expect.objectContaining({ captured: true }),
    }), new Date(now).toISOString());
    expect(store.finish).toHaveBeenCalledWith(f.link.id, "lease-fixture", 0, true);
  });
  it("does not charge or grant for an unpaid invoice or skip history on a failed read", async () => {
    vi.mocked(provider.invoices).mockResolvedValueOnce({ items: [{ ...f.invoice, status: "issued" }] });
    expect((await run()).verified).toBe(0); expect(store.recover).not.toHaveBeenCalled();
    vi.mocked(provider.payment).mockRejectedValueOnce(new Error("offline"));
    await expect(run()).rejects.toThrow();
    expect(store.finish).toHaveBeenLastCalledWith(f.link.id, "lease-fixture", 0, false);
  });
  it.each(["company", "site", "amount", "authorization", "foreign invoice", "stale invoice response"])("rejects %s before database settlement", async mismatch => {
    if (mismatch === "company") vi.mocked(provider.subscription).mockResolvedValue({ ...f.subscription, notes: { ...f.subscription.notes, constat_test_company: "foreign" } });
    if (mismatch === "site") vi.mocked(provider.subscription).mockResolvedValue({ ...f.subscription, notes: { ...f.subscription.notes, constat_test_sites: "foreign" } });
    if (mismatch === "amount") vi.mocked(provider.payment).mockResolvedValue({ ...f.payment, amount: 100 });
    if (mismatch === "authorization") vi.mocked(provider.payment).mockResolvedValue({ ...f.payment, status: "authorized", captured: false });
    if (mismatch === "foreign invoice") vi.mocked(provider.invoices).mockResolvedValue({ items: [{ ...f.invoice, subscription_id: "sub_Other" }] });
    if (mismatch === "stale invoice response") vi.mocked(provider.invoice).mockResolvedValue({ ...f.invoice, id: "inv_Other" });
    await expect(run()).rejects.toThrow(); expect(store.recover).not.toHaveBeenCalled();
    expect(store.finish).toHaveBeenCalledWith(f.link.id, "lease-fixture", 0, false);
  });
  it("leases concurrent retries and repeats already-settled invoices idempotently", async () => {
    vi.mocked(store.claim).mockResolvedValueOnce(null);
    expect((await run()).result).toBe("in_progress"); expect(provider.invoices).not.toHaveBeenCalled();
    vi.mocked(store.recover).mockResolvedValue("already_settled");
    expect((await run()).verified).toBe(1);
  });
  it("passes a discovered partial refund for monotonic suspension, not restored access", async () => {
    vi.mocked(provider.payment).mockResolvedValue({ ...f.payment, amount_refunded: 1 });
    await run(); expect(store.recover).toHaveBeenCalledWith(f.link.id, expect.objectContaining({ payment: expect.objectContaining({ refunded: 1 }) }), expect.any(String));
  });
  it("advances bounded scans only after every invoice succeeds", async () => {
    vi.mocked(provider.invoices).mockResolvedValue({ items: Array(10).fill(f.invoice) });
    expect((await run()).more).toBe(true);
    expect(store.finish).toHaveBeenCalledWith(f.link.id, "lease-fixture", 10, true);
  });
});

describe("customer cancellation at period end", () => {
  it("restricts hosted retry links to the verified provider origin", () => {
    expect(safeSubscriptionUrl("https://rzp.io/i/fixture")).toBe("https://rzp.io/i/fixture");
    for (const url of ["https://rzp.io.evil.test/i/x", "javascript:alert(1)", "http://rzp.io/i/x", "https://user@rzp.io/i/x", "https://rzp.io:444/i/x"]) expect(safeSubscriptionUrl(url)).toBeNull();
  });
  let store: CancellationStore;
  const provider = { subscription: vi.fn(), plan: vi.fn(), cancel: vi.fn() };
  beforeEach(() => {
    vi.resetAllMocks(); store = { request: vi.fn().mockResolvedValue(true), finish: vi.fn() };
    provider.subscription.mockResolvedValue(f.subscription); provider.plan.mockResolvedValue(f.plan); provider.cancel.mockResolvedValue(f.subscription);
  });
  const run = () => cancelAtPaidPeriodEnd(f.link, f.link.created_by, store, provider);
  it("records the authorized request before the one provider call; changes no entitlement", async () => {
    expect(await run()).toBe("accepted");
    expect(store.request).toHaveBeenCalledWith(f.link.id, f.link.created_by);
    expect(provider.cancel).toHaveBeenCalledExactlyOnceWith(f.subscription.id);
    expect(store.finish).toHaveBeenCalledWith(f.link.id, true);
  });
  it("does not repeat an in-flight or uncertain cancellation", async () => {
    vi.mocked(store.request).mockResolvedValue(false);
    expect(await run()).toBe("already_requested"); expect(provider.cancel).not.toHaveBeenCalled();
  });
  it("retains uncertain results for review without a different or immediate cancellation", async () => {
    provider.cancel.mockRejectedValue(new Error("timeout")); await expect(run()).rejects.toThrow("uncertain");
    expect(store.finish).toHaveBeenCalledWith(f.link.id, false); expect(provider.cancel).toHaveBeenCalledTimes(1);
  });
  it("rejects a foreign binding and unsupported states before sending cancellation", async () => {
    provider.subscription.mockResolvedValueOnce({ ...f.subscription, quantity: 2 }); await expect(run()).rejects.toThrow("binding");
    provider.subscription.mockResolvedValueOnce({ ...f.subscription, status: "halted" }); await expect(run()).rejects.toThrow("support");
    expect(store.request).not.toHaveBeenCalled(); expect(provider.cancel).not.toHaveBeenCalled();
  });
});
