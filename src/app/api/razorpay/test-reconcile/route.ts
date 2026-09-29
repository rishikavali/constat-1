import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { dueTestSubscriptions, recoveryStore } from "@/lib/razorpay/backend";
import { recoverSubscription } from "@/lib/razorpay/recovery";
import { recoveryProvider } from "@/lib/razorpay/site-management";
import { testEntitlementScope } from "@/lib/razorpay/settlement";
export const runtime = "nodejs";
export const maxDuration = 300;

/** Separate scheduler authentication; never accepts a customer session instead. */
export async function GET(request: NextRequest) {
  const secret = process.env.RAZORPAY_TEST_RECONCILE_SECRET;
  if (process.env.RAZORPAY_TEST_RECONCILE_ENABLED !== "true" || !secret || secret.length < 32) {
    return NextResponse.json({ error: "Unavailable." }, { status: 404 });
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(request.headers.get("authorization") ?? "");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  try {
    const scope = testEntitlementScope();
    if (!scope || process.env.RAZORPAY_TEST_SITE_BILLING_ENABLED !== "true") return NextResponse.json({ error: "Unavailable." }, { status: 404 });
    const links = await dueTestSubscriptions();
    const results = await Promise.allSettled(links.map(link => recoverSubscription(link, scope, recoveryStore(), recoveryProvider)));
    const failed = results.filter(r => r.status === "rejected").length;
    // No provider IDs, contacts, headers, or secrets in response/logs.
    return NextResponse.json({ checked: results.length - failed, failed }, { status: failed ? 503 : 200, headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Reconciliation unavailable." }, { status: 503 }); }
}
