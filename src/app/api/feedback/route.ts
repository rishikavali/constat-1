import { type NextRequest, NextResponse } from "next/server";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";
import { feedbackErrorCode, feedbackSchema } from "@/lib/feedback";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const reply = (body: object, status: number) => NextResponse.json(body, {
  status,
  headers: { "Cache-Control": "private, no-store" },
});

async function readBody(request: NextRequest) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 8192) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; }
  catch { return null; }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== browserFacingOrigin(request) ||
      request.cookies.get(DEMO_MODE_COOKIE)?.value === "1") {
    return reply({ error: "Sign in to send feedback." }, 403);
  }
  const parsed = feedbackSchema.safeParse(await readBody(request));
  if (!parsed.success) return reply({ error: parsed.error.issues[0].message }, 400);

  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user || user.is_anonymous) return reply({ error: "Sign in to send feedback." }, 401);

    const memberships = await supabase.from("organization_memberships")
      .select("organization_id")
      .eq("profile_id", user.id)
      .eq("status", "approved")
      .order("created_at", { ascending: true });
    if (memberships.error) return reply({ error: "Company access could not be checked. Please try again." }, 503);
    const eligible = memberships.data ?? [];
    if (parsed.data.companyId && !eligible.some((membership) => membership.organization_id === parsed.data.companyId)) {
      return reply({ error: "Company access is not available." }, 403);
    }
    const companyId = parsed.data.companyId ?? eligible[0]?.organization_id ?? null;
    const saved = await supabase.from("feedback_submissions").insert({
      request_id: parsed.data.requestId,
      profile_id: user.id,
      organization_id: companyId,
      message: parsed.data.message,
      page_path: parsed.data.pagePath,
    });
    if (saved.error) {
      const mapped = feedbackErrorCode(saved.error.code, saved.error.message);
      return mapped.status === 200
        ? reply({ success: true }, 200)
        : reply({ error: mapped.error }, mapped.status);
    }
    return reply({ success: true }, 201);
  } catch {
    return reply({ error: "Feedback could not be saved. Please try again." }, 503);
  }
}
