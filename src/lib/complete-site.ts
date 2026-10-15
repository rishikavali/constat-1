import type { RazorpayPlan, RazorpaySubscription } from "./razorpay/client";
import type { TestSubscriptionLink } from "./supabase/razorpay-test.types";
import type { CancellationStore } from "./razorpay/management";
import { CancellationRejected } from "./razorpay/cancellation-error";
import { subscriptionMatches } from "./razorpay/charge-evidence";

export type CompletionEvidence = { outcome: "accepted" | "ended" | "no_subscription"; effective: string | null; subscription?: string; link?: string; status?: string };
export interface CompletionProvider {
  subscription(id: string): Promise<RazorpaySubscription>;
  plan(id: string): Promise<RazorpayPlan>;
  cancel(id: string): Promise<RazorpaySubscription>;
}
export interface CompletionCancellationStore extends CancellationStore {
  state(link: string): Promise<string>;
  releaseRejected(link: string): Promise<void>;
}
const terminal = (s: RazorpaySubscription) => ["cancelled", "completed", "expired"].includes(s.status);
function evidence(link: TestSubscriptionLink, s: RazorpaySubscription, ended = false): CompletionEvidence {
  const seconds = ended ? s.ended_at || s.current_end || Math.floor(Date.now() / 1000) : s.current_end;
  if (!seconds || !Number.isFinite(seconds) || (!ended && seconds * 1000 < Date.now())) {
    throw new Error("The provider's cancellation date needs review. Site completion has not been recorded.");
  }
  return { outcome: ended ? "ended" : "accepted", effective: new Date(seconds * 1000).toISOString(), subscription: s.id, link: link.id, status: s.status };
}
/** Reuses the subscription binding and serialized cancellation ledger. A retry
 * always reads provider state; an unknown POST is never blindly repeated. */
export async function completeSiteCancellation(link: TestSubscriptionLink, projectId: string, actor: string,
  store: CompletionCancellationStore, provider: CompletionProvider, confirm: boolean): Promise<CompletionEvidence> {
  if (!link.subscription_id || link.project_ids.length !== 1 || link.project_ids[0] !== projectId) {
    throw new Error("A subscription bound only to this site is required. Contact support.");
  }
  const [subscription, plan, state] = await Promise.all([
    provider.subscription(link.subscription_id), provider.plan(link.plan_id), store.state(link.id),
  ]);
  if (!subscriptionMatches(link, subscription, plan)) throw new Error("Site subscription binding mismatch.");
  if (terminal(subscription)) return evidence(link, subscription, true);
  if (subscription.status !== "active") throw new Error("This subscription state needs support review before completion. No cancellation was sent.");
  const result = evidence(link, subscription);
  if (state === "accepted") return result;
  if (state !== "none") throw new Error("Cancellation is not yet confirmed. Retry checks the provider without sending another cancellation. Contact support if it remains uncertain.");
  if (!confirm) return result;
  if (!await store.request(link.id, actor)) throw new Error("Another cancellation check is running. Retry to check its result.");
  let response: RazorpaySubscription;
  try {
    response = await provider.cancel(subscription.id);
    if (!subscriptionMatches(link, response, plan) || !["active", "cancelled"].includes(response.status)) {
      throw new Error("Cancellation response mismatch.");
    }
  } catch (error) {
    if (error instanceof CancellationRejected) {
      await store.releaseRejected(link.id);
      throw error;
    }
    await store.finish(link.id, false);
    throw new Error("Cancellation response is uncertain. Retry checks its status safely; no duplicate cancellation will be sent. Contact support if it remains uncertain.");
  }
  // The successful response from the cancel endpoint is provider acceptance.
  // Persist it before completing: a failed DB response can be safely checked again.
  await store.finish(link.id, true);
  return terminal(response) ? evidence(link, response, true) : evidence(link, response);
}
