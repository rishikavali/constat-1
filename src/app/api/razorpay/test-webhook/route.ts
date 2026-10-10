import { NextResponse } from "next/server";
import { testBillingStore } from "@/lib/razorpay/backend";
import { fetchTestInvoice, fetchTestPayment, fetchTestPlan, fetchTestSubscription, razorpayTestKeyId } from "@/lib/razorpay/client";
import { processTestWebhook } from "@/lib/razorpay/webhook";
import { reconcileConfiguredTestPayment, reconcileConfiguredTestRefund, reconcileConfiguredTestSubscription, testEntitlementScope } from "@/lib/razorpay/settlement";
import { reconcileRegistrationWebhook } from "@/lib/registration-backend";

export const runtime = "nodejs";
const MAX_BYTES = 1024 * 1024;

export async function POST(request: Request) {
  if (process.env.RAZORPAY_TEST_WEBHOOK_ENABLED !== "true") return NextResponse.json({ error: "Unavailable." }, { status: 404 });
  const secret = process.env.RAZORPAY_TEST_WEBHOOK_SECRET;
  if (!secret || secret.length < 16 || secret === process.env.RAZORPAY_TEST_KEY_SECRET) {
    return NextResponse.json({ error: "Test webhook configuration is incomplete." }, { status: 503 });
  }
  try {
    razorpayTestKeyId(); // Never query Razorpay with live-mode credentials.
    const reader = request.body?.getReader();
    if (!reader) return NextResponse.json({ error: "Missing body." }, { status: 400 });
    const chunks: Uint8Array[] = []; let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); return NextResponse.json({ error: "Body too large." }, { status: 413 }); }
      chunks.push(value);
    }
    const result = await processTestWebhook(Buffer.concat(chunks), request.headers.get("x-razorpay-signature"),
      request.headers.get("x-razorpay-event-id"), secret, testBillingStore, {
        subscription: fetchTestSubscription, plan: fetchTestPlan, payment: fetchTestPayment, invoice: fetchTestInvoice,
      }, testEntitlementScope() ? {
        payment: reconcileConfiguredTestPayment, subscription: reconcileConfiguredTestSubscription, refund: reconcileConfiguredTestRefund,
      } : undefined, id => reconcileRegistrationWebhook(id,"test"));
    return NextResponse.json({ result: result.result }, { status: result.status });
  } catch {
    // Never log raw webhook/card/contact data, signatures, keys or provider bodies.
    return NextResponse.json({ error: "Test webhook verification is temporarily unavailable." }, { status: 503 });
  }
}
