import { NextResponse, type NextRequest } from "next/server";
import { monthlyCompanyTotalPaise, SITE_MONTHLY_PAISE } from "@/lib/company-billing";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import {
  createTestSubscription, fetchTestPlan, fetchTestSubscription, razorpayTestKeyId,
} from "@/lib/razorpay/client";
import { authenticatedCompanyAdmin } from "@/lib/razorpay/test-auth";
import { readTestIntent, sealTestIntent, TEST_INTENT_COOKIE } from "@/lib/razorpay/test-intent";
import { testBillingStore } from "@/lib/razorpay/backend";
import { subscriptionMatches, subscriptionNotes } from "@/lib/razorpay/charge-evidence";

export const runtime = "nodejs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const enabled = () => process.env.RAZORPAY_TEST_CHECKOUT_ENABLED === "true";

export async function POST(request: NextRequest) {
  try {
    return await startCheckout(request);
  } catch {
    return NextResponse.json({ error: "Billing choices could not be checked." }, { status: 503 });
  }
}

async function startCheckout(request: NextRequest) {
  if (!enabled()) return NextResponse.json({ error: "Test checkout is unavailable." }, { status: 404 });
  if (request.headers.get("origin") !== browserFacingOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  const organizationId = body?.organizationId;
  if (typeof organizationId !== "string" || !uuid.test(organizationId)) {
    return NextResponse.json({ error: "Invalid company." }, { status: 400 });
  }
  const admin = await authenticatedCompanyAdmin(organizationId);
  if (!admin) return NextResponse.json({ error: "Company Super Admin access required." }, { status: 403 });

  const { data: selections, error: selectionsError } = await admin.supabase
    .from("company_billing_site_selections")
    .select("project_id, status").eq("organization_id", organizationId);
  const { data: account, error: accountError } = await admin.supabase
    .from("company_billing_accounts")
    .select("status, enforcement_started_at")
    .eq("organization_id", organizationId).maybeSingle();
  if (selectionsError || accountError) {
    return NextResponse.json({ error: "Billing choices could not be checked." }, { status: 503 });
  }
  const requested = selections?.filter((site) => site.status === "requested") ?? [];
  const projectIds = requested.map((site) => site.project_id).sort();
  if (requested.length < 1 ||
      selections?.some((site) => site.status === "paid") ||
      (account !== null && account.status !== "draft") ||
      account?.enforcement_started_at) {
    return NextResponse.json({ error: "A fresh company billing request is required." }, { status: 409 });
  }

  try {
    const planId = process.env.RAZORPAY_TEST_SITE_PLAN_ID ?? "";
    const plan = await fetchTestPlan(planId);
    if (plan.id !== planId || plan.period !== "monthly" || plan.interval !== 1 ||
        plan.item?.currency !== "INR" || plan.item.amount !== SITE_MONTHLY_PAISE) {
      return NextResponse.json({
        error: "The configured Test Mode plan must be monthly INR ₹2,999 per site.",
      }, { status: 409 });
    }
    const secret = process.env.RAZORPAY_TEST_KEY_SECRET ?? "";
    const store = testBillingStore();
    const existing = readTestIntent(request.cookies.get(TEST_INTENT_COOKIE)?.value, secret);
    if (existing?.organizationId === organizationId && existing.userId === admin.user.id &&
        !await store.find(existing.subscriptionId)) {
      return NextResponse.json({ error: "This older checkout has no durable site selection. Operator reconciliation is required; it will not be credited." }, { status: 409 });
    }
    const { created, link } = await store.reserve(organizationId, admin.user.id, planId);
    if (link.project_ids.join(",") !== projectIds.join(",")) {
      return NextResponse.json({ error: "Site choices changed. Review the reserved checkout before continuing." }, { status: 409 });
    }
    if (!created && !link.subscription_id) {
      return NextResponse.json({ error: "Checkout creation is pending or uncertain. Operator reconciliation is required; no second subscription will be created." }, { status: 409 });
    }
    const subscription = created ? await createTestSubscription({
      plan_id: planId,
      quantity: link.quantity,
      total_count: 120,
      expire_by: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
      notes: subscriptionNotes(link),
    }) : await fetchTestSubscription(link.subscription_id!);
    if (!/^sub_[A-Za-z0-9]+$/.test(subscription.id) ||
        !subscriptionMatches({ ...link, subscription_id: subscription.id }, subscription, plan) ||
        subscription.status !== "created") {
      throw new Error("Unexpected Test Mode subscription response.");
    }
    // Never return Checkout identifiers until the binding has committed. An
    // uncertain POST/bind remains reserved forever until explicitly reconciled.
    if (created) await store.bind(link.id, subscription.id);
    const amountPaise = monthlyCompanyTotalPaise(link.quantity);
    const response = NextResponse.json({
      subscriptionId: subscription.id, keyId: razorpayTestKeyId(),
      siteCount: requested.length, amountPaise,
    });
    response.cookies.set(TEST_INTENT_COOKIE, sealTestIntent({
      subscriptionId: subscription.id,
      organizationId, userId: admin.user.id, planId, projectIds,
      siteCount: requested.length, amountPaise,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    }, secret), {
      httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production",
      path: "/api/razorpay/test-subscription", maxAge: 24 * 60 * 60,
    });
    return response;
  } catch {
    return NextResponse.json({ error: "Razorpay Test Mode checkout could not start." }, { status: 502 });
  }
}
