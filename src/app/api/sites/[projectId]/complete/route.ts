import { NextResponse, type NextRequest } from "next/server";
import { authenticatedCompanyAdmin } from "@/lib/razorpay/test-auth";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import { completeSite } from "@/lib/site-completion-server";
import { renewalState } from "@/lib/site-renewal";
export const runtime = "nodejs";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (request.headers.get("origin") !== browserFacingOrigin(request)) return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
    const { projectId } = await params;
    const body = await request.json().catch(() => null);
    if (!uuid.test(projectId) || !body || !uuid.test(body.organizationId) || typeof body.confirm !== "boolean" ||
      Object.keys(body).some(k => !["organizationId", "confirm"].includes(k))) return NextResponse.json({ error: "Invalid completion request." }, { status: 400, headers });
    const auth = await authenticatedCompanyAdmin(body.organizationId);
    if (!auth) return NextResponse.json({ error: "Company Super Admin access required." }, { status: 403, headers });
    const [site, mode] = await Promise.all([
      auth.supabase.from("projects").select("id,organization_id,requires_payment").eq("id", projectId).eq("organization_id", body.organizationId).maybeSingle(),
      auth.supabase.rpc("billing_runtime_mode"),
    ]);
    if (site.error || !site.data) return NextResponse.json({ error: "Site access is not available." }, { status: 403, headers });
    if (mode.error || !["test", "live"].includes(mode.data ?? "")) throw new Error("Billing mode could not be verified. Please retry.");
    const access = await auth.supabase.rpc("project_renewal_status", { target_project_id: projectId });
    if (access.error) throw new Error("Paid coverage could not be checked. Please retry.");
    const coverage = renewalState(access.data, projectId);
    return NextResponse.json({ ...await completeSite(site.data, auth.user.id, mode.data as "test" | "live", body.confirm),
      currentPeriodEnd: coverage.periodEnd, nextPeriodStart: coverage.nextPeriodStart, nextPeriodEnd: coverage.nextPeriodEnd }, { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Completion could not be confirmed. Please retry." }, { status: 503, headers });
  }
}
