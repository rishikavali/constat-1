import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  inspectRegistrationPayment,
  readRegistration,
  registrationLink,
  sealRegistration,
  registrationSchema,
} from "@/lib/registration";
import { checkout, details } from "./fixtures/registration";
import * as f from "./fixtures/razorpay";

const now = Date.parse("2026-01-02T00:00:00Z");
const provider = {
  subscription: vi.fn(),
  plan: vi.fn(),
  payment: vi.fn(),
  invoice: vi.fn(),
  invoices: vi.fn(),
};
beforeEach(() => {
  vi.resetAllMocks();
  provider.subscription.mockResolvedValue(f.subscription);
  provider.plan.mockResolvedValue(f.plan);
  provider.payment.mockResolvedValue(f.payment);
  provider.invoice.mockResolvedValue(f.invoice);
  provider.invoices.mockResolvedValue({ items: [f.invoice] });
});
const inspect = () => inspectRegistrationPayment(checkout, provider, () => now);
describe("registration session and immutable binding", () => {
  it("rejects tampering, wrong signing key, expiry and malformed cookies", () => {
    const cookie = sealRegistration(checkout.id, now + 1000, "test-secret");
    expect(readRegistration(cookie, "test-secret", now)).toBe(checkout.id);
    for (const value of [
      cookie.replace(checkout.id, f.link.id),
      cookie + ".extra",
      cookie.slice(0, -1),
      "malformed",
    ])
      expect(readRegistration(value, "test-secret", now)).toBeNull();
    expect(readRegistration(cookie, "other-key", now)).toBeNull();
    expect(readRegistration(cookie, "test-secret", now + 1000)).toBeNull();
  });
  it("normalizes email without accepting invalid dates or empty site details", () => {
    expect(
      registrationSchema.parse({
        ...details,
        email: " Registration@Example.test ",
      }).email,
    ).toBe(checkout.email);
    expect(
      registrationSchema.safeParse({ ...details, startDate: "2026-02-30" })
        .success,
    ).toBe(false);
    expect(
      registrationSchema.safeParse({ ...details, siteName: " " }).success,
    ).toBe(false);
    expect(registrationLink(checkout)).toEqual(f.link);
  });
});
describe("first paid period before any Auth account", () => {
  it("verifies full captured amount and paid invoice independently of a delayed webhook", async () => {
    provider.payment.mockResolvedValue({
      ...f.payment,
      email: "private@example.test",
      card: { number: "never-store" },
    });
    const result = await inspect();
    expect(result.state).toBe("paid");
    expect(result).toMatchObject({
      facts: { payment: { status: "captured", amount: 299900 }, paid_count: 1 },
      periodEnd: "2026-02-01T00:00:00.000Z",
    });
    expect(JSON.stringify(result)).not.toContain("never-store");
    expect(JSON.stringify(result)).not.toContain("private@example.test");
  });
  it.each(["created", "abandoned", "failed"] as const)(
    "preserves %s without inventing paid access",
    async (state) => {
      provider.subscription.mockResolvedValue({
        ...f.subscription,
        status: "created",
        paid_count: 0,
      });
      provider.invoices.mockResolvedValue({ items: [] });
      expect(
        (
          await inspectRegistrationPayment(
            { ...checkout, attempt_state: state },
            provider,
            () => now,
          )
        ).state,
      ).toBe(state);
      expect(provider.payment).not.toHaveBeenCalled();
    },
  );
  it.each([
    "authorization",
    "nominal mandate",
    "issued invoice",
    "zero paid count",
    "uncaptured",
  ])("keeps %s pending", async (reason) => {
    if (reason === "authorization")
      provider.payment.mockResolvedValue({
        ...f.payment,
        status: "authorized",
      });
    if (reason === "nominal mandate") {
      provider.subscription.mockResolvedValue({
        ...f.subscription,
        status: "authenticated",
        paid_count: 0,
      });
      provider.invoices.mockResolvedValue({ items: [] });
    }
    if (reason === "issued invoice")
      provider.invoices.mockResolvedValue({
        items: [{ ...f.invoice, status: "issued" }],
      });
    if (reason === "zero paid count")
      provider.subscription.mockResolvedValue({
        ...f.subscription,
        paid_count: 0,
      });
    if (reason === "uncaptured")
      provider.payment.mockResolvedValue({ ...f.payment, captured: false });
    expect((await inspect()).state).toBe("pending");
  });
  it.each([
    "notes",
    "plan",
    "quantity",
    "amount",
    "invoice binding",
    "refunded",
  ])("blocks %s", async (reason) => {
    if (reason === "notes")
      provider.subscription.mockResolvedValue({
        ...f.subscription,
        notes: { ...f.subscription.notes, constat_test_company: "other" },
      });
    if (reason === "plan")
      provider.plan.mockResolvedValue({
        ...f.plan,
        item: { ...f.plan.item, amount: 10000 },
      });
    if (reason === "quantity")
      provider.subscription.mockResolvedValue({
        ...f.subscription,
        quantity: 2,
      });
    if (reason === "amount")
      provider.payment.mockResolvedValue({ ...f.payment, amount: 100 });
    if (reason === "invoice binding")
      provider.payment.mockResolvedValue({
        ...f.payment,
        invoice_id: "inv_Other",
      });
    if (reason === "refunded")
      provider.payment.mockResolvedValue({ ...f.payment, amount_refunded: 1 });
    expect((await inspect()).state).toBe("review");
  });
  it("uses the already verified first invoice, never a newer period to replace it", async () => {
    const paid = await inspect();
    expect(paid.state).toBe("paid");
    provider.invoices.mockResolvedValue({
      items: [{ ...f.invoice, id: "inv_Renewal" }],
    });
    const result = await inspectRegistrationPayment(
      { ...checkout, verified_facts: paid.facts! },
      provider,
      () => now,
    );
    expect(result.state).toBe("paid");
    expect(provider.invoice).toHaveBeenCalledWith(f.invoice.id);
    expect(provider.invoices).toHaveBeenCalledTimes(1);
  });
  it("does not use an expired paid period or potentially truncated invoice history", async () => {
    expect(
      (
        await inspectRegistrationPayment(checkout, provider, () =>
          Date.parse("2026-02-01T00:00:00Z"),
        )
      ).state,
    ).toBe("expired");
    provider.invoices.mockResolvedValue({ items: Array(10).fill(f.invoice) });
    expect((await inspect()).state).toBe("review");
  });
  it("fails closed on stale, incomplete or unsupported provider evidence", async () => {
    provider.payment.mockRejectedValueOnce(new Error("provider unavailable"));
    await expect(inspect()).rejects.toThrow();
    const clock = vi
      .fn()
      .mockReturnValueOnce(now)
      .mockReturnValue(now + 121000);
    await expect(
      inspectRegistrationPayment(checkout, provider, clock),
    ).rejects.toThrow("Fresh");
    provider.invoices.mockResolvedValue({
      items: [
        { ...f.invoice, billing_end: f.invoice.billing_start! + 90 * 86400 },
      ],
    });
    await expect(inspect()).rejects.toThrow("period");
  });
});
