import { expireCachedSiteAccess, type SiteRenewalState } from "./site-renewal";

export type SubscriptionDetails = {
  result: string;
  subscriptionStatus?: string;
  nextRenewal?: string | null;
  cancellation?: string;
  retryUrl?: string | null;
  replacementLinkId?: string | null;
  stalledActive?: boolean;
  more?: boolean;
};
export type SiteBillingDisplay = {
  label: string;
  detail: string;
  action: string;
  attention: boolean;
  refreshUseful: boolean;
  nextPayment?: string;
  accessEnd?: string;
};
export const billingDate = (value: string) => `${new Date(value).toLocaleString("en-IN", {
  timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short",
})} IST`;

/** Presentation only: paid access always comes from the shared server guard.
 * A past completion/reopening and an active provider status are not entitlements.
 * Cancellation and holds take precedence over the provider's next-charge field.
 */
export function siteBillingDisplay(raw: SiteRenewalState, subscription: SubscriptionDetails | null, now = Date.now()): SiteBillingDisplay {
  const site = expireCachedSiteAccess(raw, now);
  const base = { action: "Manage subscription", attention: false, refreshUseful: false };
  const accessEnd = site.periodEnd && Date.parse(site.periodEnd) > now ? site.periodEnd : undefined;
  if (site.deleting) return { ...base, label: "Deletion pending — read-only", detail: "Finish deletion from My Sites.", action: "My Sites", attention: true };
  if (site.completed) return { ...base, label: "Completed — read-only", accessEnd,
    detail: accessEnd ? `Paid access ends ${billingDate(accessEnd)}.` : "History remains available.",
    action: "Renew site", attention: true, refreshUseful: !!site.billingHold && ["pausing", "resuming", "ending"].includes(site.billingHold) };
  if (!site.requiresPayment) return { ...base, label: "Free access", detail: "No subscription required." };
  if (site.billingHold && ["pausing", "resuming", "ending"].includes(site.billingHold)) return {
    ...base, label: "Billing confirmation pending — read-only", detail: "The billing change has not been confirmed. History remains available.",
    attention: true, refreshUseful: true,
  };
  if (!site.canTrack || !accessEnd) {
    if (site.accessReason === "refund_review") return { ...base, label: "Payment restricted — read-only",
      detail: "A separately recorded refund restricts this paid period. Contact support to review it.", action: "Review payment status", attention: true, refreshUseful: true };
    if (site.nextPeriodStart) return { ...base, label: "Paid access scheduled — read-only",
      detail: `Paid access begins ${billingDate(site.nextPeriodStart)}. History remains available until then.`, attention: true };
    const pending = site.access === "uncovered" || ["not_started", "reservation_pending"].includes(subscription?.result ?? "") ||
      ["created", "authenticated"].includes(subscription?.subscriptionStatus ?? "");
    return { ...base, label: pending ? "Payment pending — read-only" : "Expired — read-only",
      detail: "History remains available. Tracking requires a successful, verified payment.",
      action: pending ? "Continue payment" : "Renew site", attention: true, refreshUseful: true };
  }
  const paid = { ...base, accessEnd, detail: `Paid access ends ${billingDate(accessEnd)}.` };
  if (["requested", "review"].includes(subscription?.cancellation ?? "")) return { ...paid,
    label: "Cancellation awaiting confirmation", detail: `${paid.detail} Future billing has not yet been confirmed stopped.`, attention: true, refreshUseful: true };
  if (subscription?.cancellation === "accepted" || ["cancelled", "completed", "expired"].includes(subscription?.subscriptionStatus ?? "") || site.billingHold === "ended") return {
    ...paid, label: "Renewal cancelled",
  };
  if (site.billingHold === "paused" || subscription?.subscriptionStatus === "paused") return { ...paid, label: "Automatic billing paused", attention: true, refreshUseful: true };
  if (["pending", "halted"].includes(subscription?.subscriptionStatus ?? "")) return { ...paid,
    label: "Payment needs attention", detail: `${paid.detail} Review the outstanding payment before changing future billing details.`, attention: true, refreshUseful: true };
  const nextPayment = subscription?.subscriptionStatus === "active" && subscription.cancellation === "none" &&
    subscription.nextRenewal && Date.parse(subscription.nextRenewal) > now ? subscription.nextRenewal : undefined;
  return { ...paid, label: "Active", nextPayment,
    detail: nextPayment ? `Next payment ${billingDate(nextPayment)}.` : paid.detail,
    refreshUseful: subscription === null,
  };
}
