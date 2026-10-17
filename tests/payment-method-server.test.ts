import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ database: vi.fn(), provider: vi.fn(), management: vi.fn(), token: vi.fn(), payment: vi.fn(), invoices: vi.fn(), key: vi.fn() }));
vi.mock("@/lib/site-subscription-hold-server", () => ({ holdDatabase: m.database, holdProvider: m.provider }));
vi.mock("@/lib/razorpay/backend", () => ({ testSubscriptionManagement: m.management }));
vi.mock("@/lib/razorpay/client", () => ({ fetchTestInvoices: m.invoices, fetchTestPayment: m.payment, fetchTestToken: m.token, razorpayTestKeyId: m.key }));
import { managePaymentMethod } from "@/lib/razorpay/payment-method-server";
import { methodSnapshot } from "@/lib/razorpay/payment-method";
import { link, subscription, payment } from "./fixtures/razorpay";
import type { SiteRenewalState } from "@/lib/site-renewal";
import type { PaymentMethodUpdate } from "@/lib/supabase/payment-method.types";
let rows: PaymentMethodUpdate[], deleted: boolean, projectExists: boolean;
const now = new Date("2026-01-10T00:00:00Z"), secret = "unit-test-fixture-secret";
const site: SiteRenewalState = { projectId: link.project_ids[0], completed: false, reopened: false, hasCompletion: false, requiresPayment: true, canTrack: true, renewalNeeded: false, periodEnd: "2026-02-01T00:00:00Z" };
const s = { ...subscription, customer_id: "cust_Fixture", card_mandate_id: "old", payment_method: "card" };
const body = { organizationId: link.organization_id, projectId: site.projectId, action: "start" as const };
const response = { razorpay_subscription_id: s.id, razorpay_payment_id: "pay_Auth", razorpay_signature: createHmac("sha256", secret).update(`pay_Auth|${s.id}`).digest("hex") };
function db() { return { from: (table: string) => {
  let patch: object | undefined, insert: object | undefined; const filters: Record<string,unknown> = {};
  const query = { select: () => query, eq: (key: string, val: unknown) => { filters[key] = val; return query; }, order: () => query,
    limit: async () => ({ data: rows.filter(r => Object.entries(filters).every(([k,v]) => r[k as keyof PaymentMethodUpdate] === v)).slice().reverse(), error: null }),
    insert: (value: object) => { insert = value; return query; }, update: (value: object) => { patch = value; return query; },
    single: async () => { const row = { id: "attempt", created_at: now.toISOString(), state: "open", payment_id: null, ...insert } as PaymentMethodUpdate; rows.push(row); return { data: row, error: null }; },
    maybeSingle: async () => {
      if (table === "projects") return { data: projectExists ? { id: site.projectId } : null, error: null };
      if (table === "site_deletions") return { data: deleted ? { project_id: site.projectId } : null, error: null };
      const row = rows.find(r => Object.entries(filters).every(([k,v]) => r[k as keyof PaymentMethodUpdate] === v));
      if (row && patch) Object.assign(row, patch); return { data: row || null, error: null };
    },
  }; return query;
} }; }
beforeEach(() => { vi.resetAllMocks(); vi.useFakeTimers(); vi.setSystemTime(now); vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", secret);
  rows = []; deleted = false; projectExists = true; m.database.mockImplementation(db); m.key.mockReturnValue("rzp_test_Fixture");
  m.provider.mockResolvedValue({ link, read: async () => s }); m.management.mockResolvedValue({ cancellation_state: "none" }); m.invoices.mockResolvedValue({ items: [] });
  m.payment.mockResolvedValue({ ...payment, id: "pay_Auth", customer_id: s.customer_id, token_id: "token_New", amount: 500, created_at: now.getTime()/1000 });
  m.token.mockResolvedValue({ id: "token_New", method: "card", recurring: true, recurring_details: { status: "confirmed" }, card: { last4: "1111", network: "Visa" } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
const start = () => managePaymentMethod(body, "actor", "test", site);
const confirm = () => managePaymentMethod({ ...body, action: "verify", attemptId: "attempt", response }, "actor", "test", site);
it("starts only the bound existing subscription and prevents duplicate open requests", async () => {
  const r = await start(); expect(r.subscriptionId).toBe(s.id); expect(rows).toHaveLength(1); expect(rows[0].baseline).toEqual(methodSnapshot(s));
  await expect(start()).rejects.toThrow("earlier update"); expect(rows).toHaveLength(1);
});
it("denies foreign, deleted, completed and expired sites", async () => {
  projectExists = false; await expect(start()).rejects.toThrow("Site unavailable"); projectExists = true;
  deleted = true; await expect(start()).rejects.toThrow("Site unavailable"); deleted = false;
  await expect(managePaymentMethod(body,"actor","test",{ ...site,completed:true })).rejects.toThrow("Renew site");
  await expect(managePaymentMethod(body,"actor","test",{ ...site,canTrack:false })).rejects.toThrow("verified paid access");
  expect(rows).toHaveLength(0);
});
it("verifies, persists and returns masked method on reload; repeated callbacks are idempotent", async () => {
  await start(); m.provider.mockResolvedValue({ link, read: async () => ({ ...s, card_mandate_id: "new" }) });
  expect((await confirm()).result).toBe("verified"); expect((await confirm()).result).toBe("verified");
  expect(rows).toHaveLength(1); expect(rows[0].masked_method).toBe("Visa •••• 1111");
  const reload = await managePaymentMethod({ ...body,action:"status" },"actor","test",site);
  expect(reload.currentMethod).toBe("Visa •••• 1111");
});
it("keeps delayed confirmation pending and refreshes it without another authorization", async () => {
  await start(); expect((await confirm()).result).toBe("pending");
  m.provider.mockResolvedValue({ link, read: async () => ({ ...s, card_mandate_id: "new" }) });
  expect((await managePaymentMethod({ ...body,action:"status" },"actor","test",site)).result).toBe("verified"); expect(rows).toHaveLength(1);
});
it("does not accept forged or another actor's callback", async () => {
  await start(); await expect(managePaymentMethod({ ...body,action:"verify",attemptId:"attempt",response },"other","test",site)).rejects.toThrow("does not belong");
  await expect(managePaymentMethod({ ...body,action:"verify",attemptId:"attempt",response:{ ...response,razorpay_signature:"0".repeat(64) } },"actor","test",site)).rejects.toThrow("could not be verified");
  expect(rows[0].payment_id).toBeNull();
});
it("closes a cancelled authorization only after unchanged provider state", async () => {
  await start(); expect((await managePaymentMethod({ ...body,action:"dismiss",attemptId:"attempt" },"actor","test",site)).result).toBe("closed");
  expect(rows[0].state).toBe("closed"); expect(m.payment).not.toHaveBeenCalled();
});
it("does not report success or blindly retry when dates changed or dismissal is uncertain", async () => {
  await start(); m.provider.mockResolvedValue({ link,read:async()=>({ ...s,charge_at:s.charge_at!+1,card_mandate_id:"new" }) });
  expect((await confirm()).result).toBe("review"); await expect(start()).rejects.toThrow("earlier update");
});
it("failed authorization keeps the existing method and permits a fresh attempt", async () => {
  await start(); m.payment.mockResolvedValue({ ...payment,status:"failed" }); expect((await confirm()).result).toBe("closed");
  expect((await start()).subscriptionId).toBe(s.id);
});

it("does not present overdue collection as a future-method update", async () => {
  m.invoices.mockResolvedValue({ items: [{ subscription_id: s.id, amount_due: 299900, status: "issued" }] });
  await expect(start()).rejects.toThrow("outstanding or in progress"); expect(rows).toHaveLength(0);
});

it("checks actual invoices before the ConStat cutoff and rechecks provider state on refresh", async () => {
  const due = { ...s, charge_at: now.getTime()/1000 + 72*3600 };
  m.provider.mockResolvedValue({ link, read: async () => due });
  await expect(start()).rejects.toThrow("ConStat safeguard");
  expect(m.invoices).toHaveBeenCalled(); expect(rows).toHaveLength(0);
  m.invoices.mockResolvedValue({ items: [{ subscription_id: s.id, amount_due: 299900, status: "issued" }] });
  await expect(start()).rejects.toThrow("outstanding or in progress");
  m.invoices.mockResolvedValue({ items: [] });
  m.provider.mockResolvedValue({ link, read: async () => s });
  expect((await managePaymentMethod({ ...body, action: "status" },"actor","test",site)).restriction).toBeNull();
  expect((await start()).subscriptionId).toBe(s.id);
});
