import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  verifyRazorpayWebhookSignature,
  verifySubscriptionCheckoutSignature,
} from "@/lib/razorpay/verification";

const sign = (body: string, secret: string) =>
  createHmac("sha256", secret).update(body).digest("hex");

describe("Razorpay signature boundaries", () => {
  it("accepts the expected subscription and rejects a swapped ID or payment", () => {
    const expectedId = "sub_Test123456789";
    const paymentId = "pay_Test123456789";
    const response = {
      razorpay_subscription_id: expectedId,
      razorpay_payment_id: paymentId,
      razorpay_signature: sign(`${paymentId}|${expectedId}`, "test-secret"),
    };
    expect(verifySubscriptionCheckoutSignature(expectedId, response, "test-secret")).toBe(true);
    expect(verifySubscriptionCheckoutSignature("sub_Different123", response, "test-secret")).toBe(false);
    expect(verifySubscriptionCheckoutSignature(expectedId, {
      ...response, razorpay_payment_id: "pay_Different123",
    }, "test-secret")).toBe(false);
    expect(verifySubscriptionCheckoutSignature(expectedId, {
      ...response, razorpay_signature: "bad",
    }, "test-secret")).toBe(false);
  });

  it("checks the exact webhook bytes with an independent secret", () => {
    const rawBody = '{"event":"subscription.charged", "payload":{}}';
    const signature = sign(rawBody, "webhook-secret");
    expect(verifyRazorpayWebhookSignature(rawBody, signature, "webhook-secret")).toBe(true);
    expect(verifyRazorpayWebhookSignature(JSON.stringify(JSON.parse(rawBody)), signature, "webhook-secret")).toBe(false);
    expect(verifyRazorpayWebhookSignature(rawBody, signature, "api-secret")).toBe(false);
    expect(verifyRazorpayWebhookSignature(rawBody, "", "webhook-secret")).toBe(false);
  });
});
