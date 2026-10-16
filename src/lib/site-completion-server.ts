import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database, Json } from "./supabase/database.types";
import { completeSiteCancellation } from "./complete-site";
import { testSiteLink, cancellationStore as testCancellation, testSubscriptionManagement } from "./razorpay/backend";
import { liveSiteLink, cancellationStore as liveCancellation, liveSubscriptionManagement } from "./razorpay/live-backend";
import { fetchTestSubscription, fetchTestPlan, cancelTestSubscription } from "./razorpay/client";
import { fetchLiveSubscription, fetchLivePlan, cancelLiveSubscription } from "./razorpay/live-client";
import { testEntitlementScope } from "./razorpay/settlement";
import { liveEntitlementScope } from "./razorpay/live-settlement";
import { beginSiteHold, holdProvider, settleSiteHold, siteHold } from "./site-subscription-hold-server";
import { holdFacts } from "./site-subscription-hold";

export async function completeSite(project: { id: string; organization_id: string; requires_payment: boolean }, actor: string, mode: "test" | "live", confirm: boolean) {
  const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: existing, error } = await db.from("project_completions").select("*").eq("project_id", project.id).maybeSingle();
  if (error) throw new Error("Completion status could not be loaded. Please retry.");
  const hold = await siteHold(project.id);
  if (hold && existing && !existing.reopened_at) {
    if (!confirm && hold.phase === "pausing") return { completed: false, effective: hold.period_end, resumable: true };
    if (confirm && hold.phase === "pausing") await settleSiteHold(hold);
    return { completed: true, effective: hold.period_end, resumable: hold.phase !== "active" };
  }
  if (existing && !existing.reopened_at) return { completed: true, effective: existing.renewal_stops_at };
  const link = await (mode === "test" ? testSiteLink : liveSiteLink)(project.organization_id, project.id);
  let facts: import("./complete-site").CompletionEvidence;
  if (!link) {
    if (project.requires_payment) throw new Error("No verified subscription is linked. Contact support before completing this site.");
    facts = { outcome: "no_subscription", effective: null };
  } else {
    const scope = mode === "test" ? testEntitlementScope() : liveEntitlementScope();
    if (!scope || process.env[`RAZORPAY_${mode.toUpperCase()}_SITE_BILLING_ENABLED`] !== "true" ||
      link.plan_id !== scope.planId || scope.subscriptionId && link.subscription_id !== scope.subscriptionId) {
      throw new Error("Site cancellation is unavailable in this environment.");
    }
    const management = await (mode === "test" ? testSubscriptionManagement : liveSubscriptionManagement)(link.id);
    const provider = await holdProvider(project.organization_id, project.id, mode);
    const subscription = await provider.read();
    if (subscription.status === "active" && (!management || management.cancellation_state === "none")) {
      if (!confirm) return { completed: false, effective: holdFacts(subscription).end, resumable: true };
      const pending = await beginSiteHold(project.id, actor, "complete", { ...holdFacts(subscription), link: link.id, mode, checked: new Date().toISOString() });
      if (!pending) throw new Error("Site completion could not be reserved.");
      const finished = await settleSiteHold(pending);
      return { completed: true, effective: finished.period_end, resumable: true };
    }
    facts = await completeSiteCancellation(link, project.id, actor, {
      ...(mode === "test" ? testCancellation() : liveCancellation()),
      async state(id) { return (await (mode === "test" ? testSubscriptionManagement : liveSubscriptionManagement)(id))?.cancellation_state ?? "none"; },
      async releaseRejected(id) {
        const { error } = await db.rpc("release_rejected_site_cancellation", { target_link: id, target_mode: mode });
        if (error) throw new Error("Cancellation rejection needs review. Retry will check status safely.");
      },
    }, mode === "test" ? { subscription: fetchTestSubscription, plan: fetchTestPlan, cancel: cancelTestSubscription }
      : { subscription: fetchLiveSubscription, plan: fetchLivePlan, cancel: cancelLiveSubscription }, confirm);
  }
  if (!confirm) return { completed: false, effective: facts.effective };
  const { data, error: finishError } = await db.rpc("finish_site_completion", {
    target_project: project.id, actor, facts: { ...facts, mode } as Json, checked: new Date().toISOString(),
  }).single();
  if (finishError || !data || data.project_id !== project.id) throw new Error("Completion could not be saved. Retry will check the confirmed cancellation without cancelling again.");
  return { completed: true, effective: data.renewal_stops_at };
}
