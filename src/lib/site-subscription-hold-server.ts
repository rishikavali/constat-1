import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "./supabase/database.types";
import { holdFacts, settleSubscriptionHold, type SubscriptionHold } from "./site-subscription-hold";
import { testSiteLink } from "./razorpay/backend";
import { liveSiteLink } from "./razorpay/live-backend";
import { fetchTestSubscription, fetchTestPlan, changeTestSubscriptionHold } from "./razorpay/client";
import { fetchLiveSubscription, fetchLivePlan, changeLiveSubscriptionHold } from "./razorpay/live-client";
import { subscriptionMatches } from "./razorpay/charge-evidence";
import { testEntitlementScope } from "./razorpay/settlement";
import { liveEntitlementScope } from "./razorpay/live-settlement";

export const holdDatabase = () => createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
export async function siteHold(projectId: string) {
  const { data, error } = await holdDatabase().from("site_subscription_holds").select("*").eq("project_id", projectId).maybeSingle();
  if (error) throw new Error("Site billing state could not be loaded. Please retry.");
  return data;
}
export async function holdProvider(company: string, projectId: string, mode: "test" | "live") {
  const scope = mode === "test" ? testEntitlementScope() : liveEntitlementScope();
  const link = await (mode === "test" ? testSiteLink : liveSiteLink)(company, projectId);
  if (!scope || !link?.subscription_id || link.project_ids.length !== 1 || link.project_ids[0] !== projectId ||
    link.plan_id !== scope.planId || scope.subscriptionId && scope.subscriptionId !== link.subscription_id ||
    process.env[`RAZORPAY_${mode.toUpperCase()}_SITE_BILLING_ENABLED`] !== "true") throw new Error("Site billing is unavailable in this environment.");
  const read = async () => {
    const [s, plan] = await Promise.all([(mode === "test" ? fetchTestSubscription : fetchLiveSubscription)(link.subscription_id!),
      (mode === "test" ? fetchTestPlan : fetchLivePlan)(link.plan_id)]);
    if (!subscriptionMatches(link, s, plan)) throw new Error("Site subscription binding mismatch.");
    return s;
  };
  return { link, read, mutate: (action: "pause" | "resume" | "end") =>
    (mode === "test" ? changeTestSubscriptionHold : changeLiveSubscriptionHold)(link.subscription_id!, action) };
}
export async function settleSiteHold(hold: SubscriptionHold) {
  if (hold.phase === "resuming" && !hold.dispatched && Date.parse(hold.period_end) <= Date.now()) {
    const recovered = await beginSiteHold(hold.project_id, hold.actor, "expire", {}, hold.generation);
    if (!recovered) throw new Error("Site lifecycle changed. Refresh before retrying.");
    hold = recovered;
  }
  const provider = await holdProvider(hold.organization_id, hold.project_id, hold.payment_mode);
  if (provider.link.id !== hold.link_id || provider.link.subscription_id !== hold.subscription_id) throw new Error("The site's subscription binding changed.");
  const db = holdDatabase();
  const args = { target_project: hold.project_id, operation: hold.operation_id };
  const settled = await settleSubscriptionHold(hold, { ...provider,
    async dispatch() {
      const r = await db.rpc("dispatch_site_subscription_hold", args);
      if (r.error) throw new Error("Billing operation could not be reserved.");
      return r.data === true;
    },
    async fail(rejected) {
      const r = await db.rpc("fail_site_subscription_hold", { ...args, rejected });
      if (r.error) throw new Error("Provider confirmation needs review. Retry checks status safely.");
    },
    async finish(subscription) {
      const r = await db.rpc("finish_site_subscription_hold", { ...args, facts: holdFacts(subscription), checked: new Date().toISOString() });
      if (r.error || !r.data?.project_id) throw new Error("Billing confirmation could not be saved. The site stays read-only; retry checks provider status.");
      return r.data;
    },
  });
  // A late pause confirmation can now proceed to expiry cleanup. The database
  // generation check prevents this follow-up from ending a reopened site.
  if (settled.phase === "paused" && Date.parse(settled.period_end) <= Date.now()) {
    const ending = await beginSiteHold(settled.project_id, settled.actor, "expire", {}, settled.generation);
    if (ending?.phase === "ending") return settleSiteHold(ending);
  }
  return settled;
}
export async function beginSiteHold(projectId: string, actor: string, action: "complete" | "reopen" | "expire", facts: Json = {}, generation?: string) {
  const r = await holdDatabase().rpc("begin_site_subscription_hold", { target_project: projectId, actor, action, facts, expected_generation: generation });
  if (r.error) throw new Error(r.error.message || "The site lifecycle operation could not be started.");
  return r.data?.project_id ? r.data : null;
}
