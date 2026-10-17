import { paymentMethodRoute } from "@/lib/razorpay/payment-method-route";
export const runtime = "nodejs";
export const POST = paymentMethodRoute("live");
