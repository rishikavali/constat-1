import { NextResponse, type NextRequest } from "next/server";
import { SITE_MONTHLY_PAISE } from "@/lib/company-billing";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import {
  createLiveSubscription, fetchLivePlan, fetchLiveSubscription, razorpayLiveKeyId, fetchLiveInvoices, fetchLiveInvoice, fetchLivePayment,
} from "@/lib/razorpay/live-client";
import { authenticatedCompanyAdmin } from "@/lib/razorpay/test-auth";
import { readLiveIntent, sealLiveIntent, LIVE_INTENT_COOKIE } from "@/lib/razorpay/live-intent";
import { liveBillingStore } from "@/lib/razorpay/live-backend";
import { subscriptionMatches, subscriptionNotes } from "@/lib/razorpay/charge-evidence";
import { replacementFacts } from "@/lib/razorpay/replacement";

export const runtime = "nodejs";
export const maxDuration = 300;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const enabled = () => process.env.RAZORPAY_LIVE_CHECKOUT_ENABLED === "true" && process.env.RAZORPAY_LIVE_SITE_BILLING_ENABLED === "true";

export async function POST(request: NextRequest) {
  try {
    return await startCheckout(request);
  } catch {
    return NextResponse.json({ error: "Billing choices could not be checked." }, { status: 503 });
  }
}

async function startCheckout(request: NextRequest) {
  if (!enabled()) return NextResponse.json({ error: "Live checkout is unavailable." }, { status: 404 });
  if (request.headers.get("origin") !== browserFacingOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  const organizationId = body?.organizationId;
  const projectId = body?.projectId;
  const replaceLinkId = body?.replaceLinkId;
  if (replaceLinkId !== undefined && (typeof replaceLinkId !== "string" || !uuid.test(replaceLinkId))) return NextResponse.json({ error: "Invalid replacement request." }, { status: 400 });
  if (typeof organizationId !== "string" || !uuid.test(organizationId) || typeof projectId !== "string" || !uuid.test(projectId)) {
    return NextResponse.json({ error: "A company and exact site are required." }, { status: 400 });
  }
  const admin = await authenticatedCompanyAdmin(organizationId);
  if (!admin) return NextResponse.json({ error: "Company Super Admin access required." }, { status: 403 });

  const { data: project, error: projectError } = await admin.supabase.from("projects")
    .select("id, requires_payment").eq("organization_id", organizationId).eq("id", projectId).maybeSingle();
  if (projectError) return NextResponse.json({ error: "Site could not be checked." }, { status: 503 });
  if (!project) return NextResponse.json({ error: "Site access is not available." }, { status: 403 });
  if (!project.requires_payment) {
    // Only an explicitly reopened subscription site can use its existing
    // replacement flow; do not convert ordinary legacy/free sites.
    const renewal = await admin.supabase.rpc("project_renewal_status", { target_project_id: projectId });
    const details = renewal.data as { reopened?: boolean; requiresPayment?: boolean } | null;
    if (renewal.error) return NextResponse.json({ error: "Site renewal could not be checked." }, { status: 503 });
    if (!details?.reopened || !details.requiresPayment) {
      return NextResponse.json({ error: "Existing free sites do not need another checkout." }, { status: 409 });
    }
  }
  const projectIds = [projectId];

  try {
    const planId = process.env.RAZORPAY_LIVE_SITE_PLAN_ID ?? "";
    const plan = await fetchLivePlan(planId);
    if (plan.id !== planId || plan.period !== "monthly" || plan.interval !== 1 ||
        plan.item?.currency !== "INR" || plan.item.amount !== SITE_MONTHLY_PAISE) {
      return NextResponse.json({
        error: "The configured Live Mode plan must be monthly INR ₹2,999 per site.",
      }, { status: 409 });
    }
    const secret = process.env.RAZORPAY_LIVE_KEY_SECRET ?? "";
    const store = liveBillingStore();
    const existing = readLiveIntent(request.cookies.get(LIVE_INTENT_COOKIE)?.value, secret);
    if (existing?.organizationId === organizationId && existing.userId === admin.user.id &&
        !await store.find(existing.subscriptionId)) {
      return NextResponse.json({ error: "This older checkout has no durable site selection. Operator reconciliation is required; it will not be credited." }, { status: 409 });
    }
    let reservation;
    if (replaceLinkId) {
      const old = await store.get(replaceLinkId);
      if (!old || old.organization_id !== organizationId || old.project_ids.join(",") !== projectId || old.plan_id !== planId) {
        return NextResponse.json({ error: "Replacement does not match this site." }, { status: 409 });
      }
      const verified = await replacementFacts(old, { subscription: fetchLiveSubscription, plan: fetchLivePlan,
        invoices: fetchLiveInvoices, invoice: fetchLiveInvoice, payment: fetchLivePayment });
      reservation = await store.replace(old.id, admin.user.id, verified.facts, verified.checked);
    } else reservation = await store.reserve(organizationId, admin.user.id, planId, projectId);
    const { created, link } = reservation;
    if (link.project_ids.join(",") !== projectIds.join(",")) {
      return NextResponse.json({ error: "Site choices changed. Review the reserved checkout before continuing." }, { status: 409 });
    }
    if (!created && !link.subscription_id) {
      return NextResponse.json({ error: "Checkout creation is pending or uncertain. Operator reconciliation is required; no second subscription will be created." }, { status: 409 });
    }
    const subscription = created ? await createLiveSubscription({
      plan_id: planId,
      quantity: link.quantity,
      total_count: 120,
      notes: subscriptionNotes(link),
    }) : await fetchLiveSubscription(link.subscription_id!);
    if (!/^sub_[A-Za-z0-9]+$/.test(subscription.id) || link.quantity !== 1 ||
        !subscriptionMatches({ ...link, subscription_id: subscription.id }, subscription, plan)) {
      throw new Error("Unexpected Live Mode subscription response.");
    }
    if (subscription.status !== "created") {
      return NextResponse.json({ error: "This subscription is no longer awaiting checkout. Refresh payment status to reconcile its authorization or payment; no second subscription will be created." }, { status: 409 });
    }
    // Never return Checkout identifiers until the binding has committed. An
    // uncertain POST/bind remains reserved forever until explicitly reconciled.
    if (created) await store.bind(link.id, subscription.id);
    const amountPaise = SITE_MONTHLY_PAISE;
    const response = NextResponse.json({
      subscriptionId: subscription.id, keyId: razorpayLiveKeyId(),
      siteCount: 1, amountPaise,
    });
    response.cookies.set(`${LIVE_INTENT_COOKIE}_${subscription.id}`, sealLiveIntent({
      subscriptionId: subscription.id,
      organizationId, userId: admin.user.id, planId, projectIds,
      siteCount: 1, amountPaise,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    }, secret), {
      httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
      path: "/api/razorpay/live-subscription", maxAge: 24 * 60 * 60,
    });
    return response;
  } catch {
    return NextResponse.json({ error: "Razorpay Live Mode checkout could not start." }, { status: 502 });
  }
}
