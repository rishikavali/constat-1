// Presentation only. Server credentials and database mode enforce authorization.
const test = process.env.NEXT_PUBLIC_RAZORPAY_TEST_CHECKOUT_ENABLED === "true";
const live = process.env.NEXT_PUBLIC_RAZORPAY_LIVE_CHECKOUT_ENABLED === "true";
export const billingUiMode = live && !test ? "live" : "test";
export const billingCheckoutVisible = test !== live;
