import type { TestSubscriptionLink, TestCharge } from "@/lib/supabase/razorpay-test.types";
import type { Json } from "@/lib/supabase/database.types";
import type { EntitlementProvider, EntitlementScope } from "./entitlement";
import { entitlementFacts } from "./entitlement";
import { subscriptionMatches } from "./charge-evidence";

export interface RecoveryStore {
  claim(linkId: string): Promise<{ lease: string; cursor: number } | null>;
  finish(linkId: string, lease: string, cursor: number, succeeded: boolean): Promise<void>;
  recover(linkId: string, facts: Json, checked: string): Promise<string>;
}
export type RecoveryProvider = EntitlementProvider & {
  invoices(subscriptionId: string, cursor: number): Promise<{ items: import("./client").RazorpayInvoice[] }>;
};

/** Bounded GET-only catch-up, including refund rechecks of older invoices.
 * Each page advances only after ALL eligible invoices succeeded. A partial
 * failure safely replays the page's atomic, idempotent settlements next time. */
export async function recoverSubscription(link: TestSubscriptionLink, scope: EntitlementScope,
  store: RecoveryStore, provider: RecoveryProvider, clock = Date.now) {
  if (!link.subscription_id || link.plan_id !== scope.planId ||
    scope.subscriptionId && link.subscription_id !== scope.subscriptionId) throw new Error("Subscription outside recovery scope.");
  const claim = await store.claim(link.id);
  if (!claim) return { result: "in_progress", verified: 0, more: false };
  try {
    const [subscription, plan, page] = await Promise.all([
      provider.subscription(link.subscription_id), provider.plan(link.plan_id), provider.invoices(link.subscription_id, claim.cursor),
    ]);
    if (!subscriptionMatches(link, subscription, plan) || !Array.isArray(page.items) || page.items.length > 10) throw new Error("Recovery binding mismatch.");
    let verified = 0;
    for (const listed of page.items) {
      if (listed.subscription_id !== link.subscription_id) throw new Error("Foreign invoice rejected.");
      if (listed.status !== "paid") continue; // pending/failed invoices grant nothing
      const checked = clock();
      // Re-read subscription and plan with each invoice: fresh snapshot, no
      // aging page-level verification can give a slow response a new timestamp.
      const [current, currentPlan, invoice] = await Promise.all([
        provider.subscription(link.subscription_id), provider.plan(link.plan_id), provider.invoice(listed.id),
      ]);
      if (invoice.id !== listed.id || !invoice.payment_id) throw new Error("Paid invoice binding mismatch.");
      const payment = await provider.payment(invoice.payment_id);
      if (clock() - checked > 120000) throw new Error("Fresh provider evidence required.");
      const charge: TestCharge = { payment_id: payment.id, invoice_id: invoice.id, link_id: link.id,
        first_event_id: null, amount_paise: invoice.amount, currency: invoice.currency,
        period_start: new Date(invoice.billing_start! * 1000).toISOString(),
        period_end: new Date(invoice.billing_end! * 1000).toISOString(), verified_at: new Date(checked).toISOString() };
      const facts = entitlementFacts(link, charge, current, currentPlan, invoice, payment, clock());
      await store.recover(link.id, facts, new Date(checked).toISOString()); verified++;
    }
    const more = page.items.length === 10;
    const next = more ? claim.cursor + 10 : 0;
    if (next > 10000) throw new Error("Invoice scan limit requires review.");
    await store.finish(link.id, claim.lease, next, true);
    return { result: "checked", verified, more };
  } catch (error) {
    await store.finish(link.id, claim.lease, claim.cursor, false);
    throw error;
  }
}
