import "server-only";
import { cancelTestSubscription, endExpiredTestSubscription, fetchTestInvoice, fetchTestInvoices, fetchTestPayment, fetchTestPlan, fetchTestSubscription } from "./client";
import { cancellationStore, recoveryStore, stalledCancellationStore, testSiteLink, testSubscriptionManagement } from "./backend";
import { recoverSubscription } from "./recovery";
import { cancelAtPaidPeriodEnd, endStalledSubscription, safeSubscriptionUrl } from "./management";
import { testEntitlementScope } from "./settlement";
import { subscriptionMatches } from "./charge-evidence";
import { stalledActiveFacts } from "./replacement";

export const recoveryProvider = { subscription: fetchTestSubscription, plan: fetchTestPlan,
  invoice: fetchTestInvoice, invoices: fetchTestInvoices, payment: fetchTestPayment };

export async function manageTestSite(company: string, project: string, actor: string, action: "status" | "recover" | "cancel" | "end_stalled") {
  const scope = testEntitlementScope();
  if (!scope || process.env.RAZORPAY_TEST_SITE_BILLING_ENABLED !== "true") throw new Error("Site billing unavailable.");
  const link = await testSiteLink(company, project);
  if (!link?.subscription_id) return { result: link ? "reservation_pending" : "not_started" };
  if (link.plan_id !== scope.planId || scope.subscriptionId && link.subscription_id !== scope.subscriptionId) throw new Error("Subscription out of scope.");
  if (action === "recover") return recoverSubscription(link, scope, recoveryStore(), recoveryProvider);
  if (action === "end_stalled") {
    await stalledActiveFacts(link, recoveryProvider);
    return { result: await endStalledSubscription(link, actor, stalledCancellationStore(), {
      subscription: fetchTestSubscription, plan: fetchTestPlan, cancel: endExpiredTestSubscription,
    }) };
  }
  if (action === "cancel") return { result: await cancelAtPaidPeriodEnd(link, actor, cancellationStore(), {
    subscription: fetchTestSubscription, plan: fetchTestPlan, cancel: cancelTestSubscription,
  }) };
  const [subscription, plan, management] = await Promise.all([
    fetchTestSubscription(link.subscription_id), fetchTestPlan(link.plan_id), testSubscriptionManagement(link.id),
  ]);
  if (!subscriptionMatches(link, subscription, plan)) throw new Error("Subscription binding mismatch.");
  return { result: "status", subscriptionStatus: subscription.status,
    stalledActive: subscription.status === "active" && ["none", "review"].includes(management?.cancellation_state ?? "none") &&
      !subscription.has_scheduled_changes && subscription.paid_count > 0 &&
      !!subscription.current_end && subscription.current_end * 1000 <= Date.now() &&
      !!subscription.charge_at && subscription.charge_at * 1000 <= Date.now(),
    replacementLinkId: ["cancelled", "completed", "expired"].includes(subscription.status) ? link.id : null,
    retryUrl: ["pending", "halted"].includes(subscription.status) && (!management || management.cancellation_state === "none")
      ? safeSubscriptionUrl(subscription.short_url) : null,
    nextRenewal: subscription.charge_at ? new Date(subscription.charge_at * 1000).toISOString() : null,
    cancellation: management?.cancellation_state ?? "none", lastChecked: management?.last_checked_at ?? null,
    recovery: management?.last_result ?? null };
}
