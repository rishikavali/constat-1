import type { RazorpayInvoice } from "./razorpay/client";
import { kolkataDay } from "./dashboard-date-range";

export type SiteStartDate = { status: "verified"; date: string } | { status: "awaiting" } | { status: "missing" } | { status: "free" };
export function verifiedSitePaymentDate(
  period: { payment_id: string; link_id: string; period_start: string; period_end: string },
  charge: { payment_id: string; link_id: string; invoice_id: string; amount_paise: number; currency: string },
  subscriptionId: string | null,
  invoice: RazorpayInvoice,
  now = Date.now(),
): string | null {
  // Only a durable verified entitlement qualifies; mandate payments have none.
  if (period.payment_id !== charge.payment_id || period.link_id !== charge.link_id ||
      charge.currency !== "INR" || charge.amount_paise !== 299900 ||
      invoice.id !== charge.invoice_id || invoice.subscription_id !== subscriptionId ||
      invoice.payment_id !== charge.payment_id || invoice.status !== "paid" ||
      invoice.currency !== charge.currency || invoice.amount !== charge.amount_paise ||
      invoice.amount_paid !== charge.amount_paise || invoice.amount_due !== 0 ||
      invoice.billing_start === null || invoice.billing_end === null ||
      invoice.billing_start * 1000 !== Date.parse(period.period_start) ||
      invoice.billing_end * 1000 !== Date.parse(period.period_end) ||
      !Number.isSafeInteger(invoice.paid_at) || !invoice.paid_at || invoice.paid_at < 0 || invoice.paid_at * 1000 > now)
    return null;
  return kolkataDay(new Date(invoice.paid_at * 1000).toISOString());
}

export function siteStartLabel(value?: SiteStartDate) {
  if (!value) return "Checking date…";
  if (value.status === "free") return "No paid subscription";
  if (value.status === "awaiting") return "Awaiting first payment";
  if (value.status === "missing") return "First-payment evidence unavailable";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(`${value.date}T00:00:00+05:30`));
}
