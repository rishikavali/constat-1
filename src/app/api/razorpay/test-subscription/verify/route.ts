import { NextResponse, type NextRequest } from "next/server";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import { fetchTestInvoice, fetchTestPayment, fetchTestPlan, fetchTestSubscription } from "@/lib/razorpay/client";
import { authenticatedCompanyAdmin } from "@/lib/razorpay/test-auth";
import { readTestIntent, TEST_INTENT_COOKIE } from "@/lib/razorpay/test-intent";
import { verifySubscriptionCheckoutSignature } from "@/lib/razorpay/verification";
import { testBillingStore } from "@/lib/razorpay/backend";
import { chargeMatches, subscriptionMatches } from "@/lib/razorpay/charge-evidence";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    return await verifyCheckout(request);
  } catch {
    return NextResponse.json({ error: "Billing choices could not be checked." }, { status: 503 });
  }
}

async function verifyCheckout(request: NextRequest) {
  if (process.env.RAZORPAY_TEST_CHECKOUT_ENABLED !== "true") {
    return NextResponse.json({ error: "Test checkout is unavailable." }, { status: 404 });
  }
  if (request.headers.get("origin") !== browserFacingOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  const secret = process.env.RAZORPAY_TEST_KEY_SECRET ?? "";
  const body = await request.json().catch(() => null);
  const subscriptionId = body?.razorpay_subscription_id;
  if (typeof subscriptionId !== "string" || !/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) {
    return NextResponse.json({ error: "Invalid subscription." }, { status: 400 });
  }
  const intent = readTestIntent(request.cookies.get(`${TEST_INTENT_COOKIE}_${subscriptionId}`)?.value ?? request.cookies.get(TEST_INTENT_COOKIE)?.value, secret);
  if (!intent) return NextResponse.json({ error: "Test checkout session expired." }, { status: 400 });
  const admin = await authenticatedCompanyAdmin(intent.organizationId);
  if (!admin || admin.user.id !== intent.userId) {
    return NextResponse.json({ error: "Company Super Admin access required." }, { status: 403 });
  }
  const link = await testBillingStore().find(intent.subscriptionId);
  if (!link || link.organization_id !== intent.organizationId ||
      link.project_ids.join(",") !== intent.projectIds.join(",") || link.plan_id !== intent.planId ||
      link.quantity !== intent.siteCount || link.expected_amount_paise !== intent.amountPaise) {
    return NextResponse.json({ error: "No matching durable checkout exists. This payment cannot be credited." }, { status: 409 });
  }
  // Immutable one-site binding is authoritative; other sites/checkouts cannot
  // invalidate this callback, nor does this browser callback grant access.
  if (link.quantity !== 1 || link.project_ids.length !== 1) return NextResponse.json({ error: "One site required." }, { status: 409 });
  if (!body || typeof body.razorpay_subscription_id !== "string" ||
      typeof body.razorpay_payment_id !== "string" ||
      typeof body.razorpay_signature !== "string" ||
      !verifySubscriptionCheckoutSignature(intent.subscriptionId, body, secret)) {
    return NextResponse.json({ error: "Payment signature did not match." }, { status: 400 });
  }
  try {
    const [subscription, payment, plan] = await Promise.all([
      fetchTestSubscription(intent.subscriptionId), fetchTestPayment(body.razorpay_payment_id), fetchTestPlan(link.plan_id),
    ]);
    if (!subscriptionMatches(link, subscription, plan) || payment.id !== body.razorpay_payment_id ||
        payment.currency !== "INR") {
      return NextResponse.json({ error: "Payment did not match this test subscription." }, { status: 409 });
    }
    if (!["captured", "authorized"].includes(payment.status) ||
        !["active", "authenticated"].includes(subscription.status)) {
      return NextResponse.json({ verified: false, status: "processing" }, { status: 202 });
    }
    const invoice = payment.invoice_id ? await fetchTestInvoice(payment.invoice_id) : null;
    return NextResponse.json({
      verified: true,
      initialChargeCaptured: !!invoice && chargeMatches(link, invoice, payment),
      status: subscription.status,
    });
  } catch {
    return NextResponse.json({ error: "Razorpay Test Mode verification is unavailable." }, { status: 502 });
  }
}
