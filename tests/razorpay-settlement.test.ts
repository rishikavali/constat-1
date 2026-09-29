import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ key: vi.fn(), store: vi.fn(), reconcile: vi.fn(), refund: vi.fn(), payment: vi.fn() }));
vi.mock("@/lib/razorpay/backend", () => ({ testEntitlementStore: mocks.store }));
vi.mock("@/lib/razorpay/client", () => ({ razorpayTestKeyId: mocks.key,
  fetchTestInvoice: vi.fn(), fetchTestRefund: mocks.refund, fetchTestPayment: mocks.payment, fetchTestPlan: vi.fn(), fetchTestSubscription: vi.fn() }));
vi.mock("@/lib/razorpay/entitlement", () => ({ reconcileTestCharge: mocks.reconcile }));
import { testEntitlementScope, settleConfiguredTestCharge, reconcileConfiguredTestPayment,
  reconcileConfiguredTestSubscription, reconcileConfiguredTestRefund } from "@/lib/razorpay/settlement";

describe("Test Mode settlement activation guard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("RAZORPAY_TEST_ENTITLEMENTS_ENABLED", "false");
    vi.stubEnv("RAZORPAY_TEST_SITE_BILLING_ENABLED", "false");
    vi.stubEnv("RAZORPAY_TEST_ENTITLEMENT_SUBSCRIPTION_ID", "sub_Reviewed");
    vi.stubEnv("RAZORPAY_TEST_SITE_PLAN_ID", "plan_Reviewed");
  });
  afterEach(() => vi.unstubAllEnvs());
  it("defaults to disabled, without touching keys, provider or database", async () => {
    expect(testEntitlementScope()).toBeNull();
    expect(await settleConfiguredTestCharge("pay_Fixture")).toBe("disabled");
    expect(await reconcileConfiguredTestPayment("pay_Fixture")).toBe("disabled");
    await reconcileConfiguredTestSubscription("sub_Reviewed");
    expect(mocks.key).not.toHaveBeenCalled(); expect(mocks.store).not.toHaveBeenCalled();
  });
  it("requires Test Mode credentials and an explicit subscription/plan allowlist", () => {
    vi.stubEnv("RAZORPAY_TEST_ENTITLEMENTS_ENABLED", "true");
    mocks.key.mockImplementationOnce(() => { throw new Error("live keys rejected"); });
    expect(() => testEntitlementScope()).toThrow("live keys");
    vi.stubEnv("RAZORPAY_TEST_ENTITLEMENT_SUBSCRIPTION_ID", "");
    expect(() => testEntitlementScope()).toThrow("explicitly reviewed");
    expect(mocks.store).not.toHaveBeenCalled();
  });
  it("never adopts unrelated payments and requests retry when refund evidence raced ahead", async () => {
    vi.stubEnv("RAZORPAY_TEST_ENTITLEMENTS_ENABLED", "true");
    const store = { charge: vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ link_id: "link-fixture" }),
      link: vi.fn().mockResolvedValue({ subscription_id: "sub_Unapproved" }) };
    mocks.store.mockReturnValue(store);
    expect(await reconcileConfiguredTestPayment("pay_Fixture")).toBe("awaiting_evidence");
    expect(await reconcileConfiguredTestPayment("pay_Fixture")).toBe("out_of_scope");
    await reconcileConfiguredTestSubscription("sub_Unapproved");
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });
  it("only reconciles stored charge evidence for the reviewed subscription", async () => {
    vi.stubEnv("RAZORPAY_TEST_ENTITLEMENTS_ENABLED", "true");
    const store = { latestCharge: vi.fn().mockResolvedValue({ payment_id: "pay_Fixture" }) };
    mocks.store.mockReturnValue(store);
    await reconcileConfiguredTestSubscription("sub_Reviewed");
    expect(mocks.reconcile).toHaveBeenCalledWith("pay_Fixture", store, expect.any(Object), { subscriptionId: "sub_Reviewed", planId: "plan_Reviewed" });
  });
  it("per-site mode requires the explicit server flag and exact plan, then still uses stored evidence", async () => {
    vi.stubEnv("RAZORPAY_TEST_ENTITLEMENTS_ENABLED", "true");
    vi.stubEnv("RAZORPAY_TEST_SITE_BILLING_ENABLED", "true");
    expect(testEntitlementScope()).toEqual({ planId: "plan_Reviewed" });
    const store = { latestCharge: vi.fn().mockResolvedValue({ payment_id: "pay_NewSite" }) };
    mocks.store.mockReturnValue(store);
    await reconcileConfiguredTestSubscription("sub_NewSite");
    expect(mocks.reconcile).toHaveBeenCalledWith("pay_NewSite", store, expect.any(Object), { planId: "plan_Reviewed" });
  });
  it("uses the freshly fetched refund, not a webhook's status; lagging processed refunds stay retryable", async () => {
    vi.stubEnv("RAZORPAY_TEST_ENTITLEMENTS_ENABLED", "true");
    mocks.store.mockReturnValue({ charge: vi.fn().mockResolvedValue({ link_id: "local-link" }), link: vi.fn().mockResolvedValue({ subscription_id: "sub_Reviewed" }) });
    mocks.refund.mockResolvedValue({ id: "rfnd_Fixture", payment_id: "pay_Fixture", currency: "INR", amount: 10, status: "processed" });
    mocks.payment.mockResolvedValueOnce({ amount_refunded: 0 }).mockResolvedValueOnce({ amount_refunded: 10 });
    mocks.reconcile.mockImplementation(async (_payment, _store, provider) => { await provider.payment("pay_Fixture"); return "refund_review"; });
    await expect(reconcileConfiguredTestRefund("rfnd_Fixture", "pay_Fixture")).rejects.toThrow("consistent");
    expect(await reconcileConfiguredTestRefund("rfnd_Fixture", "pay_Fixture")).toBe("refund_review");
    mocks.refund.mockResolvedValue({ id: "rfnd_Fixture", payment_id: "pay_Foreign", currency: "INR", amount: 10, status: "processed" });
    await expect(reconcileConfiguredTestRefund("rfnd_Fixture", "pay_Fixture")).rejects.toThrow("binding");
  });
});
