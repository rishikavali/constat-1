import "server-only";
import { holdDatabase } from "./site-subscription-hold-server";
import { stopDeletionSubscription, type SiteDeletion } from "./site-deletion";
import { fetchTestSubscription, fetchTestPlan, changeTestSubscriptionHold } from "./razorpay/client";
import { fetchLiveSubscription, fetchLivePlan, changeLiveSubscriptionHold } from "./razorpay/live-client";
import { subscriptionMatches } from "./razorpay/charge-evidence";
import { removeSiteDiaryPhotos } from "./site-diary-media";

export async function deleteVerifiedSite(projectId: string, actor: string, proof: string) {
  const db = holdDatabase();
  const step = async (action: string, subscription_key?: string, provider_status?: string) => {
    const result = await db.rpc("site_deletion_step", { target_project: projectId, actor, proof, action, subscription_key, provider_status });
    if (result.error) throw new Error(result.error.message);
    return result.data;
  };
  await step("verify");
  const deletion = await step("begin") as unknown as SiteDeletion;
  if (deletion.deleted_at) return;
  const mode = await db.rpc("billing_runtime_mode");
  if (mode.error) throw new Error("Billing mode could not be checked. Retry deletion.");
  for (const link of deletion.subscriptions) {
    if (link.confirmed) continue;
    if (mode.data !== link.mode || process.env[`RAZORPAY_${link.mode.toUpperCase()}_SITE_BILLING_ENABLED`] !== "true") throw new Error("This site's billing mode is unavailable here. Deletion cannot be completed until its subscription is checked.");
    const stored = await db.from(link.mode === "test" ? "razorpay_test_subscriptions" : "razorpay_live_subscriptions").select("*").eq("id", link.linkId).single();
    if (stored.error || stored.data.organization_id !== deletion.organization_id || stored.data.project_ids.length !== 1 || stored.data.project_ids[0] !== projectId) throw new Error("Site subscription binding could not be verified.");
    const plan = await (link.mode === "test" ? fetchTestPlan : fetchLivePlan)(link.planId);
    await stopDeletionSubscription(link, {
      async read() {
        const subscription = await (link.mode === "test" ? fetchTestSubscription : fetchLiveSubscription)(link.subscriptionId);
        if (!subscriptionMatches(stored.data, subscription, plan)) throw new Error("Razorpay subscription does not match this site. Deletion is blocked.");
        return subscription;
      },
      cancel: () => (link.mode === "test" ? changeTestSubscriptionHold : changeLiveSubscriptionHold)(link.subscriptionId, "end"),
      claim: async () => (await step("claim", link.key) as { claimed?: boolean }).claimed === true,
      rejected: async () => { await step("rejected", link.key); },
      confirm: async status => { await step("confirmed", link.key, status); },
    });
  }
  // Storage API removes the objects themselves, not just database metadata.
  await removeSiteDiaryPhotos(db.storage, deletion.organization_id, projectId);
  for (let batch = 0; batch < 10; batch++) {
    const paths = await step("media") as string[];
    if (!paths.length) { await step("finish"); return; }
    const removed = await db.storage.from("constat-private-media").remove(paths);
    if (removed.error) throw new Error("Billing has stopped, but attachment cleanup failed. Retry deletion to finish safely.");
  }
  throw new Error("Billing has stopped. More attachments remain; retry deletion to continue cleanup safely.");
}
