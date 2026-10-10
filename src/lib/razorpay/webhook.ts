import { createHash } from "node:crypto";
import { z } from "zod";
import type { TestBillingStore } from "./backend";
import type { RazorpayInvoice, RazorpayPayment, RazorpayPlan, RazorpaySubscription } from "./client";
import { chargeMatches, subscriptionMatches } from "./charge-evidence";
import { verifyRazorpayWebhookSignature } from "./verification";

const envelope = z.object({
  event: z.string().min(1).max(100), created_at: z.number().int().positive().max(8640000000000),
  payload: z.object({
    subscription: z.object({ entity: z.object({ id: z.string().regex(/^sub_[A-Za-z0-9]+$/) }) }).optional(),
    payment: z.object({ entity: z.object({ id: z.string().regex(/^pay_[A-Za-z0-9]+$/) }) }).optional(),
    refund: z.object({ entity: z.object({ id: z.string().regex(/^rfnd_[A-Za-z0-9]+$/), payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/) }) }).optional(),
  }),
});
type Provider = {
  subscription(id: string): Promise<RazorpaySubscription>; plan(id: string): Promise<RazorpayPlan>;
  payment(id: string): Promise<RazorpayPayment>; invoice(id: string): Promise<RazorpayInvoice>;
};
export type EntitlementHooks = {
  payment(paymentId: string): Promise<string>;
  subscription(subscriptionId: string): Promise<void>;
  refund?(refundId: string, paymentId: string): Promise<string>;
};
const refundKinds = new Set(["refund.created", "refund.processed", "refund.failed"]);
const observedKinds = new Set([
  "subscription.authenticated", "subscription.activated", "subscription.pending", "subscription.halted",
  "subscription.cancelled", "subscription.completed", "subscription.paused", "subscription.resumed",
]);

export async function processTestWebhook(raw: Buffer, signature: string | null, eventId: string | null,
  secret: string, storeFactory: () => TestBillingStore, provider: Provider, entitlements?: EntitlementHooks,
  registration?: (subscriptionId: string) => Promise<string | null>) {
  if (!verifyRazorpayWebhookSignature(raw, signature, secret)) return { status: 400, result: "invalid_signature" };
  if (!eventId || !/^[A-Za-z0-9_-]{1,200}$/.test(eventId)) return { status: 400, result: "invalid_event_id" };
  let parsed;
  try { parsed = envelope.safeParse(JSON.parse(raw.toString("utf8"))); }
  catch { return { status: 400, result: "invalid_body" }; }
  if (!parsed.success) return { status: 400, result: "invalid_body" };
  const event = parsed.data;
  if (refundKinds.has(event.event) && (!event.payload.refund ||
    event.payload.payment && event.payload.payment.entity.id !== event.payload.refund.entity.payment_id)) {
    return { status: 400, result: "invalid_refund_binding" };
  }
  const hash = createHash("sha256").update(raw).digest("hex");
  const subscriptionId = event.payload.subscription?.entity.id ?? null;
  const store = storeFactory();
  const receipt = await store.receive({
    provider_event: eventId, body_hash: hash, kind: event.event,
    provider_subscription: subscriptionId, occurred: new Date(event.created_at * 1000).toISOString(),
  });
  if (!["received", "unlinked"].includes(receipt.result)) {
    // Guest receipts cannot activate a site. Recheck their reservation while
    // it has no claimed billing link, including retries delivered out of order.
    if (registration && subscriptionId && receipt.result === "observed" && !(await store.find(subscriptionId))) {
      const result = await registration(subscriptionId);
      if (result === "awaiting_registration_payment") return {status:503,result};
      if (result) return {status:200,result:"duplicate"};
    }
    // Recovery after evidence committed but settlement failed. Never short-cut
    // fresh provider checks, and never rerun a rejected charge as a settlement.
    if (entitlements && receipt.result === "verified" && event.event === "subscription.charged" && event.payload.payment) {
      await entitlements.payment(event.payload.payment.entity.id);
    }
    if (entitlements && receipt.result === "observed") {
      if (refundKinds.has(event.event) && event.payload.refund) {
        if (!entitlements.refund) throw new Error("Refund verifier unavailable.");
        const result = await entitlements.refund(event.payload.refund.entity.id, event.payload.refund.entity.payment_id);
        if (result === "awaiting_evidence") return { status: 503, result };
      }
      else if (subscriptionId) await entitlements.subscription(subscriptionId);
    }
    return { status: 200, result: "duplicate" };
  }
  const finish = async (outcome: string, linkId: string | null = null) => {
    await store.finish({ provider_event: eventId, body_hash: hash, outcome, target_link: linkId });
    return { status: outcome === "unlinked" ? 503 : 200, result: outcome };
  };
  if (refundKinds.has(event.event) && entitlements && event.payload.refund) {
    if (!entitlements.refund) throw new Error("Refund verifier unavailable.");
    const result = await entitlements.refund(event.payload.refund.entity.id, event.payload.refund.entity.payment_id);
    if (result === "awaiting_evidence") return { status: 503, result };
    return finish("observed");
  }
  if (!subscriptionId || (event.event !== "subscription.charged" && !observedKinds.has(event.event))) {
    return finish("ignored");
  }
  const link = await store.find(subscriptionId);
  // No notes-based adoption or retrospective attribution. A race with the
  // durable bind can be retried; the old cookie-only checkout stays unlinked.
  if (!link) {
    const result = await registration?.(subscriptionId);
    if (result === "awaiting_registration_payment") return {status:503,result};
    if (result === "observed" || result === "rejected") return finish(result);
    return finish("unlinked");
  }
  const [subscription, plan] = await Promise.all([provider.subscription(subscriptionId), provider.plan(link.plan_id)]);
  if (!subscriptionMatches(link, subscription, plan)) return finish("rejected", link.id);
  if (event.event !== "subscription.charged") {
    await entitlements?.subscription(subscriptionId);
    return finish("observed", link.id);
  }
  const paymentId = event.payload.payment?.entity.id;
  if (!paymentId) return finish("rejected", link.id);
  const payment = await provider.payment(paymentId);
  if (payment.id !== paymentId || !payment.invoice_id) return finish("rejected", link.id);
  // Event can arrive before the read replica/provider reports capture. Leave
  // receipt retryable, not permanently verified/rejected on authorization alone.
  if (payment.status !== "captured" || payment.captured !== true) return { status: 503, result: "awaiting_capture" };
  const invoice = await provider.invoice(payment.invoice_id);
  if (invoice.id === payment.invoice_id && invoice.subscription_id === link.subscription_id && invoice.status !== "paid") {
    return { status: 503, result: "awaiting_invoice" };
  }
  if (!chargeMatches(link, invoice, payment)) return finish("rejected", link.id);
  await store.finish({ provider_event: eventId, body_hash: hash, outcome: "verified", target_link: link.id,
    provider_payment: payment.id, provider_invoice: invoice.id, paid_amount: payment.amount,
    period_from: new Date(invoice.billing_start! * 1000).toISOString(),
    period_to: new Date(invoice.billing_end! * 1000).toISOString() });
  if (entitlements) {
    const result = await entitlements.payment(payment.id);
    return { status: 200, result: `verified_${result}` };
  }
  // Default remains evidence-only. Checkout responses never call settlement.
  return { status: 200, result: "verified_no_activation" };
}
