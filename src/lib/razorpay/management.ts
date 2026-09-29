import type { RazorpayPlan, RazorpaySubscription } from "./client";
import type { TestSubscriptionLink } from "@/lib/supabase/razorpay-test.types";
import { subscriptionMatches } from "./charge-evidence";

/** Only a provider-returned, HTTPS Razorpay hosted link; no arbitrary redirect. */
export function safeSubscriptionUrl(value: string | undefined) {
  try {
    const url = new URL(value ?? "");
    if (url.protocol !== "https:" || url.hostname !== "rzp.io" || url.port || url.username || url.password || url.hash ||
      !/^\/[A-Za-z0-9/_-]+$/.test(url.pathname)) return null;
    return url.href;
  } catch { return null; }
}

export interface CancellationStore {
  request(linkId: string, actor: string): Promise<boolean>;
  finish(linkId: string, accepted: boolean): Promise<void>;
}
export async function cancelAtPaidPeriodEnd(link: TestSubscriptionLink, actor: string, store: CancellationStore,
  provider: { subscription(id: string): Promise<RazorpaySubscription>; plan(id: string): Promise<RazorpayPlan>; cancel(id: string): Promise<RazorpaySubscription> }) {
  if (!link.subscription_id) throw new Error("No subscription to cancel.");
  const [subscription, plan] = await Promise.all([provider.subscription(link.subscription_id), provider.plan(link.plan_id)]);
  if (!subscriptionMatches(link, subscription, plan)) throw new Error("Cancellation binding mismatch.");
  if (["cancelled", "completed", "expired"].includes(subscription.status)) return "already_ended";
  // Razorpay does not support end-of-cycle cancellation for every state.
  // Never silently fall back to immediate cancellation or a refund.
  if (subscription.status !== "active") throw new Error("This subscription state requires support review for cancellation.");
  if (!await store.request(link.id, actor)) return "already_requested";
  try {
    const response = await provider.cancel(subscription.id);
    if (!subscriptionMatches(link, response, plan)) throw new Error("Cancellation response mismatch.");
    await store.finish(link.id, true);
    return "accepted";
  } catch {
    await store.finish(link.id, false);
    throw new Error("Cancellation response is uncertain. Support must verify it; no automatic retry was sent.");
  }
}
