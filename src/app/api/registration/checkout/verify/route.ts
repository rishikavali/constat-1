import type { NextRequest } from "next/server";
import { z } from "zod";
import {
  registrationBody,
  registrationRequestAllowed,
  registrationResponse,
  registrationSession,
} from "@/lib/registration-http";
import { verifySubscriptionCheckoutSignature } from "@/lib/razorpay/verification";

export const runtime = "nodejs";
const callback = z.object({
  razorpay_subscription_id: z.string().regex(/^sub_[A-Za-z0-9]+$/),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});
export async function POST(request: NextRequest) {
  if (!registrationRequestAllowed(request))
    return registrationResponse({ error: "Invalid checkout request." }, 403);
  try {
    const { checkout, store, config } = await registrationSession(request);
    const parsed = callback.safeParse(await registrationBody(request));
    if (
      !checkout?.subscription_id ||
      !parsed.success ||
      !verifySubscriptionCheckoutSignature(
        checkout.subscription_id,
        parsed.data,
        config.secret,
      )
    ) {
      return registrationResponse(
        { error: "Checkout signature or session did not match." },
        400,
      );
    }
    const result = await store.inspect(checkout, config);
    return registrationResponse(
      { state: result.state },
      result.state === "paid" || result.state === "claimed" ? 200 : 202,
    );
  } catch {
    return registrationResponse(
      {
        error:
          "Payment verification is pending. No account or access has been granted.",
      },
      503,
    );
  }
}
