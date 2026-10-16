import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { authenticatedCompanyAdmin } from "@/lib/razorpay/test-auth";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import { renewalState } from "@/lib/site-renewal";
import { beginSiteHold, settleSiteHold } from "@/lib/site-subscription-hold-server";

export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (request.headers.get("origin") !== browserFacingOrigin(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
    const { projectId } = await params;
    const body = await request.json().catch(() => null);
    if (!uuid.test(projectId) || !body || !uuid.test(body.organizationId) || typeof body.confirm !== "boolean" ||
      Object.keys(body).some(k => !["organizationId", "confirm"].includes(k))) return NextResponse.json({ error: "Invalid renewal request." }, { status: 400, headers });
    const auth = await authenticatedCompanyAdmin(body.organizationId);
    if (!auth) return NextResponse.json({ error: "Company Super Admin access required." }, { status: 403, headers });
    const site = await auth.supabase.from("projects").select("id").eq("id", projectId).eq("organization_id", body.organizationId).maybeSingle();
    if (site.error || !site.data) return NextResponse.json({ error: "Site access is not available." }, { status: 403, headers });
    const preview = await auth.supabase.rpc("project_renewal_status", { target_project_id: projectId });
    if (preview.error) throw new Error("Site renewal could not be checked. Please retry.");
    const state = renewalState(preview.data, projectId);
    if (!state.hasCompletion) return NextResponse.json({ error: "This site has no confirmed completion." }, { status: 409, headers });
    if (!body.confirm) return NextResponse.json(state, { headers });
    const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    if (state.billingHold && !["active", "ended"].includes(state.billingHold)) {
      const pending = await beginSiteHold(projectId, auth.user.id, "reopen");
      if (!pending || pending.phase === "pausing") throw new Error("Confirm the pending billing pause using Retry completion before reopening.");
      await settleSiteHold(pending);
    }
    // Existing entitlement checks still decide access; resumption never adds a paid period.
    const result = await db.rpc("reopen_completed_site", { target_project: projectId, actor: auth.user.id });
    if (result.error) throw new Error("Reopening could not be confirmed. Retry will check the same site safely.");
    if (state.billingHold) {
      const refreshed = await auth.supabase.rpc("project_renewal_status", { target_project_id: projectId });
      if (refreshed.error) throw new Error("Billing resumed but access could not be refreshed. Retry to check the same site.");
      return NextResponse.json(renewalState(refreshed.data, projectId), { headers });
    }
    return NextResponse.json(renewalState(result.data, projectId), { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Site renewal could not be confirmed." }, { status: 503, headers });
  }
}
