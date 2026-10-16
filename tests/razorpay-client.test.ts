import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { createTestSubscription, fetchTestPlan, cancelTestSubscription, fetchTestInvoices, fetchTestRefund } from "@/lib/razorpay/client";

describe("Razorpay Test Mode adapter", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    vi.stubEnv("RAZORPAY_TEST_KEY_ID", "rzp_test_fixture");
    vi.stubEnv("RAZORPAY_TEST_KEY_SECRET", "unit-test-only-secret");
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("rejects live credentials before any network request", async () => {
    vi.stubEnv("RAZORPAY_TEST_KEY_ID", "rzp_live_fixture");
    await expect(fetchTestPlan("plan_Fixture")).rejects.toThrow("Test Mode credentials are not configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never returns provider bodies in failure messages", async () => {
    fetchMock.mockResolvedValue(new Response("private provider details", { status: 401 }));
    await expect(fetchTestPlan("plan_Fixture")).rejects.toThrow("Razorpay Test Mode request failed (401).");
  });

  it("uses only the Test Mode adapter and disables customer notification", async () => {
    fetchMock.mockResolvedValue(Response.json({ id: "sub_Fixture" }));
    await createTestSubscription({ plan_id: "plan_Fixture", quantity: 2, total_count: 120 });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.razorpay.com/v1/subscriptions");
    expect(options.cache).toBe("no-store");
    expect(JSON.parse(options.body)).toMatchObject({ quantity: 2, total_count: 120, customer_notify: false });
  });
  it("cancels only at cycle end, with no refund or immediate cancellation request", async () => {
    fetchMock.mockResolvedValue(Response.json({ id: "sub_Fixture" }));
    await cancelTestSubscription("sub_Fixture");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.razorpay.com/v1/subscriptions/sub_Fixture/cancel");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ cancel_at_cycle_end: true });
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
  });
  it("uses bounded invoice/refund GETs and rejects unsafe identifiers", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(Response.json({ items: [] })));
    await fetchTestInvoices("sub_Fixture", 10); await fetchTestRefund("rfnd_Fixture");
    expect(fetchMock.mock.calls.map(call => call[0])).toEqual([
      "https://api.razorpay.com/v1/invoices?subscription_id=sub_Fixture&count=10&skip=10", "https://api.razorpay.com/v1/refunds/rfnd_Fixture",
    ]);
    expect(() => fetchTestInvoices("sub_Fixture", -1)).toThrow();
    expect(() => fetchTestRefund("../payments")).toThrow();
  });
});
