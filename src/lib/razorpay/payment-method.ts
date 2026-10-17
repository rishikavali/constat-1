import type { RazorpayPayment, RazorpaySubscription, RazorpayToken } from "./client";
import type { SiteRenewalState } from "../site-renewal";
import { billingDate } from "../site-billing-display";

// ConStat safeguard, NOT a Razorpay card-update requirement or Test Mode token
// lifetime. Provider docs describe 24/36-hour preparation and earlier eMandate
// debits around holidays, but the subscription API exposes no definitive
// preparation flag. See docs/payment-method-management.md before changing it.
export const METHOD_UPDATE_SAFEGUARD_MS = 72 * 60 * 60 * 1000;
export function paymentMethodCutoff(s: RazorpaySubscription) {
  return s.charge_at ? s.charge_at * 1000 - METHOD_UPDATE_SAFEGUARD_MS : null;
}
export function paymentMethodTimingRestriction(s: RazorpaySubscription, now = Date.now()) {
  const cutoff = paymentMethodCutoff(s);
  if (cutoff === null) return "Razorpay has not confirmed the next billing date. Refresh payment status before changing payment details.";
  if (now < cutoff) return null;
  return `ConStat safeguard: payment-method updates are unavailable from ${billingDate(new Date(cutoff).toISOString())}, 72 hours before the next billing date. Razorpay does not expose a definitive payment-preparation status. Updates resume after Razorpay confirms this payment and a new future billing date, with no outstanding invoice. Refresh payment status to check. The existing method may be used for this payment.`;
}

export type MethodSnapshot = Pick<RazorpaySubscription, "id" | "plan_id" | "quantity" | "current_start" | "current_end" | "charge_at" | "paid_count" | "customer_id" | "token_id" | "card_mandate_id">;
export const methodSnapshot = (s: RazorpaySubscription): MethodSnapshot => ({ id: s.id, plan_id: s.plan_id, quantity: s.quantity,
  current_start: s.current_start, current_end: s.current_end, charge_at: s.charge_at, paid_count: s.paid_count,
  customer_id: s.customer_id ?? "", token_id: s.token_id ?? "", card_mandate_id: s.card_mandate_id ?? "" });
export function sameMethodCycle(a: MethodSnapshot, b: MethodSnapshot) {
  return (["id", "plan_id", "quantity", "current_start", "current_end", "charge_at", "paid_count", "customer_id"] as const).every(k => a[k] === b[k]);
}
export function methodBinding(s: MethodSnapshot) { return s.card_mandate_id || s.token_id || ""; }
export function paymentMethodRestriction(site: SiteRenewalState, s: RazorpaySubscription, cancellation: string, now = Date.now()) {
  if (site.deleting) return "Payment details cannot be changed while site deletion is pending.";
  if (site.completed || site.billingHold && site.billingHold !== "active" || s.status === "paused") return "Use Renew site to reopen this site first. Changing payment details does not resume paused billing.";
  if (cancellation !== "none" || ["cancelled", "completed", "expired"].includes(s.status)) return "This subscription is ending or has ended. Payment details cannot restart it; use the site's renewal action when available.";
  if (["pending", "halted"].includes(s.status)) return "A renewal payment needs attention. Use Review overdue payment below; Razorpay may collect the outstanding payment. This is separate from changing future billing details.";
  if (!site.requiresPayment || !site.canTrack || !site.periodEnd || Date.parse(site.periodEnd) <= now) return "Current verified paid access is required. Updating payment details does not unlock this site.";
  if (s.status !== "active" || !s.current_start || s.current_start * 1000 > now || !s.current_end || s.current_end * 1000 <= now) return s.status === "active" && s.current_start && s.current_start * 1000 > now
    ? "Razorpay reports a future billing cycle. Payment-method updates are unavailable while that cycle is in the future. Your separately verified current site access is unchanged."
    : "The subscription is not active for the current paid period. Refresh payment status before continuing.";
  if (s.has_scheduled_changes) return "A subscription change is already scheduled. Wait for it to finish before changing payment details.";
  if (!["card", "upi", "emandate"].includes(s.payment_method ?? "") || !s.customer_id || !methodBinding(s)) return "Razorpay has not provided enough verified payment-method details to safely start an update. Contact support.";
  return null;
}
export function maskedMethod(t: RazorpayToken) {
  if (t.method === "card" && /^\d{4}$/.test(t.card?.last4 ?? "")) return `${t.card?.network || "Card"} •••• ${t.card!.last4}`;
  if (t.method === "upi" && t.vpa?.includes("@")) return `UPI ••••@${t.vpa.split("@").at(-1)}`;
  const account = t.bank_account?.account_number;
  if (account && /\d{4}$/.test(account)) return `${t.bank || "Bank account"} •••• ${account.slice(-4)}`;
  return t.method === "upi" ? "UPI mandate" : t.method === "emandate" ? "Bank mandate" : "Card (masked details unavailable)";
}
export function methodConfirmation(before: MethodSnapshot, s: RazorpaySubscription, p: RazorpayPayment, t: RazorpayToken, started: number) {
  if (!sameMethodCycle(before, methodSnapshot(s))) return "review" as const;
  if (p.status === "failed") return "failed" as const;
  if (!["authorized", "captured", "refunded"].includes(p.status) || !Number.isSafeInteger(p.created_at) || p.created_at! < started - 5 ||
      p.currency !== "INR" || p.amount < 0 || p.amount >= 299900 || p.customer_id !== s.customer_id ||
      p.token_id !== t.id || t.method !== s.payment_method || !t.recurring || t.recurring_details?.status !== "confirmed" ||
      !methodBinding(s) || methodBinding(s) === methodBinding(before)) return "pending" as const;
  return "verified" as const;
}

export type PaymentMethodDetails = {
  currentMethod: string | null; restriction: string | null; supported: string;
  attemptId?: string; result?: "open" | "pending" | "verified" | "closed" | "review";
  message?: string; keyId?: string; subscriptionId?: string;
};
