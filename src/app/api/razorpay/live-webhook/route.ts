import { NextResponse } from "next/server";
import { liveBillingStore } from "@/lib/razorpay/live-backend";
import { fetchLiveInvoice, fetchLivePayment, fetchLivePlan, fetchLiveSubscription, razorpayLiveKeyId } from "@/lib/razorpay/live-client";
import { processTestWebhook as processLiveWebhook } from "@/lib/razorpay/webhook";
import { reconcileConfiguredLivePayment, reconcileConfiguredLiveRefund, reconcileConfiguredLiveSubscription, liveEntitlementScope } from "@/lib/razorpay/live-settlement";
import { reconcileRegistrationWebhook } from "@/lib/registration-backend";

export const runtime = "nodejs";
const MAX_BYTES = 1024 * 1024;

export async function POST(request: Request) {
  if (process.env.RAZORPAY_LIVE_WEBHOOK_ENABLED !== "true") return NextResponse.json({ error: "Unavailable." }, { status: 404 });
  const secret = process.env.RAZORPAY_LIVE_WEBHOOK_SECRET;
  if (!secret || secret.length < 32 || secret === process.env.RAZORPAY_LIVE_KEY_SECRET || secret === process.env.RAZORPAY_TEST_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Live webhook configuration is incomplete." }, { status: 503 });
  }
  try {
    razorpayLiveKeyId(); // Validate the isolated Live deployment before processing.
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
    const result = await processLiveWebhook(Buffer.concat(chunks), request.headers.get("x-razorpay-signature"),
      request.headers.get("x-razorpay-event-id"), secret, liveBillingStore, {
        subscription: fetchLiveSubscription, plan: fetchLivePlan, payment: fetchLivePayment, invoice: fetchLiveInvoice,
      }, liveEntitlementScope() ? {
        payment: reconcileConfiguredLivePayment, subscription: reconcileConfiguredLiveSubscription, refund: reconcileConfiguredLiveRefund,
      } : undefined, id => reconcileRegistrationWebhook(id,"live"));
    return NextResponse.json({ result: result.result }, { status: result.status });
  } catch {
    // Never log raw webhook/card/contact data, signatures, keys or provider bodies.
    return NextResponse.json({ error: "Live webhook verification is temporarily unavailable." }, { status: 503 });
  }
}
