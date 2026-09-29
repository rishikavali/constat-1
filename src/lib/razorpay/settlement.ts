import "server-only";
import { testEntitlementStore } from "./backend";
import { fetchTestInvoice, fetchTestPayment, fetchTestPlan, fetchTestSubscription, razorpayTestKeyId } from "./client";
import { reconcileTestCharge } from "./entitlement";

export function testEntitlementScope() {
  if (process.env.RAZORPAY_TEST_ENTITLEMENTS_ENABLED !== "true") return null;
  razorpayTestKeyId(); // Explicit rzp_test_ credentials; never live mode.
  const subscriptionId = process.env.RAZORPAY_TEST_ENTITLEMENT_SUBSCRIPTION_ID ?? "";
  const planId = process.env.RAZORPAY_TEST_SITE_PLAN_ID ?? "";
  if (process.env.RAZORPAY_TEST_SITE_BILLING_ENABLED === "true" && /^plan_[A-Za-z0-9]+$/.test(planId)) {
    return { planId };
  }
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId) || !/^plan_[A-Za-z0-9]+$/.test(planId)) {
    throw new Error("An explicitly reviewed Test Mode subscription and plan are required.");
  }
  return { subscriptionId, planId };
}
const provider = { subscription: fetchTestSubscription, plan: fetchTestPlan, invoice: fetchTestInvoice, payment: fetchTestPayment };

export async function settleConfiguredTestCharge(paymentId: string, organizationId?: string) {
  const scope = testEntitlementScope();
  if (!scope) return "disabled";
  return reconcileTestCharge(paymentId, testEntitlementStore(), provider, scope, organizationId);
}

/** Refunds may race with persistence of the signed charge: ask for a retry. */
export async function reconcileConfiguredTestPayment(paymentId: string) {
  const scope = testEntitlementScope();
  if (!scope) return "disabled";
  const store = testEntitlementStore();
  const charge = await store.charge(paymentId);
  if (!charge) return "awaiting_evidence";
  const link = await store.link(charge.link_id);
  if (!link || (scope.subscriptionId && link.subscription_id !== scope.subscriptionId)) return "out_of_scope";
  return reconcileTestCharge(paymentId, store, provider, scope);
}

/** Late status notifications use fresh GETs, not their obsolete status payload. */
export async function reconcileConfiguredTestSubscription(subscriptionId: string) {
  const scope = testEntitlementScope();
  if (!scope || (scope.subscriptionId && subscriptionId !== scope.subscriptionId)) return;
  const store = testEntitlementStore();
  const charge = await store.latestCharge(subscriptionId);
  if (charge) await reconcileTestCharge(charge.payment_id, store, provider, scope);
}
