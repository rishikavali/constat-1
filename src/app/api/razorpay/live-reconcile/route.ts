import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { dueLiveSubscriptions, recoveryStore } from "@/lib/razorpay/live-backend";
import { recoverSubscription } from "@/lib/razorpay/recovery";
import { recoveryProvider } from "@/lib/razorpay/live-site-management";
import { liveEntitlementScope } from "@/lib/razorpay/live-settlement";
export const runtime = "nodejs";
export const maxDuration = 300;

/** Separate scheduler authentication; never accepts a customer session instead. */
export async function GET(request: NextRequest) {
  const secret = process.env.RAZORPAY_LIVE_RECONCILE_SECRET;
  if (process.env.RAZORPAY_LIVE_RECONCILE_ENABLED !== "true" || !secret || secret.length < 32 ||
    [process.env.RAZORPAY_LIVE_KEY_SECRET, process.env.RAZORPAY_LIVE_WEBHOOK_SECRET,
      process.env.RAZORPAY_TEST_RECONCILE_SECRET].includes(secret)) {
    return NextResponse.json({ error: "Unavailable." }, { status: 404 });
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  try {
    const scope = liveEntitlementScope();
    if (!scope || process.env.RAZORPAY_LIVE_SITE_BILLING_ENABLED !== "true") return NextResponse.json({ error: "Unavailable." }, { status: 404 });
    const links = await dueLiveSubscriptions();
    const results = await Promise.allSettled(links.map(link => recoverSubscription(link, scope, recoveryStore(), recoveryProvider)));
    const failed = results.filter(r => r.status === "rejected").length;
    // No provider IDs, contacts, headers, or secrets in response/logs.
    return NextResponse.json({ checked: results.length - failed, failed }, { status: failed ? 503 : 200, headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Reconciliation unavailable." }, { status: 503 }); }
}
