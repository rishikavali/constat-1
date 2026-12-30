import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { RegistrationCheckout } from "./supabase/registration.types";
import type {
  TestSubscriptionLink,
  TestCharge,
} from "./supabase/razorpay-test.types";
import type { EntitlementProvider } from "./razorpay/entitlement";
import type { RazorpayInvoice } from "./razorpay/client";
import { entitlementFacts } from "./razorpay/entitlement";
import { chargeMatches, subscriptionMatches } from "./razorpay/charge-evidence";

export const REGISTRATION_COOKIE = "constat_registration";
// A checkout callback cookie identifies a browser, not the owner of an inbox.
// Only the single-use link endpoint can sign the separate inbox scope.
export const INBOX_SCOPE = "verified-inbox";
export const REGISTRATION_MAX_AGE = 7 * 24 * 60 * 60;
export const registrationSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  companyName: z.string().trim().min(1).max(200),
  siteName: z.string().trim().min(1).max(200),
  location: z.string().trim().min(1).max(200),
});
export type RegistrationDetails = z.infer<typeof registrationSchema>;
export type RegistrationState =
  | "empty"
  | "created"
  | "abandoned"
  | "failed"
  | "pending"
  | "paid"
  | "expired"
  | "review"
  | "claimed";

function registrationSignature(payload: string, secret: string, testerId?: string) {
  // A separate staging signup is resumable only by the tester who began it.
  const scope = testerId === INBOX_SCOPE ? "constat-inbox-v1" : testerId ? `constat-staging-tester:${testerId}` : "constat-registration-v1";
  return createHmac("sha256", secret).update(`${scope}:${payload}`).digest();
}

export function sealRegistration(
  id: string,
  expiresAt: number,
  secret: string,
  testerId?: string,
) {
  if (!secret) throw new Error("Registration signing key unavailable.");
  const payload = `${id}.${expiresAt}`;
  return `${payload}.${registrationSignature(payload, secret, testerId).toString("hex")}`;
}

export function readRegistration(
  value: string | undefined,
  secret: string,
  now = Date.now(),
  testerId?: string,
) {
  if (!value || !secret) return null;
  const [id, expiry, signature, extra] = value.split(".");
  if (
    extra ||
    !z.uuid().safeParse(id).success ||
    !/^\d+$/.test(expiry ?? "") ||
    !/^[a-f0-9]{64}$/.test(signature ?? "") ||
    !Number.isSafeInteger(Number(expiry)) ||
    Number(expiry) <= now
  )
    return null;
  const expected = registrationSignature(`${id}.${expiry}`, secret, testerId);
  return timingSafeEqual(expected, Buffer.from(signature, "hex")) ? id : null;
}

/** Prospective IDs are reserved before payment and become actual IDs only at
 * the atomic, email-confirmed claim. Provider notes never have to be rewritten. */
export function registrationLink(
  checkout: RegistrationCheckout,
): TestSubscriptionLink {
  return {
    id: checkout.link_id,
    organization_id: checkout.organization_id,
    created_by: checkout.actor_id,
    project_ids: [checkout.project_id],
    plan_id: checkout.plan_id,
    quantity: 1,
    unit_amount_paise: 299900,
    expected_amount_paise: 299900,
    currency: "INR",
    subscription_id: checkout.subscription_id,
    created_at: checkout.created_at,
    linked_at: checkout.linked_at,
    provider_mode: checkout.provider_mode,
    superseded_at: null,
    replaces_link_id: null,
    terminal_status: null,
    terminal_verified_at: null,
  };
}

export type RegistrationProvider = EntitlementProvider & {
  invoices(subscriptionId: string): Promise<{ items: RazorpayInvoice[] }>;
};

/** Fresh GETs prove a full paid period. A signature or mandate is insufficient;
 * this also works when the signed webhook is delayed or out of order. */
export async function inspectRegistrationPayment(
  checkout: RegistrationCheckout,
  provider: RegistrationProvider,
  now: () => number = Date.now,
) {
  if (checkout.claimed_at) return { state: "claimed" as const };
  if (checkout.review_at) return { state: "review" as const };
  if (!checkout.subscription_id) return { state: "review" as const };
  const checked = now();
  const link = registrationLink(checkout);
  const [subscription, plan] = await Promise.all([
    provider.subscription(checkout.subscription_id),
    provider.plan(checkout.plan_id),
  ]);
  if (!subscriptionMatches(link, subscription, plan))
    return { state: "review" as const };
  const prior = checkout.verified_facts;
  const invoiceId =
    prior &&
    typeof prior === "object" &&
    !Array.isArray(prior) &&
    prior.invoice &&
    typeof prior.invoice === "object" &&
    !Array.isArray(prior.invoice)
      ? prior.invoice.id
      : null;
  const invoices =
    typeof invoiceId === "string"
      ? [await provider.invoice(invoiceId)]
      : (await provider.invoices(checkout.subscription_id)).items;
  // A newly created subscription cannot have ten monthly cycles. Do not infer
  // the first period from a potentially truncated list.
  if (invoices.length >= 10 && !invoiceId) return { state: "review" as const };
  const invoice = invoices
    .filter((row) => row.status === "paid" && row.amount === 299900)
    .sort((a, b) => (a.billing_start ?? 0) - (b.billing_start ?? 0))[0];
  if (!invoice?.payment_id || subscription.paid_count < 1) {
    if (checkout.verified_at || subscription.paid_count > 0 || invoice)
      return { state: "pending" as const };
    if (["cancelled", "completed", "expired"].includes(subscription.status))
      return { state: "expired" as const };
    return {
      state:
        subscription.status === "created"
          ? checkout.attempt_state
          : ("pending" as const),
    };
  }
  const payment = await provider.payment(invoice.payment_id);
  if (payment.amount_refunded > 0 || payment.status === "refunded")
    return { state: "review" as const };
  if (payment.status !== "captured" || payment.captured !== true)
    return { state: "pending" as const };
  if (
    payment.id !== invoice.payment_id ||
    !chargeMatches(link, invoice, payment)
  )
    return { state: "review" as const };
  if (invoice.billing_end! * 1000 <= now())
    return { state: "expired" as const };
  if (invoice.billing_start! * 1000 > now())
    return { state: "pending" as const };
  const charge: TestCharge = {
    payment_id: payment.id,
    invoice_id: invoice.id,
    link_id: link.id,
    first_event_id: null,
    amount_paise: payment.amount,
    currency: payment.currency,
    period_start: new Date(invoice.billing_start! * 1000).toISOString(),
    period_end: new Date(invoice.billing_end! * 1000).toISOString(),
    verified_at: new Date(checked).toISOString(),
  };
  const verified = entitlementFacts(
    link,
    charge,
    subscription,
    plan,
    invoice,
    payment,
    now(),
  );
  if (
    !verified ||
    typeof verified !== "object" ||
    Array.isArray(verified) ||
    now() - checked > 120_000
  ) {
    throw new Error("Fresh payment verification required.");
  }
  return {
    state: "paid" as const,
    facts: { ...verified, paid_count: subscription.paid_count },
    checked: new Date(checked).toISOString(),
    periodEnd: charge.period_end,
  };
}
