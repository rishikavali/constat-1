import "server-only";
import { holdDatabase, holdProvider } from "../site-subscription-hold-server";
import type { SiteRenewalState } from "../site-renewal";
import { testSubscriptionManagement } from "./backend";
import { liveSubscriptionManagement } from "./live-backend";
import { fetchTestInvoices, fetchTestPayment, fetchTestToken, razorpayTestKeyId } from "./client";
import { fetchLiveInvoices, fetchLivePayment, fetchLiveToken, razorpayLiveKeyId } from "./live-client";
import { maskedMethod, methodBinding, methodConfirmation, methodSnapshot, paymentMethodRestriction, paymentMethodTimingRestriction, sameMethodCycle, type MethodSnapshot, type PaymentMethodDetails } from "./payment-method";
import { verifySubscriptionCheckoutSignature } from "./verification";
import type { Json } from "../supabase/database.types";
import type { PaymentMethodUpdate } from "../supabase/payment-method.types";

export type MethodRequest = { organizationId: string; projectId: string; action: "status" | "start" | "verify" | "dismiss";
  attemptId?: string; response?: { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string } };
export class MethodError extends Error { constructor(message: string, public status = 409) { super(message); } }

/** Provider operations in this module are GETs only. Checkout performs the
 * authorization. No subscription replacement, capture, refund or settlement. */
export async function managePaymentMethod(body: MethodRequest, actor: string, mode: "test" | "live", site: SiteRenewalState): Promise<PaymentMethodDetails> {
  const db = holdDatabase();
  const { data: project, error: projectError } = await db.from("projects").select("id")
    .eq("id", body.projectId).eq("organization_id", body.organizationId).maybeSingle();
  const deletion = await db.from("site_deletions").select("project_id").eq("project_id", body.projectId).maybeSingle();
  if (projectError || !project || deletion.error || deletion.data) throw new MethodError("Site unavailable.", 404);
  const provider = await holdProvider(body.organizationId, body.projectId, mode);
  const [subscription, management] = await Promise.all([provider.read(),
    (mode === "test" ? testSubscriptionManagement : liveSubscriptionManagement)(provider.link.id)]);
  if (site.projectId !== body.projectId) throw new MethodError("Site access mismatch.", 403);
  const snapshot = methodSnapshot(subscription);
  let restriction = paymentMethodRestriction(site, subscription, management?.cancellation_state ?? "none");
  if (!restriction) {
    const invoices = await (mode === "test" ? fetchTestInvoices : fetchLiveInvoices)(subscription.id);
    if (invoices.items.some(i => i.subscription_id === subscription.id && i.amount_due > 0 && ["issued", "partially_paid"].includes(i.status)))
      restriction = "A payment is outstanding or in progress. Review that payment first; this action will not collect overdue charges as a future-method update.";
  }
  // Prefer an actual payment/lifecycle restriction over the conservative cutoff.
  restriction ??= paymentMethodTimingRestriction(subscription);
  const supported = subscription.payment_method === "card"
    ? "Razorpay offers supported cards, UPI or bank mandates according to your account and bank."
    : "Razorpay supports switching this mandate to a card. Switching to another UPI or bank mandate is not supported.";
  const token = mode === "test" ? fetchTestToken : fetchLiveToken;
  const payment = mode === "test" ? fetchTestPayment : fetchLivePayment;
  const table = () => db.from("subscription_payment_method_updates");
  const history = await table().select("*").eq("project_id", body.projectId).eq("organization_id", body.organizationId)
    .eq("mode", mode).eq("subscription_id", subscription.id).order("created_at", { ascending: false }).limit(10);
  if (history.error) throw new MethodError("Payment method details could not be loaded.", 503);
  let attempt = body.attemptId ? history.data.find(a => a.id === body.attemptId && a.actor === actor)
    : history.data.find(a => ["open", "pending", "review"].includes(a.state));
  if (body.attemptId && !attempt) throw new MethodError("This payment-method request does not belong to your account and site.", 403);
  const confirmed = history.data.find(a => a.state === "verified" && a.method_binding === methodBinding(snapshot));
  let currentMethod: string | null = null;
  if (confirmed?.token_id && subscription.customer_id) {
    const t = await token(subscription.customer_id, confirmed.token_id);
    if (t.id === confirmed.token_id && t.recurring && t.recurring_details?.status === "confirmed") currentMethod = maskedMethod(t);
  } else if (subscription.token_id && subscription.customer_id) {
    const t = await token(subscription.customer_id, subscription.token_id);
    if (t.id === subscription.token_id && t.recurring && t.recurring_details?.status === "confirmed") currentMethod = maskedMethod(t);
  }
  const result = (extra: Partial<PaymentMethodDetails> = {}): PaymentMethodDetails => ({ currentMethod, restriction, supported, ...extra });
  async function save(row: PaymentMethodUpdate, patch: Partial<PaymentMethodUpdate>) {
    const r = await table().update(patch).eq("id", row.id).eq("actor", row.actor)
      .eq("project_id", body.projectId).eq("state", row.state).select("*").maybeSingle();
    if (r.error || !r.data) throw new MethodError("Confirmation is being checked. Refresh payment status before trying again.", 503);
    return r.data;
  }
  if (body.action === "start") {
    if (restriction) throw new MethodError(restriction);
    if (attempt) throw new MethodError("An earlier update needs confirmation. Refresh payment status or close the earlier update before starting another.");
    const inserted = await table().insert({ organization_id: body.organizationId, project_id: body.projectId, actor, mode,
      subscription_id: subscription.id, baseline: snapshot as unknown as Json }).select("*").single();
    if (inserted.error) throw new MethodError("An update is already open. Refresh payment status before trying again.");
    return result({ attemptId: inserted.data.id, result: "open", subscriptionId: subscription.id,
      keyId: mode === "test" ? razorpayTestKeyId() : razorpayLiveKeyId() });
  }
  if (body.action === "verify") {
    if (!attempt || attempt.actor !== actor || !body.response || !verifySubscriptionCheckoutSignature(attempt.subscription_id, body.response,
      process.env[`RAZORPAY_${mode.toUpperCase()}_KEY_SECRET`] ?? "")) throw new MethodError("Payment-method confirmation could not be verified.", 400);
    if (attempt.payment_id && attempt.payment_id !== body.response.razorpay_payment_id) throw new MethodError("A different confirmation already belongs to this request.");
    if (!attempt.payment_id) attempt = await save(attempt, { payment_id: body.response.razorpay_payment_id, state: "pending" });
  }
  if (!attempt) return result();
  if (attempt.actor !== actor) return result({ restriction: "Another Super Admin has a payment-method update open. Wait for its confirmation." });
  if (attempt.payment_id && ["pending", "verified"].includes(attempt.state)) {
    const p = await payment(attempt.payment_id);
    if (p.status === "failed") {
      await save(attempt, { state: "closed" });
      return result({ result: "closed", message: "Authorization failed. No payment-method update was confirmed. Your existing billing schedule is unchanged." });
    }
    if (p.token_id && subscription.customer_id) {
      const t = await token(subscription.customer_id, p.token_id);
      const outcome = methodConfirmation(attempt.baseline as MethodSnapshot, subscription, p, t, Math.floor(Date.parse(attempt.created_at) / 1000));
      if (outcome === "verified") {
        if (attempt.state !== "verified") await save(attempt, { state: "verified", token_id: t.id,
          method_binding: methodBinding(snapshot), masked_method: maskedMethod(t), verified_at: new Date().toISOString() });
        return result({ currentMethod: maskedMethod(t), result: "verified", message: restriction
          ? `Razorpay confirmed the payment method. ${restriction} Site access has not been changed.`
          : "Payment method updated. Your subscription, paid period and billing date are unchanged. No additional monthly payment was made." });
      }
      if (outcome === "review") {
        await save(attempt, { state: "review" });
        return result({ result: "review", attemptId: attempt.id, message: "The billing state changed while authorization was open. The update cannot be confirmed for the original billing date. Contact support before retrying." });
      }
    }
    return result({ result: "pending", attemptId: attempt.id, message: "Razorpay has not yet confirmed the replacement method. Refresh payment status; do not authorize another update yet. No additional access has been granted." });
  }
  if (body.action === "dismiss" && attempt.state === "open") {
    const unchanged = sameMethodCycle(attempt.baseline as MethodSnapshot, snapshot) && methodBinding(attempt.baseline as MethodSnapshot) === methodBinding(snapshot);
    await save(attempt, { state: unchanged ? "closed" : "review" });
    return result({ result: unchanged ? "closed" : "review", message: unchanged
      ? "Update closed. No changed payment method was confirmed; your existing billing schedule is unchanged."
      : "Razorpay's payment details changed without a completed confirmation. Contact support before starting another update." });
  }
  return result({ result: attempt.state, attemptId: attempt.id, message: attempt.state === "open"
    ? "An update was opened. Finish authorization, or close the earlier update before trying again."
    : "The previous update needs review. Contact support before authorizing another update." });
}
