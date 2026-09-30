import { describe, expect, it, vi } from "vitest";
import { replacementFacts } from "@/lib/razorpay/replacement";
import * as f from "./fixtures/razorpay";

const boundaryCases = [
  { label: "one millisecond before", offset: -1, allowed: false },
  { label: "exactly at", offset: 0, allowed: true },
  { label: "one millisecond after", offset: 1, allowed: true },
];

// Provider GETs are simulated; the SQL companion tests the actual settlement,
// access policies and one-successor transaction against disposable local Postgres.
describe("replacement paid-through boundaries", () => {
  it.each(boundaryCases)("$label the terminal paid-through time", async ({ offset, allowed }) => {
    const provider = {
      subscription: vi.fn().mockResolvedValue({ ...f.subscription, status: "cancelled", ended_at: f.invoice.billing_end }),
      plan: vi.fn().mockResolvedValue(f.plan),
      invoices: vi.fn().mockResolvedValue({ items: [f.invoice] }),
      invoice: vi.fn().mockResolvedValue(f.invoice),
      payment: vi.fn().mockResolvedValue(f.payment),
    };
    const result = replacementFacts(f.link, provider, () => f.invoice.billing_end! * 1000 + offset);
    if (allowed) {
      await expect(result).resolves.toMatchObject({ facts: { latest_paid_end: f.invoice.billing_end, invoices_checked: true } });
    } else {
      await expect(result).rejects.toThrow("Wait until the previous subscription and paid period have ended.");
      expect(provider.invoices).not.toHaveBeenCalled();
    }
  });

  it.each(boundaryCases)("$label a verified renewal's end, even if subscription dates lag", async ({ offset, allowed }) => {
    const renewal = {
      ...f.invoice, id: "inv_BoundaryRenewal", payment_id: "pay_BoundaryRenewal",
      billing_start: f.invoice.billing_end, billing_end: Date.parse("2026-03-01T00:00:00Z") / 1000,
    };
    const provider = {
      // Older terminal metadata must never override the later paid invoice.
      subscription: vi.fn().mockResolvedValue({ ...f.subscription, status: "cancelled", ended_at: f.invoice.billing_end, paid_count: 2 }),
      plan: vi.fn().mockResolvedValue(f.plan),
      invoices: vi.fn().mockResolvedValue({ items: [f.invoice, renewal] }),
      invoice: vi.fn(async (id: string) => id === renewal.id ? renewal : f.invoice),
      payment: vi.fn(async (id: string) => id === renewal.payment_id
        ? { ...f.payment, id, invoice_id: renewal.id } : f.payment),
    };
    const result = replacementFacts(f.link, provider, () => renewal.billing_end * 1000 + offset);
    if (allowed) {
      await expect(result).resolves.toMatchObject({ facts: { latest_paid_end: renewal.billing_end, invoices_checked: true } });
    } else {
      await expect(result).rejects.toThrow("Complete fresh invoice history and ended periods required.");
    }
    expect(provider.payment).toHaveBeenCalledTimes(2);
  });
});
