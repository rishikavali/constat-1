import "server-only";

/** Three independent boundaries: an explicit server switch, a named non-staging
 * deployment, and the database's owner-configured mode. No key substitution. */
export function assertLiveDeployment() {
  const ref = process.env.CONSTAT_LIVE_SUPABASE_PROJECT_REF;
  let url: URL;
  try { url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""); } catch { throw new Error("Live deployment is not configured."); }
  if (process.env.RAZORPAY_LIVE_ENABLED !== "true" || process.env.CONSTAT_DEPLOYMENT_ENV !== "production" ||
    !/^[a-z]{20}$/.test(ref ?? "") || ref === "ckyhjqyswmswewmkwcnb" ||
    url.protocol !== "https:" || url.host !== `${ref}.supabase.co` || url.username || url.password ||
    process.env.RAZORPAY_TEST_CHECKOUT_ENABLED === "true" || process.env.RAZORPAY_TEST_WEBHOOK_ENABLED === "true" ||
    process.env.RAZORPAY_TEST_ENTITLEMENTS_ENABLED === "true" || process.env.RAZORPAY_TEST_RECONCILE_ENABLED === "true") {
    throw new Error("Live billing is disabled or the deployment boundary is invalid.");
  }
}
