import { createHash } from "node:crypto";
import type { TestSubscriptionLink } from "@/lib/supabase/razorpay-test.types";
import type { RazorpayInvoice, RazorpayPayment, RazorpayPlan, RazorpaySubscription } from "./client";

export function subscriptionNotes(link: TestSubscriptionLink) {
  const prefix = link.provider_mode === "live" ? "constat_live" : "constat_test";
  return {
    [`${prefix}_link`]: link.id,
    [`${prefix}_company`]: link.organization_id,
    [`${prefix}_admin`]: link.created_by,
    [`${prefix}_sites`]: createHash("sha256").update([...link.project_ids].sort().join(",")).digest("hex"),
  };
}

export function subscriptionMatches(link: TestSubscriptionLink, subscription: RazorpaySubscription, plan: RazorpayPlan) {
  const notes = subscriptionNotes(link);
  return subscription.id === link.subscription_id && subscription.plan_id === link.plan_id &&
    subscription.quantity === link.quantity &&
    Number.isSafeInteger(subscription.created_at) && subscription.created_at >= Math.floor(Date.parse(link.created_at) / 1000) &&
    Object.entries(notes).every(([key, value]) => subscription.notes?.[key] === value) &&
    plan.id === link.plan_id && plan.period === "monthly" && plan.interval === 1 &&
    plan.item.currency === "INR" && plan.item.amount === 299900 &&
    link.currency === "INR" && link.unit_amount_paise === 299900 &&
    link.project_ids.length === link.quantity && new Set(link.project_ids).size === link.quantity &&
    link.expected_amount_paise === link.quantity * 299900;
}

/** Uses fresh Test Mode GET results, never webhook payment/card fields. */
export function chargeMatches(link: TestSubscriptionLink, invoice: RazorpayInvoice, payment: RazorpayPayment) {
  const line = invoice.line_items?.[0];
  return invoice.subscription_id === link.subscription_id && invoice.payment_id === payment.id &&
    invoice.id === payment.invoice_id && invoice.status === "paid" &&
    invoice.currency === "INR" && invoice.amount === link.expected_amount_paise &&
    invoice.amount_paid === link.expected_amount_paise && invoice.amount_due === 0 &&
    invoice.line_items.length === 1 && line.type === "plan" && line.quantity === link.quantity &&
    line.currency === "INR" && line.unit_amount === 299900 && line.amount === link.expected_amount_paise &&
    payment.status === "captured" && payment.captured === true &&
    payment.currency === "INR" && payment.amount === link.expected_amount_paise && payment.amount_refunded === 0 &&
    Number.isSafeInteger(invoice.billing_start) && Number.isSafeInteger(invoice.billing_end) &&
    invoice.billing_start! > 0 && invoice.billing_end! > invoice.billing_start!;
}
