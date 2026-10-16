import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { authenticatedCompanyAdmin } from "@/lib/razorpay/test-auth";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";
import { registrationBody } from "@/lib/registration-http";
import { holdDatabase } from "@/lib/site-subscription-hold-server";
import { deleteVerifiedSite } from "@/lib/site-deletion-server";

export const runtime = "nodejs";
export const maxDuration = 60;
const input = z.object({ organizationId: z.uuid(), password: z.string().min(1).max(128) }).strict();
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  if (request.headers.get("origin") !== browserFacingOrigin(request) || request.cookies.get(DEMO_MODE_COOKIE)?.value === "1") return reply({ error: "This request is not allowed." }, 403);
  const { projectId } = await params;
  const body = input.safeParse(await registrationBody(request));
  if (!z.uuid().safeParse(projectId).success || !body.success) return reply({ error: "Enter your login password to confirm this site's deletion." }, 400);
  try {
    const auth = await authenticatedCompanyAdmin(body.data.organizationId);
    if (!auth?.user.email) return reply({ error: "Only this company's signed-in Super Admin can delete its sites." }, 403);
    const db = holdDatabase();
    // A tombstone can be retried after a lost response, but only by its company.
    const site = await db.from("projects").select("organization_id").eq("id", projectId).single();
    if (site.error || site.data.organization_id !== body.data.organizationId) return reply({ error: "Site access is not available." }, 403);
    const attempt = await db.rpc("reserve_site_delete_attempt", { target_project: projectId, actor: auth.user.id });
    if (attempt.error) return reply({ error: attempt.error.message }, attempt.error.message.startsWith("Too many") ? 429 : 403);
    // Isolated provider session: never overwrite the browser's cookies or log out
    // its existing session. No password or verification token is stored/logged.
    const verifier = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const verified = await verifier.auth.signInWithPassword({ email: auth.user.email, password: body.data.password });
    body.data.password = "";
    if (verified.error || verified.data.user?.id !== auth.user.id) return reply({ error: "Your login password is incorrect or could not be verified. The site is unchanged." }, 400);
    // Revoke only the short-lived verification session, never all user sessions.
    await verifier.auth.signOut({ scope: "local" });
    await deleteVerifiedSite(projectId, auth.user.id, attempt.data);
    return reply({ deleted: true, projectId });
  } catch (error) {
    return reply({ error: error instanceof Error ? error.message : "Deletion could not be completed. Retry checks billing safely." }, 503);
  }
}
