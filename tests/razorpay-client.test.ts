import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { createTestSubscription, fetchTestPlan } from "@/lib/razorpay/client";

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
});
