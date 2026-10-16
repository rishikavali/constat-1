import { NextRequest, NextResponse } from "next/server";
import { beginSiteHold, holdDatabase, settleSiteHold } from "@/lib/site-subscription-hold-server";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request: NextRequest) {
  const db = holdDatabase();
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token || token.length !== 64 || process.env.RAZORPAY_TEST_SITE_BILLING_ENABLED !== "true") return new NextResponse(null, { status: 403 });
  const permission = await db.rpc("authorize_site_lifecycle_worker", { token });
  if (permission.error || !permission.data) return new NextResponse(null, { status: 403 });
  const due = await db.rpc("due_site_subscription_holds");
  if (due.error) return NextResponse.json({ error: "Lifecycle queue unavailable" }, { status: 503 });
  const results = await Promise.allSettled((due.data ?? []).map(async h => {
    if (h.payment_mode !== "test") throw new Error("Test Mode only");
    const claimed = await beginSiteHold(h.project_id, h.actor, "expire", {}, h.generation);
    if (!claimed) return; // Reopened or replaced since the queue was read.
    await settleSiteHold(claimed);
  }));
  const failed = results.filter(r => r.status === "rejected").length;
  return NextResponse.json({ checked: results.length, failed }, { status: failed ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
