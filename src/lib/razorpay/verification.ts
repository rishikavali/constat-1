import { createHmac, timingSafeEqual } from "node:crypto";

function matchesSha256Signature(
  message: string | Buffer,
  receivedSignature: string | null,
  secret: string,
) {
  if (!secret || !receivedSignature || !/^[a-f0-9]{64}$/i.test(receivedSignature)) {
    return false;
  }
  const expected = createHmac("sha256", secret).update(message).digest();
  const received = Buffer.from(receivedSignature, "hex");
  return timingSafeEqual(expected, received);
}

/** expectedSubscriptionId must come from a trusted server-side intent. */
export function verifySubscriptionCheckoutSignature(
  expectedSubscriptionId: string,
  response: {
    razorpay_subscription_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  },
  keySecret: string,
) {
  if (!/^sub_[A-Za-z0-9]+$/.test(expectedSubscriptionId) ||
      response.razorpay_subscription_id !== expectedSubscriptionId ||
      !/^pay_[A-Za-z0-9]+$/.test(response.razorpay_payment_id)) {
    return false;
  }
  return matchesSha256Signature(
    `${response.razorpay_payment_id}|${expectedSubscriptionId}`,
    response.razorpay_signature,
    keySecret,
  );
}

/** Pass the exact raw request body; never re-serialize parsed JSON. */
export function verifyRazorpayWebhookSignature(
  rawBody: string | Buffer,
  receivedSignature: string | null,
  webhookSecret: string,
) {
  return matchesSha256Signature(rawBody, receivedSignature, webhookSecret);
}
