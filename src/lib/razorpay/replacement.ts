import type { TestSubscriptionLink } from "@/lib/supabase/razorpay-test.types";
import type { RecoveryProvider } from "./recovery";
import { chargeMatches, subscriptionMatches } from "./charge-evidence";

/** Terminal is not the same as temporarily unpaid. Never cancel an old mandate
 * or charge another one implicitly. This is GET-only and fails closed when
 * provider history is incomplete. The database rechecks scope and paid periods. */
export async function replacementFacts(link: TestSubscriptionLink, provider: RecoveryProvider, clock = Date.now) {
  if (!link.subscription_id) throw new Error("Uncertain checkout requires review.");
  const checked = clock();
  const [subscription, plan] = await Promise.all([provider.subscription(link.subscription_id), provider.plan(link.plan_id)]);
  if (!subscriptionMatches(link, subscription, plan) || !["cancelled", "completed", "expired"].includes(subscription.status) ||
    !Number.isSafeInteger(subscription.paid_count) || subscription.paid_count < 0) throw new Error("Subscription has not ended.");
  const ended = subscription.status === "expired" && subscription.paid_count === 0
    ? subscription.expire_by : subscription.ended_at;
  if (!Number.isSafeInteger(ended) || ended! <= 0 || ended! * 1000 > clock() ||
    subscription.current_end !== null && (!Number.isSafeInteger(subscription.current_end) || subscription.current_end * 1000 > clock())) {
    throw new Error("Wait until the previous subscription and paid period have ended.");
  }
  let latest = 0, paid = 0, complete = false;
  const seen = new Set<string>();
  for (let cursor = 0; cursor < 200; cursor += 10) {
    const page = await provider.invoices(subscription.id, cursor);
    if (!Array.isArray(page.items) || page.items.length > 10) throw new Error("Invalid invoice history.");
    for (const item of page.items) {
      if (seen.has(item.id) || item.subscription_id !== subscription.id) throw new Error("Ambiguous invoice history.");
      seen.add(item.id);
      const invoice = await provider.invoice(item.id);
      if (invoice.id !== item.id || invoice.subscription_id !== subscription.id) throw new Error("Invoice binding mismatch.");
      if (["cancelled", "expired"].includes(invoice.status)) continue;
      if (invoice.status !== "paid" || !invoice.payment_id) throw new Error("Unresolved invoice requires review before replacement.");
      const payment = await provider.payment(invoice.payment_id);
      if (!Number.isSafeInteger(payment.amount_refunded) || payment.amount_refunded < 0 || payment.amount_refunded > payment.amount ||
        !chargeMatches(link, invoice, { ...payment, amount_refunded: 0,
          status: payment.status === "refunded" && payment.amount_refunded > 0 ? "captured" : payment.status })) throw new Error("Invoice payment requires review.");
      latest = Math.max(latest, invoice.billing_end!); paid++;
    }
    if (page.items.length < 10) { complete = true; break; }
  }
  if (!complete || paid !== subscription.paid_count || latest * 1000 > clock() || clock() - checked > 120000) {
    throw new Error("Complete fresh invoice history and ended periods required.");
  }
  return { checked: new Date(checked).toISOString(), facts: { subscription: subscription.id, plan: plan.id,
    link: link.id, company: link.organization_id, quantity: 1, status: subscription.status,
    ended_at: ended!, latest_paid_end: latest, invoices_checked: true } };
}
