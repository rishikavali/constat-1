import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(), plan: vi.fn(), subscription: vi.fn(), payment: vi.fn(), create: vi.fn(),
  invoice: vi.fn(), invoices: vi.fn(), reserve: vi.fn(), bind: vi.fn(), find: vi.fn(), get: vi.fn(), replace: vi.fn(),
}));
vi.mock("@/lib/razorpay/client", () => ({
  fetchTestPlan: mocks.plan, fetchTestSubscription: mocks.subscription,
  fetchTestPayment: mocks.payment, createTestSubscription: mocks.create,
  razorpayTestKeyId: () => "rzp_test_fixture",
  fetchTestInvoice: mocks.invoice, fetchTestInvoices: mocks.invoices,
}));
vi.mock("@/lib/razorpay/test-auth", () => ({ authenticatedCompanyAdmin: mocks.admin }));
vi.mock("@/lib/razorpay/backend", () => ({ testBillingStore: () => ({ reserve: mocks.reserve, bind: mocks.bind, find: mocks.find, get: mocks.get, replace: mocks.replace }) }));

import { POST as start } from "@/app/api/razorpay/test-subscription/route";
import { POST as verify } from "@/app/api/razorpay/test-subscription/verify/route";
import { sealTestIntent, TEST_INTENT_COOKIE } from "@/lib/razorpay/test-intent";
import * as fixture from "./fixtures/razorpay";
import { subscriptionNotes } from "@/lib/razorpay/charge-evidence";

const organizationId = "00000000-0000-4000-8000-000000000001";
const userId = "00000000-0000-4000-8000-000000000002";
const projectId = "00000000-0000-4000-8000-000000000003";
const secret = "unit-test-only-secret";
const planId = "plan_Fixture";
const subscriptionId = "sub_Fixture";
const paymentId = "pay_Fixture";
const baseIntent = {
  organizationId, userId, planId, subscriptionId,
  projectIds: [projectId], siteCount: 1, amountPaise: 299900,
};
const cookie = () => `${TEST_INTENT_COOKIE}=${sealTestIntent({
  ...baseIntent, expiresAt: Date.now() + 60_000,
}, secret)}`;
const signedResponse = () => ({
  razorpay_payment_id: paymentId,
  razorpay_subscription_id: subscriptionId,
  razorpay_signature: createHmac("sha256", secret).update(`${paymentId}|${subscriptionId}`).digest("hex"),
});

function request(body: unknown = { organizationId, projectId }, headers: Record<string, string> = {}) {
  return new NextRequest("http://0.0.0.0:3000/api/razorpay/test-subscription", {
    method: "POST",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
let selections: { data: Array<{ project_id: string; status: string }>; error: null | { message: string } };
let project: { id: string; requires_payment: boolean } | null;

describe("Test Mode checkout route boundaries", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("RAZORPAY_TEST_CHECKOUT_ENABLED", "true");
    vi.stubEnv("RAZORPAY_TEST_SITE_BILLING_ENABLED", "true");
    vi.stubEnv("RAZORPAY_TEST_SITE_PLAN_ID", planId);
    vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", secret);
    selections = { data: [{ project_id: projectId, status: "requested" }], error: null };
    project = { id: projectId, requires_payment: true };
    // Deliberately read-only: any attempt to write or settle billing fails this mock.
    mocks.admin.mockResolvedValue({ user: { id: userId }, supabase: {
      rpc: vi.fn().mockResolvedValue({ data: { reopened: false, requiresPayment: false }, error: null }),
      from: (table: string) => {
        expect(table).toBe("projects");
        return { select: () => ({ eq: () => ({ eq: () => ({
          maybeSingle: async () => ({ data: project, error: selections.error })
        }) }) }) };
      },
    } });
    mocks.plan.mockResolvedValue({ id: planId, period: "monthly", interval: 1, item: { currency: "INR", amount: 299900 } });
    mocks.create.mockResolvedValue({ ...fixture.subscription, status: "created" });
    mocks.subscription.mockResolvedValue(fixture.subscription);
    mocks.payment.mockResolvedValue(fixture.payment);
    mocks.invoice.mockResolvedValue(fixture.invoice);
    mocks.reserve.mockResolvedValue({ created: true, link: { ...fixture.link, subscription_id: null, linked_at: null } });
    mocks.find.mockResolvedValue(fixture.link);
    mocks.get.mockResolvedValue(fixture.link);
    mocks.invoices.mockResolvedValue({ items: [fixture.invoice] });
    mocks.bind.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("starts through the browser-facing localhost origin without settling or activating sites", async () => {
    const response = await start(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ siteCount: 1, amountPaise: 299900 });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ plan_id: planId, quantity: 1, total_count: 120 }));
    expect(mocks.reserve).toHaveBeenCalledWith(organizationId, userId, planId, projectId);
    expect(mocks.bind).toHaveBeenCalledWith(fixture.link.id, subscriptionId);
    const intentCookie = response.cookies.get(`${TEST_INTENT_COOKIE}_${subscriptionId}`);
    expect(intentCookie).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/api/razorpay/test-subscription" });
  });

  it("supports a matching HTTPS proxy origin", async () => {
    const response = await start(request({ organizationId, projectId }, {
      host: "staging.example", origin: "https://staging.example",
      "x-forwarded-host": "staging.example", "x-forwarded-proto": "https",
    }));
    expect(response.status).toBe(200);
  });

  it.each([start, verify])("rejects external and missing origins and defaults to disabled", async (route) => {
    expect((await route(request({}, { origin: "https://external.example", "x-forwarded-host": "external.example" }))).status).toBe(403);
    expect((await route(request({}, { origin: "" }))).status).toBe(403);
    vi.stubEnv("RAZORPAY_TEST_CHECKOUT_ENABLED", "false");
    expect((await route(request())).status).toBe(404);
    expect(mocks.admin).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("blocks non-admins and unavailable billing reads without contacting the provider", async () => {
    mocks.admin.mockResolvedValueOnce(null);
    expect((await start(request())).status).toBe(403);
    selections.error = { message: "unavailable" };
    expect((await start(request())).status).toBe(503);
    expect(mocks.plan).not.toHaveBeenCalled();
  });

  it.each([start, verify])("returns a sanitized error on an unexpected auth read exception", async (route) => {
    mocks.admin.mockRejectedValueOnce(new Error("private transport diagnostics"));
    const response = await route(request(route === start ? { organizationId, projectId } : signedResponse(), { cookie: cookie() }));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private transport");
  });

  it("rejects the earlier INR 100 plan", async () => {
    mocks.plan.mockResolvedValueOnce({ id: planId, period: "monthly", interval: 1, item: { currency: "INR", amount: 10000 } });
    expect((await start(request())).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("never charges North or another grandfathered free site again", async () => {
    project = { id: projectId, requires_payment: false };
    expect((await start(request())).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("reuses only the exact pending subscription bound to the company, user and requested sites", async () => {
    mocks.reserve.mockResolvedValue({ created: false, link: fixture.link });
    mocks.subscription.mockResolvedValue({ ...fixture.subscription, status: "created" });
    expect((await start(request({ organizationId, projectId }, { cookie: cookie() }))).status).toBe(200);
    expect(mocks.create).not.toHaveBeenCalled();
    mocks.subscription.mockResolvedValue({ id: subscriptionId, plan_id: "plan_Wrong", quantity: 1, status: "created" });
    expect((await start(request({ organizationId, projectId }, { cookie: cookie() }))).status).toBe(502);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("verifies a captured first charge through localhost without any entitlement mutation", async () => {
    const response = await verify(request(signedResponse(), { cookie: cookie() }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ verified: true, initialChargeCaptured: true, status: "active" });
  });

  it("allows a webhook to settle the exact selection before browser confirmation without settling again", async () => {
    selections.data = [{ project_id: projectId, status: "paid" }];
    const response = await verify(request(signedResponse(), { cookie: cookie() }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ verified: true, initialChargeCaptured: true });
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.bind).not.toHaveBeenCalled();
  });

  it("rejects a changed durable site binding even if the browser reports success", async () => {
    mocks.find.mockResolvedValue({ ...fixture.link, project_ids: ["00000000-0000-4000-8000-000000000099"] });
    expect((await verify(request(signedResponse(), { cookie: cookie() }))).status).toBe(409);
    expect(mocks.payment).not.toHaveBeenCalled();
  });

  it("does not describe a nominal authorization as the first monthly payment", async () => {
    mocks.payment.mockResolvedValue({ id: paymentId, currency: "INR", amount: 100, status: "authorized", captured: false });
    mocks.subscription.mockResolvedValue({ ...fixture.subscription, status: "authenticated" });
    const response = await verify(request(signedResponse(), { cookie: cookie() }));
    expect(await response.json()).toMatchObject({ verified: true, initialChargeCaptured: false });
  });

  it("rejects switched users, changed site choices and mismatched payment signatures", async () => {
    mocks.admin.mockResolvedValueOnce({ user: { id: "another-user" } });
    expect((await verify(request(signedResponse(), { cookie: cookie() }))).status).toBe(403);
    mocks.find.mockResolvedValueOnce({ ...fixture.link, project_ids: [] });
    expect((await verify(request(signedResponse(), { cookie: cookie() }))).status).toBe(409);
    expect((await verify(request({ ...signedResponse(), razorpay_subscription_id: "sub_Other" }, { cookie: cookie() }))).status).toBe(400);
    expect(mocks.payment).not.toHaveBeenCalled();
  });

  it("reports pending provider state instead of claiming successful payment", async () => {
    mocks.payment.mockResolvedValue({ id: paymentId, currency: "INR", status: "created" });
    const response = await verify(request(signedResponse(), { cookie: cookie() }));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ verified: false, status: "processing" });
  });

  it("does not adopt the old cookie-only checkout or create a replacement for it", async () => {
    mocks.find.mockResolvedValue(null);
    expect((await verify(request(signedResponse(), { cookie: cookie() }))).status).toBe(409);
    expect((await start(request({ organizationId, projectId }, { cookie: cookie() }))).status).toBe(409);
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("blocks concurrent attempts and reuses the durable link even without a cookie", async () => {
    const pendingLink = { ...fixture.link, subscription_id: null, linked_at: null };
    mocks.reserve.mockResolvedValueOnce({ created: true, link: pendingLink })
      .mockResolvedValueOnce({ created: false, link: pendingLink })
      .mockResolvedValue({ created: false, link: fixture.link });
    const responses = await Promise.all([start(request()), start(request())]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    mocks.subscription.mockResolvedValue({ ...fixture.subscription, status: "created" });
    expect((await start(request())).status).toBe(200);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("does not retry an uncertain provider POST or return an uncommitted binding", async () => {
    mocks.create.mockRejectedValueOnce(new Error("timeout"));
    expect((await start(request())).status).toBe(502);
    mocks.reserve.mockResolvedValue({ created: false, link: { ...fixture.link, subscription_id: null } });
    expect((await start(request())).status).toBe(409);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    mocks.reserve.mockResolvedValue({ created: true, link: { ...fixture.link, subscription_id: null } });
    mocks.bind.mockRejectedValueOnce(new Error("database unavailable"));
    const response = await start(request());
    expect(response.status).toBe(502);
    expect(response.cookies.get(TEST_INTENT_COOKIE)).toBeUndefined();
    expect(await response.text()).not.toContain(subscriptionId);
  });

  it("replaces only an independently verified ended link and binds its one new reservation before checkout", async () => {
    const next = { ...fixture.link, id: "00000000-0000-4000-8000-000000000005", replaces_link_id: fixture.link.id, subscription_id: null };
    mocks.subscription.mockResolvedValue({ ...fixture.subscription, status: "cancelled", ended_at: fixture.invoice.billing_end });
    mocks.replace.mockResolvedValue({ created: true, link: next });
    mocks.create.mockResolvedValue({ ...fixture.subscription, id: "sub_Replacement", status: "created", notes: subscriptionNotes(next) });
    expect((await start(request({ organizationId, projectId, replaceLinkId: fixture.link.id }))).status).toBe(200);
    expect(mocks.replace).toHaveBeenCalledWith(fixture.link.id, userId, expect.objectContaining({ invoices_checked: true, status: "cancelled" }), expect.any(String));
    expect(mocks.bind).toHaveBeenCalledWith(next.id, "sub_Replacement");
    expect(mocks.reserve).not.toHaveBeenCalled();
    // Immediate provider start: neither the old expiry nor an unpaid gap is
    // carried into the successor's schedule or charged as an add-on.
    expect(mocks.create).toHaveBeenCalledWith({ plan_id: planId, quantity: 1,
      total_count: 120, notes: subscriptionNotes(next) });
    // Repeated request returns the already bound successor; no second POST.
    mocks.replace.mockResolvedValue({ created: false, link: { ...next, subscription_id: "sub_Replacement" } });
    mocks.subscription.mockImplementation(async id => id === subscriptionId ? { ...fixture.subscription, status: "cancelled", ended_at: fixture.invoice.billing_end }
      : { ...fixture.subscription, id, status: "created", notes: subscriptionNotes(next) });
    expect((await start(request({ organizationId, projectId, replaceLinkId: fixture.link.id }))).status).toBe(200);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("resumes an interrupted replacement checkout in another session using its existing subscription", async () => {
    const successor = { ...fixture.link, id: "00000000-0000-4000-8000-000000000005",
      replaces_link_id: fixture.link.id, subscription_id: "sub_Replacement" };
    mocks.reserve.mockResolvedValue({ created: false, link: successor });
    mocks.subscription.mockResolvedValue({ ...fixture.subscription, id: "sub_Replacement",
      status: "created", notes: subscriptionNotes(successor) });
    for (const response of [await start(request()), await start(request())]) {
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ subscriptionId: "sub_Replacement", amountPaise: 299900 });
      expect(response.cookies.get(`${TEST_INTENT_COOKIE}_sub_Replacement`)).toBeDefined();
    }
    expect(mocks.reserve).toHaveBeenCalledTimes(2);
    expect(mocks.replace).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.bind).not.toHaveBeenCalled();
    mocks.subscription.mockResolvedValue({ ...fixture.subscription, id: "sub_Replacement",
      status: "authenticated", notes: subscriptionNotes(successor) });
    const processing = await start(request());
    expect(processing.status).toBe(409);
    expect(await processing.json()).toMatchObject({ error: expect.stringContaining("Refresh payment status") });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects foreign replacement selection and a halted mandate before reserving or charging", async () => {
    mocks.get.mockResolvedValueOnce({ ...fixture.link, organization_id: "00000000-0000-4000-8000-000000000099" });
    expect((await start(request({ organizationId, projectId, replaceLinkId: fixture.link.id }))).status).toBe(409);
    mocks.subscription.mockResolvedValue({ ...fixture.subscription, status: "halted" });
    expect((await start(request({ organizationId, projectId, replaceLinkId: fixture.link.id }))).status).toBe(502);
    expect(mocks.replace).not.toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled();
  });
});
