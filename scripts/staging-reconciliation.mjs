// Dispatch through the Worker binding. The bearer must never follow a redirect
// or be sent to a configurable network destination.
export async function scheduled(event, env) {
  const secret = env.RAZORPAY_TEST_RECONCILE_SECRET;
  if (event.cron !== "0 3 * * *" ||
      env.CONSTAT_DEPLOYMENT_ENV !== "staging" ||
      env.NEXT_PUBLIC_SUPABASE_URL !== "https://ckyhjqyswmswewmkwcnb.supabase.co" ||
      env.RAZORPAY_LIVE_ENABLED !== "false" ||
      env.RAZORPAY_TEST_RECONCILE_ENABLED !== "true" ||
      env.RAZORPAY_TEST_ENTITLEMENTS_ENABLED !== "true" ||
      env.RAZORPAY_TEST_SITE_BILLING_ENABLED !== "true" ||
      !env.RAZORPAY_TEST_KEY_ID?.startsWith("rzp_test_") ||
      !secret || secret.length < 32) {
    throw new Error("Staging reconciliation is disabled or misconfigured.");
  }

  const result = await env.WORKER_SELF_REFERENCE.fetch(
    "https://constat-staging.internal/api/razorpay/test-reconcile",
    { method: "GET", redirect: "manual", headers: { Authorization: `Bearer ${secret}` } },
  );
  if (result.status !== 200) throw new Error(`Reconciliation returned HTTP ${result.status}.`);
  const { checked, failed } = await result.json();
  if (failed !== 0 || !Number.isSafeInteger(checked) || checked < 0 || checked > 3) {
    throw new Error("Invalid reconciliation result.");
  }
  console.log("Staging reconciliation", { scheduledTime: event.scheduledTime, checked, failed });
}
