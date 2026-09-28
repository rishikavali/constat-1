import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(), plan: vi.fn(), subscription: vi.fn(), payment: vi.fn(), create: vi.fn(),
  invoice: vi.fn(), reserve: vi.fn(), bind: vi.fn(), find: vi.fn(),
}));
vi.mock("@/lib/razorpay/client", () => ({
  fetchTestPlan: mocks.plan, fetchTestSubscription: mocks.subscription,
  fetchTestPayment: mocks.payment, createTestSubscription: mocks.create,
  razorpayTestKeyId: () => "rzp_test_fixture",
  fetchTestInvoice: mocks.invoice,
}));
vi.mock("@/lib/razorpay/test-auth", () => ({ authenticatedCompanyAdmin: mocks.admin }));
vi.mock("@/lib/razorpay/backend", () => ({ testBillingStore: () => ({ reserve: mocks.reserve, bind: mocks.bind, find: mocks.find }) }));

import { POST as start } from "@/app/api/razorpay/test-subscription/route";
import { POST as verify } from "@/app/api/razorpay/test-subscription/verify/route";
import { sealTestIntent, TEST_INTENT_COOKIE } from "@/lib/razorpay/test-intent";
import * as fixture from "./fixtures/razorpay";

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

function request(body: unknown = { organizationId }, headers: Record<string, string> = {}) {
  return new NextRequest("http://0.0.0.0:3000/api/razorpay/test-subscription", {
    method: "POST",
    headers: { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
let selections: { data: Array<{ project_id: string; status: string }>; error: null | { message: string } };
let account: { status: string; enforcement_started_at: string | null } | null;

describe("Test Mode checkout route boundaries", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("RAZORPAY_TEST_CHECKOUT_ENABLED", "true");
    vi.stubEnv("RAZORPAY_TEST_SITE_PLAN_ID", planId);
    vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", secret);
    selections = { data: [{ project_id: projectId, status: "requested" }], error: null };
    account = { status: "draft", enforcement_started_at: null };
    // Deliberately read-only: any attempt to write or settle billing fails this mock.
    mocks.admin.mockResolvedValue({ user: { id: userId }, supabase: {
      from: (table: string) => {
        expect(["company_billing_site_selections", "company_billing_accounts"]).toContain(table);
        return { select: () => ({ eq: (_column: string, id: string) => {
          expect(id).toBe(organizationId);
          return table === "company_billing_site_selections"
            ? Promise.resolve(selections)
            : { maybeSingle: async () => ({ data: account, error: null }) };
        } }) };
      },
    } });
    mocks.plan.mockResolvedValue({ id: planId, period: "monthly", interval: 1, item: { currency: "INR", amount: 299900 } });
    mocks.create.mockResolvedValue({ ...fixture.subscription, status: "created" });
    mocks.subscription.mockResolvedValue(fixture.subscription);
    mocks.payment.mockResolvedValue(fixture.payment);
    mocks.invoice.mockResolvedValue(fixture.invoice);
    mocks.reserve.mockResolvedValue({ created: true, link: { ...fixture.link, subscription_id: null, linked_at: null } });
    mocks.find.mockResolvedValue(fixture.link);
    mocks.bind.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("starts through the browser-facing localhost origin without settling or activating sites", async () => {
    const response = await start(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ siteCount: 1, amountPaise: 299900 });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ plan_id: planId, quantity: 1, total_count: 120 }));
    expect(mocks.reserve).toHaveBeenCalledWith(organizationId, userId, planId);
    expect(mocks.bind).toHaveBeenCalledWith(fixture.link.id, subscriptionId);
    const intentCookie = response.cookies.get(TEST_INTENT_COOKIE);
    expect(intentCookie).toMatchObject({ httpOnly: true, sameSite: "strict", path: "/api/razorpay/test-subscription" });
  });

  it("supports a matching HTTPS proxy origin", async () => {
    const response = await start(request({ organizationId }, {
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
    const response = await route(request(route === start ? { organizationId } : signedResponse(), { cookie: cookie() }));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private transport");
  });

  it("rejects the earlier INR 100 plan", async () => {
    mocks.plan.mockResolvedValueOnce({ id: planId, period: "monthly", interval: 1, item: { currency: "INR", amount: 10000 } });
    expect((await start(request())).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("blocks paid/enforced accounts rather than treating this as a mid-cycle addition", async () => {
    account = { status: "active", enforcement_started_at: "2026-01-01" };
    expect((await start(request())).status).toBe(409);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("reuses only the exact pending subscription bound to the company, user and requested sites", async () => {
    mocks.reserve.mockResolvedValue({ created: false, link: fixture.link });
    mocks.subscription.mockResolvedValue({ ...fixture.subscription, status: "created" });
    expect((await start(request({ organizationId }, { cookie: cookie() }))).status).toBe(200);
    expect(mocks.create).not.toHaveBeenCalled();
    mocks.subscription.mockResolvedValue({ id: subscriptionId, plan_id: "plan_Wrong", quantity: 1, status: "created" });
    expect((await start(request({ organizationId }, { cookie: cookie() }))).status).toBe(502);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("verifies a captured first charge through localhost without any entitlement mutation", async () => {
    const response = await verify(request(signedResponse(), { cookie: cookie() }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ verified: true, initialChargeCaptured: true, status: "active" });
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
    selections.data = [];
    expect((await verify(request(signedResponse(), { cookie: cookie() }))).status).toBe(409);
    selections.data = [{ project_id: projectId, status: "requested" }];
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
    expect((await start(request({ organizationId }, { cookie: cookie() }))).status).toBe(409);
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
});
