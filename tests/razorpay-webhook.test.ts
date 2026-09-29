import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TestBillingStore } from "@/lib/razorpay/backend";
import type { TestWebhookEvent } from "@/lib/supabase/razorpay-test.types";
import { processTestWebhook } from "@/lib/razorpay/webhook";
import * as fixture from "./fixtures/razorpay";
vi.mock("server-only", () => ({}));

const secret = "unit-test-only-separate-webhook-secret";
const signed = (raw: Buffer) => createHmac("sha256", secret).update(raw).digest("hex");
const body = (kind = "subscription.charged", at = 1767225605) => Buffer.from(JSON.stringify({
  event: kind, created_at: at,
  payload: { subscription: { entity: { id: fixture.subscription.id } }, payment: { entity: { id: fixture.payment.id } } },
}));

describe("signed Test Mode webhooks", () => {
  const provider = { subscription: vi.fn(), plan: vi.fn(), payment: vi.fn(), invoice: vi.fn() };
  let events: Map<string, TestWebhookEvent>;
  let charges: Map<string, string>;
  let store: TestBillingStore;
  let factory: () => TestBillingStore;
  beforeEach(() => {
    vi.resetAllMocks(); events = new Map(); charges = new Map();
    provider.subscription.mockResolvedValue(fixture.subscription);
    provider.plan.mockResolvedValue(fixture.plan);
    provider.payment.mockResolvedValue(fixture.payment);
    provider.invoice.mockResolvedValue(fixture.invoice);
    store = {
      get: vi.fn(), replace: vi.fn(),
      reserve: vi.fn(), bind: vi.fn(), find: vi.fn().mockResolvedValue(fixture.link),
      receive: vi.fn(async input => {
        const existing = events.get(input.provider_event);
        if (existing && existing.body_sha256 !== input.body_hash) throw new Error("Event collision");
        const row = existing ?? { event_id: input.provider_event, body_sha256: input.body_hash, event_kind: input.kind,
          subscription_id: input.provider_subscription, occurred_at: input.occurred,
          received_at: "2026-01-01", processed_at: null, result: "received", link_id: null };
        events.set(row.event_id, row); return row;
      }),
      finish: vi.fn(async input => {
        const row = events.get(input.provider_event)!;
        if (!["received", "unlinked"].includes(row.result)) return row.result;
        if (input.outcome === "verified") charges.set(input.provider_payment!, input.provider_invoice!);
        row.result = input.outcome; return row.result;
      }),
    };
    factory = vi.fn(() => store);
  });
  const run = (raw = body(), id = "evt_fixture") => processTestWebhook(raw, signed(raw), id, secret, factory, provider);

  it("rejects forgery and reserialized bodies before any database/provider calls", async () => {
    expect((await processTestWebhook(body(), "a".repeat(64), "evt_a", secret, factory, provider)).status).toBe(400);
    const raw = Buffer.from(body().toString().replace('"event":', '"event": '));
    expect((await processTestWebhook(raw, signed(body()), "evt_a", secret, factory, provider)).status).toBe(400);
    expect(factory).not.toHaveBeenCalled(); expect(provider.subscription).not.toHaveBeenCalled();
  });

  it("independently checks all three provider objects and stores no payload/card/contact details", async () => {
    expect(await run()).toEqual({ status: 200, result: "verified_no_activation" });
    expect(provider.subscription).toHaveBeenCalledWith(fixture.subscription.id);
    expect(provider.payment).toHaveBeenCalledWith(fixture.payment.id);
    expect(provider.invoice).toHaveBeenCalledWith(fixture.invoice.id);
    expect(charges.size).toBe(1);
    expect(store.finish).toHaveBeenCalledWith(expect.objectContaining({ target_link: fixture.link.id, paid_amount: 299900 }));
    expect(Object.keys(events.get("evt_fixture")!)).not.toContain("payload");
    expect(store.bind).not.toHaveBeenCalled(); expect(store.reserve).not.toHaveBeenCalled();
  });

  it.each(["constat_test_company", "constat_test_admin", "constat_test_sites", "constat_test_link"])("rejects mismatched %s", async key => {
    provider.subscription.mockResolvedValue({ ...fixture.subscription, notes: { ...fixture.subscription.notes, [key]: "different" } });
    expect((await run()).result).toBe("rejected"); expect(charges.size).toBe(0);
  });

  it.each(["amount", "quantity", "plan", "invoice", "payment", "refund"])("rejects a mismatched %s", async mismatch => {
    if (mismatch === "amount") provider.payment.mockResolvedValue({ ...fixture.payment, amount: 100 });
    if (mismatch === "quantity") provider.subscription.mockResolvedValue({ ...fixture.subscription, quantity: 2 });
    if (mismatch === "plan") provider.plan.mockResolvedValue({ ...fixture.plan, item: { currency: "INR", amount: 10000 } });
    if (mismatch === "invoice") provider.invoice.mockResolvedValue({ ...fixture.invoice, subscription_id: "sub_Another" });
    if (mismatch === "payment") provider.invoice.mockResolvedValue({ ...fixture.invoice, payment_id: "pay_Another" });
    if (mismatch === "refund") provider.payment.mockResolvedValue({ ...fixture.payment, amount_refunded: 100 });
    expect((await run()).result).toBe("rejected"); expect(charges.size).toBe(0);
  });

  it("never adopts or credits the previous cookie-only subscription", async () => {
    vi.mocked(store.find).mockResolvedValue(null);
    expect(await run()).toEqual({ status: 503, result: "unlinked" });
    expect(charges.size).toBe(0); expect(provider.subscription).not.toHaveBeenCalled();
  });

  it("retries an authorization without capture and later records capture exactly once", async () => {
    provider.payment.mockResolvedValueOnce({ ...fixture.payment, status: "authorized", captured: false });
    expect(await run()).toEqual({ status: 503, result: "awaiting_capture" });
    expect(charges.size).toBe(0);
    expect((await run()).result).toBe("verified_no_activation");
    expect((await run()).result).toBe("duplicate"); expect(charges.size).toBe(1);
    expect(provider.payment).toHaveBeenCalledTimes(2);
  });

  it("leaves a failed provider read retryable and rejects event-ID collisions", async () => {
    provider.payment.mockRejectedValueOnce(new Error("Provider temporarily unavailable"));
    await expect(run()).rejects.toThrow();
    expect(events.get("evt_fixture")?.result).toBe("received");
    await expect(run(body("subscription.authenticated"))).rejects.toThrow("Event collision");
    expect((await run()).result).toBe("verified_no_activation");
  });

  it("retries an invoice not yet paid rather than finalizing inconsistent provider reads", async () => {
    provider.invoice.mockResolvedValueOnce({ ...fixture.invoice, status: "issued" });
    expect(await run()).toEqual({ status: 503, result: "awaiting_invoice" });
    expect(charges.size).toBe(0);
    expect((await run()).result).toBe("verified_no_activation");
  });

  it.each([false, true])("handles duplicate and reversed delivery without overwriting charge evidence (%s)", async reversed => {
    const deliveries = [body("subscription.authenticated", 1767225601), body()];
    if (reversed) deliveries.reverse();
    await run(deliveries[0], "evt_first"); await run(deliveries[1], "evt_second");
    await run(body(), "evt_another_delivery");
    expect(charges.size).toBe(1);
    await run(body("subscription.cancelled", 1767225700), "evt_cancelled");
    expect(charges.size).toBe(1);
  });

  it("recovers settlement after evidence committed but the first settlement attempt failed", async () => {
    const hooks = { payment: vi.fn().mockRejectedValueOnce(new Error("transaction failed")).mockResolvedValue("already_settled"), subscription: vi.fn() };
    await expect(processTestWebhook(body(), signed(body()), "evt_settle_retry", secret, factory, provider, hooks)).rejects.toThrow();
    expect(charges.size).toBe(1); expect(events.get("evt_settle_retry")?.result).toBe("verified");
    expect((await processTestWebhook(body(), signed(body()), "evt_settle_retry", secret, factory, provider, hooks)).result).toBe("duplicate");
    expect(hooks.payment).toHaveBeenCalledTimes(2); expect(charges.size).toBe(1);
  });
  it("never invokes entitlement code for forged or rejected events", async () => {
    const hooks = { payment: vi.fn(), subscription: vi.fn() };
    await processTestWebhook(body(), "0".repeat(64), "evt_forged", secret, factory, provider, hooks);
    provider.payment.mockResolvedValue({ ...fixture.payment, amount: 1 });
    await processTestWebhook(body(), signed(body()), "evt_bad", secret, factory, provider, hooks);
    expect(hooks.payment).not.toHaveBeenCalled(); expect(hooks.subscription).not.toHaveBeenCalled();
  });
  it.each(["refund.created", "refund.processed", "refund.failed"])("%s racing with evidence retries, then verifies the exact refund/payment", async kind => {
    const raw = Buffer.from(JSON.stringify({ event: kind, created_at: 1767225610, payload: { refund: { entity: { id: "rfnd_Fixture", payment_id: fixture.payment.id } }, payment: { entity: { id: fixture.payment.id } } } }));
    const hooks = { payment: vi.fn(), subscription: vi.fn(), refund: vi.fn().mockResolvedValueOnce("awaiting_evidence").mockResolvedValue("refund_review") };
    expect(await processTestWebhook(raw, signed(raw), "evt_refund", secret, factory, provider, hooks)).toEqual({ status: 503, result: "awaiting_evidence" });
    expect(events.get("evt_refund")?.result).toBe("received");
    expect((await processTestWebhook(raw, signed(raw), "evt_refund", secret, factory, provider, hooks)).status).toBe(200);
    expect(hooks.refund).toHaveBeenLastCalledWith("rfnd_Fixture", fixture.payment.id);
    expect(provider.payment).not.toHaveBeenCalled(); // hook performs independent fresh GETs
  });
  it("rejects conflicting refund/payment identifiers before persisting an event", async () => {
    const raw = Buffer.from(JSON.stringify({ event: "refund.processed", created_at: 1767225610, payload: {
      refund: { entity: { id: "rfnd_Fixture", payment_id: "pay_Other" } }, payment: { entity: { id: fixture.payment.id } },
    } }));
    expect(await run(raw)).toEqual({ status: 400, result: "invalid_refund_binding" });
    expect(factory).not.toHaveBeenCalled();
  });
  it("late lifecycle notifications reconcile current provider state rather than erase paid evidence", async () => {
    const hooks = { payment: vi.fn().mockResolvedValue("settled"), subscription: vi.fn() };
    await processTestWebhook(body(), signed(body()), "evt_paid", secret, factory, provider, hooks);
    const late = body("subscription.halted", 1767225601);
    await processTestWebhook(late, signed(late), "evt_late", secret, factory, provider, hooks);
    expect(hooks.subscription).toHaveBeenCalledWith(fixture.subscription.id); expect(charges.size).toBe(1);
  });
});

const routeMocks = vi.hoisted(() => ({ backend: vi.fn(), key: vi.fn() }));
vi.mock("@/lib/razorpay/backend", () => ({ testBillingStore: routeMocks.backend }));
vi.mock("@/lib/razorpay/client", () => ({ razorpayTestKeyId: routeMocks.key,
  fetchTestSubscription: vi.fn(), fetchTestPayment: vi.fn(), fetchTestInvoice: vi.fn(), fetchTestPlan: vi.fn() }));
import { POST } from "@/app/api/razorpay/test-webhook/route";
import { updateSession } from "@/lib/supabase/proxy";

describe("Test webhook HTTP boundary", () => {
  beforeEach(() => {
    vi.stubEnv("RAZORPAY_TEST_WEBHOOK_ENABLED", "true");
    vi.stubEnv("RAZORPAY_TEST_WEBHOOK_SECRET", secret);
    vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "different-test-key-secret");
    routeMocks.key.mockReturnValue("rzp_test_fixture"); routeMocks.backend.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());
  it("rejects forged signatures without auth redirects or database writes", async () => {
    const req = new NextRequest("http://localhost/api/razorpay/test-webhook", { method: "POST", body: body() });
    expect((await updateSession(req)).headers.get("location")).toBeNull();
    expect((await POST(req)).status).toBe(400);
    expect(routeMocks.backend).not.toHaveBeenCalled();
  });
  it("requires an explicit enable flag and a separate secret", async () => {
    vi.stubEnv("RAZORPAY_TEST_WEBHOOK_ENABLED", "false");
    expect((await POST(new Request("http://localhost"))).status).toBe(404);
    vi.stubEnv("RAZORPAY_TEST_WEBHOOK_ENABLED", "true"); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", secret);
    expect((await POST(new Request("http://localhost"))).status).toBe(503);
  });
  it("limits raw body size", async () => {
    expect((await POST(new Request("http://localhost", { method: "POST", body: "x".repeat(1024 * 1024 + 1) }))).status).toBe(413);
    expect(routeMocks.backend).not.toHaveBeenCalled();
  });
});
