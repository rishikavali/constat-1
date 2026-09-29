import { NextResponse, type NextRequest } from "next/server";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import { authenticatedCompanyAdmin } from "@/lib/razorpay/test-auth";
import { liveEntitlementScope } from "@/lib/razorpay/live-settlement";
import { manageLiveSite } from "@/lib/razorpay/live-site-management";
export const runtime = "nodejs";
export const maxDuration = 300;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    if (!liveEntitlementScope() || process.env.RAZORPAY_LIVE_SITE_BILLING_ENABLED !== "true") return NextResponse.json({ error: "Unavailable." }, { status: 404 });
    if (request.headers.get("origin") !== browserFacingOrigin(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    const body = await request.json().catch(() => null);
    if (!body || typeof body.organizationId !== "string" || !uuid.test(body.organizationId) ||
      typeof body.projectId !== "string" || !uuid.test(body.projectId) ||
      !["status", "recover", "cancel"].includes(body.action) || Object.keys(body).some(k => !["organizationId", "projectId", "action"].includes(k))) {
      return NextResponse.json({ error: "Invalid management request." }, { status: 400 });
    }
    const auth = await authenticatedCompanyAdmin(body.organizationId);
    if (!auth) return NextResponse.json({ error: "Company Super Admin access required." }, { status: 403 });
    const result = await manageLiveSite(body.organizationId, body.projectId, auth.user.id, body.action);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Subscription management needs another check. No unverified access was granted. If cancellation was requested, contact support before retrying." }, { status: 503 });
  }
}
