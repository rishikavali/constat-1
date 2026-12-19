import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoice as fixtureInvoice } from "./fixtures/razorpay";
import { siteStartLabel, verifiedSitePaymentDate } from "@/lib/site-start-date";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ user: vi.fn(), userFrom: vi.fn(), rpc: vi.fn(), backend: vi.fn(), backendFrom: vi.fn(), invoice: vi.fn(), liveInvoice: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: m.user }, from: m.userFrom, rpc: m.rpc }) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: m.backend }));
vi.mock("@/lib/razorpay/client", () => ({ fetchTestInvoice: m.invoice }));
vi.mock("@/lib/razorpay/live-client", () => ({ fetchLiveInvoice: m.liveInvoice }));
import { siteStartDates } from "@/lib/site-start-date-server";
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>, projects: Row[], counter = 0;
function query(rows: Row[]) {
  let result = [...rows];
  const q = {
    select: () => q,
    eq: (key: string, value: unknown) => { result = result.filter(r => r[key] === value); return q; },
    in: (key: string, values: unknown[]) => { result = result.filter(r => values.includes(r[key])); return q; },
    order: () => q,
    range: (start: number, end: number) => { result = result.slice(start, end + 1); return q; },
    maybeSingle: async () => ({ data: result[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: result, error: null }).then(resolve),
  };
  return q;
}
const period = { payment_id: "pay_Fixture", link_id: "old", period_start: "2026-01-01T00:00:00.000Z", period_end: "2026-02-01T00:00:00.000Z" };
const charge = { payment_id: "pay_Fixture", link_id: "old", invoice_id: "inv_Fixture", amount_paise: 299900, currency: "INR" };
const paidAt = Date.parse("2026-01-02T18:45:00Z") / 1000;
beforeEach(() => {
  vi.clearAllMocks(); counter++;
  projects = [{ id: "site-a", organization_id: "org", requires_payment: true }, { id: "site-b", organization_id: "org", requires_payment: true }, { id: "legacy", organization_id: "org", requires_payment: false }];
  tables = {
    razorpay_test_subscription_sites: [{ project_id: "site-a", organization_id: "org", link_id: "old" }, { project_id: "site-a", organization_id: "org", link_id: "replacement" }, { project_id: "site-b", organization_id: "org", link_id: "auth-only" }],
    razorpay_test_subscriptions: [{ id: "old", organization_id: "org", subscription_id: "sub_Fixture" }, { id: "replacement", organization_id: "org", subscription_id: "sub_Replacement" }],
    razorpay_test_entitlement_periods: [{ ...period, organization_id: "org" }],
    razorpay_test_charges: [{ ...charge, invoice_id: `inv_Test${counter}` }],
  };
  m.user.mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
  m.rpc.mockResolvedValue({ data: "test", error: null });
  m.userFrom.mockImplementation(() => query(projects));
  m.backend.mockReturnValue({ from: m.backendFrom });
  m.backendFrom.mockImplementation(table => query(tables[table] ?? []));
  m.invoice.mockImplementation(async id => ({ ...fixtureInvoice, id, paid_at: paidAt }));
});

describe("verified site start date", () => {
  it("uses the invoice payment timestamp in Kolkata, not period start or webhook arrival", async () => {
    expect(await siteStartDates("org")).toEqual({ "site-a": { status: "verified", date: "2026-01-03" }, "site-b": { status: "awaiting" }, legacy: { status: "free" } });
    expect(siteStartLabel({ status: "verified", date: "2026-01-03" })).toBe("3 Jan 2026");
    expect(siteStartLabel({ status: "awaiting" })).toBe("Awaiting first payment");
    expect(m.liveInvoice).not.toHaveBeenCalled();
  });
  it("distinguishes free access without payments from an unverifiable historical payment", async () => {
    projects[0].requires_payment = false;
    m.invoice.mockRejectedValue(new Error("Provider unavailable"));
    const dates = await siteStartDates("org");
    expect(siteStartLabel(dates.legacy)).toBe("No paid subscription");
    expect(dates["site-a"]).toEqual({ status: "missing" });
    expect(siteStartLabel(dates["site-a"])).toBe("First-payment evidence unavailable");
  });
  it("keeps the earliest payment across renewals/replacements, completion, reopening and refunds", async () => {
    tables.razorpay_test_entitlement_periods.push({ ...period, payment_id: "pay_Later", link_id: "replacement", organization_id: "org" });
    tables.razorpay_test_charges.push({ ...charge, payment_id: "pay_Later", link_id: "replacement", invoice_id: `inv_Later${counter}` });
    m.invoice.mockImplementation(async id => ({ ...fixtureInvoice, id, ...(id.includes("Later") ? { payment_id: "pay_Later", subscription_id: "sub_Replacement", paid_at: paidAt + 31 * 86400 } : { paid_at: paidAt }) }));
    for (const status of ["active", "completed", "reopened"]) {
      projects[0].status = status;
      tables.razorpay_test_entitlement_periods[0].refund_review_at = "2026-03-01";
      expect((await siteStartDates("org"))["site-a"]).toEqual({ status: "verified", date: "2026-01-03" });
    }
    expect(m.invoice).toHaveBeenCalledTimes(2); // immutable invoice timestamps reused
  });
  it("does not count an authorization payment without a verified paid entitlement", async () => {
    tables.razorpay_test_charges.push({ ...charge, link_id: "auth-only", payment_id: "pay_Auth", amount_paise: 100 });
    expect((await siteStartDates("org"))["site-b"]).toEqual({ status: "awaiting" });
    expect(m.invoice).toHaveBeenCalledTimes(1);
  });
  it("reports absent, mismatched and future provider timestamps instead of guessing", () => {
    for (const patch of [{ paid_at: null }, { paid_at: 0 }, { paid_at: Date.now() / 1000 + 3600 }, { paid_at: paidAt, payment_id: "pay_Auth" }, { paid_at: paidAt, amount_paid: 100 }])
      expect(verifiedSitePaymentDate(period, charge, "sub_Fixture", { ...fixtureInvoice, ...patch })).toBeNull();
  });
  it("keeps missing evidence explicit and retryable", async () => {
    m.invoice.mockRejectedValue(new Error("Provider unavailable"));
    expect((await siteStartDates("org"))["site-a"]).toEqual({ status: "missing" });
    m.invoice.mockImplementation(async id => ({ ...fixtureInvoice, id, paid_at: paidAt }));
    expect((await siteStartDates("org"))["site-a"].status).toBe("verified");
  });
  it("does not cache an invoice whose payment timestamp is still missing", async () => {
    m.invoice.mockImplementation(async id => ({ ...fixtureInvoice, id, paid_at: null }));
    expect((await siteStartDates("org"))["site-a"].status).toBe("missing");
    m.invoice.mockImplementation(async id => ({ ...fixtureInvoice, id, paid_at: paidAt }));
    expect((await siteStartDates("org"))["site-a"].status).toBe("verified");
    expect(m.invoice).toHaveBeenCalledTimes(2);
  });
  it("uses only RLS-visible sites of the requested company", async () => {
    projects = projects.filter(p => p.id === "site-b");
    expect(await siteStartDates("org")).toEqual({ "site-b": { status: "awaiting" } });
    expect(m.invoice).not.toHaveBeenCalled();
    expect(await siteStartDates("another-company")).toEqual({});
  });
  it("does not turn database errors or unauthenticated access into an unpaid date", async () => {
    m.user.mockResolvedValue({ data: { user: null }, error: null });
    await expect(siteStartDates("org")).rejects.toThrow("Sign in");
    expect(m.backend).not.toHaveBeenCalled();
    m.user.mockResolvedValue({ data: { user: { id: "owner" } }, error: null });
    m.rpc.mockResolvedValue({ data: null, error: { message: "failed" } });
    await expect(siteStartDates("org")).rejects.toThrow("could not be checked");
  });
});
