import { beforeEach, describe, expect, it, vi } from "vitest";
import { completeSiteCancellation, type CompletionCancellationStore } from "../src/lib/complete-site";
import { CancellationRejected } from "../src/lib/razorpay/cancellation-error";
import { subscriptionNotes } from "../src/lib/razorpay/charge-evidence";
import type { TestSubscriptionLink } from "../src/lib/supabase/razorpay-test.types";

const link = { id: "link", organization_id: "company", created_by: "owner", project_ids: ["site"], subscription_id: "sub_fixture",
  plan_id: "plan_fixture", provider_mode: "test", quantity: 1, currency: "INR", unit_amount_paise: 299900,
  expected_amount_paise: 299900, created_at: "2026-01-01T00:00:00Z" } as TestSubscriptionLink;
const sub = { id: "sub_fixture", plan_id: "plan_fixture", status: "active", quantity: 1, created_at: 1767225600,
  notes: subscriptionNotes(link), current_start: 1767225600, current_end: 4102444800, paid_count: 1, charge_at: 4102444800 };
const plan = { id: "plan_fixture", period: "monthly", interval: 1, item: { currency: "INR", amount: 299900 } };
let state: string;
const provider = { subscription: vi.fn(), plan: vi.fn(), cancel: vi.fn() };
let store: CompletionCancellationStore;
beforeEach(() => {
  state = "none"; vi.clearAllMocks();
  provider.subscription.mockResolvedValue({ ...sub }); provider.plan.mockResolvedValue(plan); provider.cancel.mockResolvedValue({ ...sub });
  store = { state: vi.fn(async () => state), request: vi.fn(async () => { if (state !== "none") return false; state = "requested"; return true; }),
    finish: vi.fn(async (_, accepted) => { state = accepted ? "accepted" : "review"; }), releaseRejected: vi.fn(async () => { state = "none"; }) };
});
const run = (confirm = true) => completeSiteCancellation(link, "site", "owner", store, provider, confirm);
describe("Complete site cancellation", () => {
  it("previews the date without a cancellation or ledger write", async () => {
    expect((await run(false)).effective).toBe("2100-01-01T00:00:00.000Z"); expect(store.request).not.toHaveBeenCalled(); expect(provider.cancel).not.toHaveBeenCalled();
  });
  it("confirms provider acceptance and repeats safely after a failed completion save", async () => {
    expect((await run()).outcome).toBe("accepted"); expect((await run()).outcome).toBe("accepted"); expect(provider.cancel).toHaveBeenCalledTimes(1);
  });
  it("allows a definite rejection to be retried without reporting success", async () => {
    provider.cancel.mockRejectedValueOnce(new CancellationRejected("Rejected"));
    await expect(run()).rejects.toThrow("Rejected"); expect(state).toBe("none"); expect((await run()).outcome).toBe("accepted");
  });
  it("never repeats an uncertain cancellation, and recovers once provider confirms ended", async () => {
    provider.cancel.mockRejectedValueOnce(new Error("timeout"));
    await expect(run()).rejects.toThrow("uncertain"); await expect(run()).rejects.toThrow("not yet confirmed");
    provider.subscription.mockResolvedValue({ ...sub, status: "cancelled", ended_at: 1767225600 });
    expect((await run()).outcome).toBe("ended"); expect(provider.cancel).toHaveBeenCalledTimes(1);
  });
  it("blocks another site, multi-site bindings, and changed provider identities", async () => {
    await expect(completeSiteCancellation(link, "other", "owner", store, provider, true)).rejects.toThrow("only to this site");
    await expect(completeSiteCancellation({ ...link, project_ids: ["site", "other"] }, "site", "owner", store, provider, true)).rejects.toThrow("only to this site");
    provider.subscription.mockResolvedValue({ ...sub, notes: {} }); await expect(run()).rejects.toThrow("binding mismatch"); expect(provider.cancel).not.toHaveBeenCalled();
  });
  it("retries read failures without creating a cancellation request", async () => {
    provider.subscription.mockRejectedValueOnce(new Error("read failed")); await expect(run()).rejects.toThrow("read failed");
    expect(store.request).not.toHaveBeenCalled(); await run(); expect(provider.cancel).toHaveBeenCalledTimes(1);
  });
  it("keeps unsupported provider states visible instead of falling back to immediate cancellation", async () => {
    provider.subscription.mockResolvedValue({ ...sub, status: "halted" }); await expect(run()).rejects.toThrow("support review"); expect(provider.cancel).not.toHaveBeenCalled();
  });
  it("does not accept mismatched cancellation responses", async () => {
    provider.cancel.mockResolvedValue({ ...sub, id: "sub_other" }); await expect(run()).rejects.toThrow("uncertain"); expect(state).toBe("review");
  });
  it("does not send a duplicate while another request owns the cancellation", async () => {
    vi.mocked(store.request).mockResolvedValue(false); await expect(run()).rejects.toThrow("Another cancellation"); expect(provider.cancel).not.toHaveBeenCalled();
  });
});
