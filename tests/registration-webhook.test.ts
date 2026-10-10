import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { processTestWebhook } from "@/lib/razorpay/webhook";
import type { TestBillingStore } from "@/lib/razorpay/backend";
import * as f from "./fixtures/razorpay";
const secret = "registration-webhook-fixture";
const raw = Buffer.from(
  JSON.stringify({
    event: "subscription.charged",
    created_at: 1767225605,
    payload: {
      subscription: { entity: { id: f.subscription.id } },
      payment: { entity: { id: f.payment.id } },
    },
  }),
);
const signature = createHmac("sha256", secret).update(raw).digest("hex");
describe("signed guest payment and delayed webhook", () => {
  let outcome: string;
  const registration = vi.fn();
  const hooks = { payment: vi.fn(), subscription: vi.fn() };
  const provider = {
    subscription: vi.fn(),
    plan: vi.fn(),
    invoice: vi.fn(),
    payment: vi.fn(),
  };
  let store: TestBillingStore;
  beforeEach(() => {
    vi.resetAllMocks();
    outcome = "received";
    registration.mockResolvedValue("observed");
    hooks.payment.mockResolvedValue("already_settled");
    provider.subscription.mockResolvedValue(f.subscription);
    provider.plan.mockResolvedValue(f.plan);
    provider.invoice.mockResolvedValue(f.invoice);
    provider.payment.mockResolvedValue(f.payment);
    store = {
      get: vi.fn(),
      reserve: vi.fn(),
      replace: vi.fn(),
      bind: vi.fn(),
      find: vi.fn().mockResolvedValue(null),
      receive: vi.fn(async () => ({
        event_id: "evt_Guest",
        body_sha256: "a".repeat(64),
        event_kind: "subscription.charged",
        subscription_id: f.subscription.id,
        occurred_at: "2026-01-01Z",
        received_at: "2026-01-01Z",
        processed_at: null,
        result: outcome,
        link_id: null,
      })),
      finish: vi.fn(async (data) => {
        outcome = data.outcome;
        return outcome;
      }),
    };
  });
  const run = () =>
    processTestWebhook(
      raw,
      signature,
      "evt_Guest",
      secret,
      () => store,
      provider,
      hooks,
      registration,
    );
  it("does not invoke guest reconciliation for a forged notification", async () => {
    expect(
      (
        await processTestWebhook(
          raw,
          "b".repeat(64),
          "evt_Guest",
          secret,
          () => store,
          provider,
          hooks,
          registration,
        )
      ).status,
    ).toBe(400);
    expect(registration).not.toHaveBeenCalled();
    expect(store.receive).not.toHaveBeenCalled();
  });
  it("waits for captured payment without granting access from authorization", async () => {
    registration.mockResolvedValueOnce("awaiting_registration_payment");
    expect(await run()).toEqual({
      status: 503,
      result: "awaiting_registration_payment",
    });
    expect(store.finish).not.toHaveBeenCalled();
    expect(hooks.payment).not.toHaveBeenCalled();
    expect(await run()).toEqual({ status: 200, result: "observed" });
    expect(hooks.payment).not.toHaveBeenCalled();
  });
  it("keeps guest duplicates as observations until the email-confirmed claim", async () => {
    expect((await run()).result).toBe("observed");
    expect((await run()).result).toBe("duplicate");
    expect(registration).toHaveBeenCalledTimes(2);
    expect(hooks.payment).not.toHaveBeenCalled();
    expect(hooks.subscription).not.toHaveBeenCalled();
    expect(store.bind).not.toHaveBeenCalled();
  });
  it("handles the first webhook delivered after API-verified claim using the existing idempotent ledger", async () => {
    vi.mocked(store.find).mockResolvedValue(f.link);
    expect(await run()).toEqual({
      status: 200,
      result: "verified_already_settled",
    });
    expect(registration).not.toHaveBeenCalled();
    expect(hooks.payment).toHaveBeenCalledExactlyOnceWith(f.payment.id);
    expect(await run()).toEqual({ status: 200, result: "duplicate" });
    expect(store.finish).toHaveBeenCalledTimes(1);
    expect(store.reserve).not.toHaveBeenCalled();
    expect(store.bind).not.toHaveBeenCalled();
  });
});
