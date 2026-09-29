import { NextResponse, type NextRequest } from "next/server";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import { authenticatedCompanyAdmin } from "@/lib/razorpay/test-auth";
import { settleConfiguredLiveCharge, liveEntitlementScope } from "@/lib/razorpay/live-settlement";
import { liveSiteCharge } from "@/lib/razorpay/live-backend";

export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Explicit reconciliation of existing signed evidence. No checkout or provider writes. */
export async function POST(request: NextRequest) {
  try {
    if (!liveEntitlementScope()) return NextResponse.json({ error: "Unavailable." }, { status: 404 });
    if (request.headers.get("origin") !== browserFacingOrigin(request)) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body.organizationId !== "string" ||
      !uuid.test(body.organizationId) ||
      !(typeof body.projectId === "string" && uuid.test(body.projectId) && body.paymentId === undefined ||
        typeof body.paymentId === "string" && /^pay_[A-Za-z0-9]+$/.test(body.paymentId) && body.projectId === undefined) ||
      Object.keys(body).some(key => !["organizationId", "paymentId", "projectId"].includes(key))) {
      return NextResponse.json({ error: "Invalid reconciliation request." }, { status: 400 });
    }
    if (!await authenticatedCompanyAdmin(body.organizationId)) {
      return NextResponse.json({ error: "Company Super Admin access required." }, { status: 403 });
    }
    const paymentId = body.paymentId ?? (await liveSiteCharge(body.organizationId, body.projectId))?.payment_id;
    if (!paymentId) return NextResponse.json({ result: "awaiting_signed_evidence" });
    const result = await settleConfiguredLiveCharge(paymentId, body.organizationId);
    return NextResponse.json({ result, legacyAccessPreserved: true });
  } catch {
    return NextResponse.json({ error: "Live entitlement reconciliation requires review; no unverified access granted." }, { status: 503 });
  }
}
