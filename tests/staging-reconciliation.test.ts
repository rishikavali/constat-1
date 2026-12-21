import { afterEach, expect, it, vi } from "vitest";
import { scheduled } from "../scripts/staging-reconciliation.mjs";

const event = { cron: "0 3 * * *", scheduledTime: 1234 };
function staging() {
  return {
    CONSTAT_DEPLOYMENT_ENV: "staging",
    NEXT_PUBLIC_SUPABASE_URL: "https://ckyhjqyswmswewmkwcnb.supabase.co",
    RAZORPAY_LIVE_ENABLED: "false",
    RAZORPAY_TEST_RECONCILE_ENABLED: "true",
    RAZORPAY_TEST_ENTITLEMENTS_ENABLED: "true",
    RAZORPAY_TEST_SITE_BILLING_ENABLED: "true",
    RAZORPAY_TEST_KEY_ID: "rzp_test_fixture",
    RAZORPAY_TEST_RECONCILE_SECRET: "x".repeat(32),
    WORKER_SELF_REFERENCE: { fetch: vi.fn() },
  };
}
afterEach(() => { vi.restoreAllMocks(); });

it("dispatches one authenticated staging GET over the service binding and logs only counts and time", async () => {
  const env = staging();
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  env.WORKER_SELF_REFERENCE.fetch.mockResolvedValue(Response.json({ checked: 1, failed: 0 }));
  await scheduled(event, env);
  expect(env.WORKER_SELF_REFERENCE.fetch).toHaveBeenCalledExactlyOnceWith(
    "https://constat-staging.internal/api/razorpay/test-reconcile",
    { method: "GET", redirect: "manual", headers: { Authorization: `Bearer ${env.RAZORPAY_TEST_RECONCILE_SECRET}` } },
  );
  expect(log).toHaveBeenCalledExactlyOnceWith("Staging reconciliation", { scheduledTime: 1234, checked: 1, failed: 0 });
});

it.each([
  { CONSTAT_DEPLOYMENT_ENV: "production" }, { NEXT_PUBLIC_SUPABASE_URL: "https://other.supabase.co" },
  { RAZORPAY_LIVE_ENABLED: "true" }, { RAZORPAY_TEST_RECONCILE_ENABLED: "false" },
  { RAZORPAY_TEST_ENTITLEMENTS_ENABLED: "false" }, { RAZORPAY_TEST_SITE_BILLING_ENABLED: "false" },
  { RAZORPAY_TEST_KEY_ID: "rzp_live_fixture" }, { RAZORPAY_TEST_RECONCILE_SECRET: "" },
])("blocks unsafe or incomplete configuration %#", async (overrides) => {
  const env = { ...staging(), ...overrides };
  await expect(scheduled(event, env)).rejects.toThrow("disabled or misconfigured");
  expect(env.WORKER_SELF_REFERENCE.fetch).not.toHaveBeenCalled();
});

it("rejects unexpected schedules, redirects, provider failures and incomplete responses", async () => {
  const env = staging();
  await expect(scheduled({ ...event, cron: "* * * * *" }, env)).rejects.toThrow();
  expect(env.WORKER_SELF_REFERENCE.fetch).not.toHaveBeenCalled();
  for (const response of [Response.redirect("https://example.test"), new Response(null, { status: 503 }),
    Response.json({ failed: 1 }), Response.json({})]) {
    env.WORKER_SELF_REFERENCE.fetch.mockResolvedValueOnce(response);
    await expect(scheduled(event, env)).rejects.toThrow();
  }
});
