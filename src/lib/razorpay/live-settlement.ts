import "server-only";
import { liveEntitlementStore } from "./live-backend";
import { fetchLiveInvoice, fetchLivePayment, fetchLivePlan, fetchLiveRefund, fetchLiveSubscription, razorpayLiveKeyId } from "./live-client";
import { reconcileTestCharge as reconcileLiveCharge } from "./entitlement";

export function liveEntitlementScope() {
  if (process.env.RAZORPAY_LIVE_ENTITLEMENTS_ENABLED !== "true") return null;
  razorpayLiveKeyId(); // Explicit Live credentials and non-staging deployment guard.
  const subscriptionId = process.env.RAZORPAY_LIVE_ENTITLEMENT_SUBSCRIPTION_ID ?? "";
  const planId = process.env.RAZORPAY_LIVE_SITE_PLAN_ID ?? "";
  if (process.env.RAZORPAY_LIVE_SITE_BILLING_ENABLED === "true" && /^plan_[A-Za-z0-9]+$/.test(planId)) {
    return { planId };
  }
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId) || !/^plan_[A-Za-z0-9]+$/.test(planId)) {
    throw new Error("An explicitly reviewed Live Mode subscription and plan are required.");
  }
  return { subscriptionId, planId };
}
const provider = { subscription: fetchLiveSubscription, plan: fetchLivePlan, invoice: fetchLiveInvoice, payment: fetchLivePayment };

export async function settleConfiguredLiveCharge(paymentId: string, organizationId?: string) {
  const scope = liveEntitlementScope();
  if (!scope) return "disabled";
  return reconcileLiveCharge(paymentId, liveEntitlementStore(), provider, scope, organizationId);
}

/** Refunds may race with persistence of the signed charge: ask for a retry. */
export async function reconcileConfiguredLivePayment(paymentId: string) {
  const scope = liveEntitlementScope();
  if (!scope) return "disabled";
  const store = liveEntitlementStore();
  const charge = await store.charge(paymentId);
  if (!charge) return "awaiting_evidence";
  const link = await store.link(charge.link_id);
  if (!link || (scope.subscriptionId && link.subscription_id !== scope.subscriptionId)) return "out_of_scope";
  return reconcileLiveCharge(paymentId, store, provider, scope);
}

/** A signed refund notification identifies an object, not proof of a completed refund. */
export async function reconcileConfiguredLiveRefund(refundId: string, paymentId: string) {
  const scope = liveEntitlementScope();
  if (!scope) return "disabled";
  const refund = await fetchLiveRefund(refundId);
  if (refund.id !== refundId || refund.payment_id !== paymentId || refund.currency !== "INR" ||
    !Number.isSafeInteger(refund.amount) || refund.amount <= 0 ||
    !["pending", "processed", "failed"].includes(refund.status)) throw new Error("Refund binding requires review.");
  const store = liveEntitlementStore();
  const charge = await store.charge(paymentId);
  if (!charge) return "awaiting_evidence";
  const link = await store.link(charge.link_id);
  if (!link || scope.subscriptionId && link.subscription_id !== scope.subscriptionId) return "out_of_scope";
  // Check the very payment snapshot supplied to settlement, not an earlier GET.
  // A processed refund with a lagging payment read must remain retryable.
  return reconcileLiveCharge(paymentId, store, { ...provider, payment: async id => {
    const payment = await fetchLivePayment(id);
    if (refund.status === "processed" && payment.amount_refunded < refund.amount) {
      throw new Error("Refund reconciliation is awaiting consistent provider evidence.");
    }
    return payment;
  } }, scope);
}

/** Late status notifications use fresh GETs, not their obsolete status payload. */
export async function reconcileConfiguredLiveSubscription(subscriptionId: string) {
  const scope = liveEntitlementScope();
  if (!scope || (scope.subscriptionId && subscriptionId !== scope.subscriptionId)) return;
  const store = liveEntitlementStore();
  const charge = await store.latestCharge(subscriptionId);
  if (charge) await reconcileLiveCharge(charge.payment_id, store, provider, scope);
}
