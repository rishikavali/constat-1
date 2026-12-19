import "server-only";
import { createClient as backendClient } from "@supabase/supabase-js";
import { createClient } from "./supabase/server";
import type { Database } from "./supabase/database.types";
import { fetchTestInvoice, type RazorpayInvoice } from "./razorpay/client";
import { fetchLiveInvoice } from "./razorpay/live-client";
import { verifiedSitePaymentDate, type SiteStartDate } from "./site-start-date";

// Invoice payment time is immutable. Cache only these provider reads, never site
// permissions or the set of verified periods (late evidence must still be found).
const invoices = new Map<string, { expires: number; value: Promise<RazorpayInvoice> }>();
function invoiceFor(mode: "test" | "live", id: string) {
  const key = `${mode}:${id}`, cached = invoices.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const value = (mode === "test" ? fetchTestInvoice(id) : fetchLiveInvoice(id)).then(invoice => {
    // Incomplete evidence can arrive later; Retry must fetch it again immediately.
    if (invoice.status !== "paid" || !Number.isSafeInteger(invoice.paid_at) || !invoice.paid_at || invoice.paid_at * 1000 > Date.now()) invoices.delete(key);
    return invoice;
  }).catch(error => { invoices.delete(key); throw error; });
  if (invoices.size >= 500) invoices.delete(invoices.keys().next().value!);
  invoices.set(key, { expires: Date.now() + 3600_000, value });
  return value;
}

export async function siteStartDates(organizationId: string): Promise<Record<string, SiteStartDate>> {
  const user = await createClient();
  const identity = await user.auth.getUser();
  if (identity.error || !identity.data.user) throw new Error("Sign in to view site dates.");
  const [projects, runtime] = await Promise.all([
    user.from("projects").select("id, requires_payment").eq("organization_id", organizationId),
    user.rpc("billing_runtime_mode"),
  ]);
  if (projects.error || runtime.error || !["test", "live"].includes(runtime.data ?? "")) throw new Error("Site dates could not be checked.");
  if (!projects.data?.length) return {};
  const mode = runtime.data as "test" | "live";
  const db = backendClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const sites = await db.from(`razorpay_${mode}_subscription_sites`).select("project_id, link_id").eq("organization_id", organizationId).in("project_id", projects.data.map(p => p.id));
  if (sites.error) throw new Error("Site dates could not be checked.");
  // Only sites without a paid period keep this default. Historical payments
  // still need verification even if the site now has free access.
  const result: Record<string, SiteStartDate> = Object.fromEntries(projects.data.map(p => [p.id, { status: p.requires_payment ? "awaiting" : "free" }]));
  if (!sites.data.length) return result;
  const linkIds = [...new Set(sites.data.map(s => s.link_id))];
  const links = await db.from(`razorpay_${mode}_subscriptions`).select("id, subscription_id").in("id", linkIds).eq("organization_id", organizationId);
  if (links.error) throw new Error("Site dates could not be checked.");
  type Period = { payment_id: string; link_id: string; period_start: string; period_end: string };
  const periods: Period[] = [];
  for (let offset = 0; ; offset += 500) {
    const page = await db.from(`razorpay_${mode}_entitlement_periods`).select("payment_id, link_id, period_start, period_end").eq("organization_id", organizationId).in("link_id", linkIds).order("payment_id").range(offset, offset + 499);
    if (page.error) throw new Error("Site dates could not be checked.");
    periods.push(...page.data);
    if (page.data.length < 500) break;
  }
  // Inspect all historical bindings, including expired/replaced/refunded periods.
  // Later lifecycle events cannot change when the first paid period was bought.
  for (const site of projects.data) {
    const ownLinks = new Set(sites.data.filter(s => s.project_id === site.id).map(s => s.link_id));
    const ownPeriods = periods.filter(p => ownLinks.has(p.link_id));
    if (!ownPeriods.length) continue;
    const dates = await Promise.all(ownPeriods.map(async period => {
      const charge = await db.from(`razorpay_${mode}_charges`).select("payment_id, link_id, invoice_id, amount_paise, currency").eq("payment_id", period.payment_id).eq("link_id", period.link_id).maybeSingle();
      if (charge.error) throw new Error("Site dates could not be checked.");
      if (!charge.data) return null;
      try {
        return verifiedSitePaymentDate(period, charge.data, links.data.find(l => l.id === period.link_id)?.subscription_id ?? null, await invoiceFor(mode, charge.data.invoice_id));
      } catch { return null; }
    }));
    // A missing older timestamp prevents claiming a later payment was the first.
    result[site.id] = dates.some(date => !date) ? { status: "missing" } : { status: "verified", date: (dates as string[]).sort()[0] };
  }
  return result;
}
