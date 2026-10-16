import type { Json } from "@/lib/supabase/database.types";
import type { TestCharge, TestSubscriptionLink } from "@/lib/supabase/razorpay-test.types";
import type { RazorpayInvoice, RazorpayPayment, RazorpayPlan, RazorpaySubscription } from "./client";
import { chargeMatches, subscriptionMatches } from "./charge-evidence";

export interface TestEntitlementStore {
  charge(paymentId: string): Promise<TestCharge | null>;
  link(linkId: string): Promise<TestSubscriptionLink | null>;
  latestCharge(subscriptionId: string): Promise<TestCharge | null>;
  settle(paymentId: string, facts: Json, checkedAt: string): Promise<string>;
}
export interface EntitlementProvider {
  subscription(id: string): Promise<RazorpaySubscription>;
  plan(id: string): Promise<RazorpayPlan>;
  invoice(id: string): Promise<RazorpayInvoice>;
  payment(id: string): Promise<RazorpayPayment>;
}
export type EntitlementScope = { subscriptionId?: string; planId: string };

/** No raw provider payload, contacts or payment instrument data crosses into SQL. */
export function entitlementFacts(link: TestSubscriptionLink, charge: TestCharge,
  subscription: RazorpaySubscription, plan: RazorpayPlan, invoice: RazorpayInvoice,
  payment: RazorpayPayment, now: number): Json {
  if (link.quantity !== 1 || link.project_ids.length !== 1 || !subscriptionMatches(link, subscription, plan) || charge.link_id !== link.id ||
    payment.id !== charge.payment_id || invoice.id !== charge.invoice_id ||
    charge.amount_paise !== link.expected_amount_paise || charge.currency !== "INR" ||
    !Number.isSafeInteger(payment.amount_refunded) || payment.amount_refunded < 0 ||
    payment.amount_refunded > payment.amount ||
    !["created", "authenticated", "active", "pending", "halted", "cancelled", "completed", "paused", "expired"].includes(subscription.status) ||
    // Refund amounts are evidence for the database eligibility policy, never
    // a substitute for a verified captured charge. Keep every cross-check.
    !chargeMatches(link, invoice, { ...payment, amount_refunded: 0,
      status: payment.amount_refunded > 0 && payment.status === "refunded" ? "captured" : payment.status })) {
    throw new Error("Provider evidence does not match the durable charge.");
  }
  const start = invoice.billing_start! * 1000, end = invoice.billing_end! * 1000;
  const prefix = link.provider_mode === "live" ? "constat_live" : "constat_test";
  const day = 86_400_000;
  if (start !== Date.parse(charge.period_start) || end !== Date.parse(charge.period_end) ||
    end - start < 27 * day || end - start > 32 * day ||
    start < Date.parse(link.created_at) - 300_000 || start > now + 32 * day) {
    throw new Error("Unsupported invoice billing period; reconciliation required.");
  }
  return {
    binding: { subscription: subscription.id, plan: subscription.plan_id, quantity: subscription.quantity,
      company: subscription.notes[`${prefix}_company`], actor: subscription.notes[`${prefix}_admin`],
      link: subscription.notes[`${prefix}_link`], sites_digest: subscription.notes[`${prefix}_sites`] },
    plan: { period: plan.period, interval: plan.interval, amount: plan.item.amount, currency: plan.item.currency },
    invoice: { id: invoice.id, subscription: invoice.subscription_id, payment: invoice.payment_id,
      status: invoice.status, amount: invoice.amount, paid: invoice.amount_paid, due: invoice.amount_due,
      currency: invoice.currency, quantity: invoice.line_items[0].quantity, unit_amount: invoice.line_items[0].unit_amount,
      line_type: invoice.line_items[0].type, line_count: invoice.line_items.length,
      start: invoice.billing_start, end: invoice.billing_end },
    payment: { id: payment.id, invoice: payment.invoice_id, amount: payment.amount, currency: payment.currency,
      status: payment.status, captured: payment.captured, refunded: payment.amount_refunded },
    subscription_status: subscription.status,
  };
}

/** GET-only provider checks; exactly one atomic database settlement call. */
export async function reconcileTestCharge(paymentId: string, store: TestEntitlementStore,
  provider: EntitlementProvider, scope: EntitlementScope, organizationId?: string,
  now: () => number = Date.now) {
  const charge = await store.charge(paymentId);
  if (!charge) throw new Error("Verified charge evidence required.");
  const link = await store.link(charge.link_id);
  if (!link || !link.subscription_id || (scope.subscriptionId && link.subscription_id !== scope.subscriptionId) || link.plan_id !== scope.planId ||
    (organizationId !== undefined && link.organization_id !== organizationId)) {
    throw new Error("Checkout is outside the approved Test Mode settlement scope.");
  }
  const checkedAt = now(); // taken BEFORE reads: a delayed response cannot masquerade as fresh
  const [subscription, plan, invoice, payment] = await Promise.all([
    provider.subscription(link.subscription_id), provider.plan(link.plan_id),
    provider.invoice(charge.invoice_id), provider.payment(charge.payment_id),
  ]);
  if (now() - checkedAt > 120_000) throw new Error("Fresh provider verification required.");
  const facts = entitlementFacts(link, charge, subscription, plan, invoice, payment, now());
  return store.settle(paymentId, facts, new Date(checkedAt).toISOString());
}
