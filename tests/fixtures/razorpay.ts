import type { TestSubscriptionLink } from "@/lib/supabase/razorpay-test.types";
import type { RazorpayInvoice, RazorpayPayment, RazorpayPlan, RazorpaySubscription } from "@/lib/razorpay/client";
import { subscriptionNotes } from "@/lib/razorpay/charge-evidence";

export const link: TestSubscriptionLink = {
  id: "00000000-0000-4000-8000-000000000004",
  organization_id: "00000000-0000-4000-8000-000000000001",
  created_by: "00000000-0000-4000-8000-000000000002",
  project_ids: ["00000000-0000-4000-8000-000000000003"],
  plan_id: "plan_Fixture", subscription_id: "sub_Fixture", quantity: 1,
  unit_amount_paise: 299900, expected_amount_paise: 299900, currency: "INR",
  created_at: "2026-01-01T00:00:00.000Z", linked_at: "2026-01-01T00:00:01.000Z",
  provider_mode: "test", superseded_at: null, replaces_link_id: null, terminal_status: null, terminal_verified_at: null,
};
export const plan: RazorpayPlan = { id: link.plan_id, period: "monthly", interval: 1, item: { amount: 299900, currency: "INR" } };
export const subscription: RazorpaySubscription = {
  id: link.subscription_id!, plan_id: link.plan_id, status: "active", quantity: 1,
  created_at: 1767225600, current_start: 1767225600, current_end: 1769904000,
  charge_at: 1769904000, paid_count: 1, notes: subscriptionNotes(link),
};
export const payment: RazorpayPayment = {
  id: "pay_Fixture", status: "captured", amount: 299900, currency: "INR",
  captured: true, amount_refunded: 0, method: "test", invoice_id: "inv_Fixture",
};
export const invoice: RazorpayInvoice = {
  id: "inv_Fixture", subscription_id: subscription.id, payment_id: payment.id,
  status: "paid", currency: "INR", amount: 299900, amount_paid: 299900, amount_due: 0,
  billing_start: 1767225600, billing_end: 1769904000,
  line_items: [{ type: "plan", quantity: 1, unit_amount: 299900, amount: 299900, currency: "INR" }],
};
