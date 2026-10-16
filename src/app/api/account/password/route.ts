import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { passwordChangeSchema } from "@/lib/account-settings";
import { browserFacingOrigin } from "@/lib/same-origin-redirect";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";
import { RECOVERY_COOKIE, validRecovery } from "@/lib/password-recovery";
import { registrationBody } from "@/lib/registration-http";

export const runtime = "nodejs";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== browserFacingOrigin(request) || request.cookies.get(DEMO_MODE_COOKIE)?.value === "1") return reply({ error: "This request is not allowed." }, 403);
  const body = await registrationBody(request);
  const parsed = passwordChangeSchema.safeParse(body);
  if (!parsed.success) return reply({ error: parsed.error.issues[0].message }, 400);
  const input = body as { mode?: string; currentPassword?: string };
  if (!["change", "reset"].includes(input.mode ?? "")) return reply({ error: "Invalid password action." }, 400);
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user?.email) return reply({ error: "Your session has expired. Sign in or request a new reset link." }, 401);
    if (input.mode === "change") {
      if (typeof input.currentPassword !== "string" || !input.currentPassword || input.currentPassword.length > 128) return reply({ error: "Enter your current password." }, 400);
      // Reauthenticate the current user through the provider, never a submitted email/ID.
      const verified = await client.auth.signInWithPassword({ email: data.user.email, password: input.currentPassword });
      if (verified.error || verified.data.user?.id !== data.user.id) return reply({ error: "Your current password could not be verified." }, 400);
    } else {
      const claims = await client.auth.getClaims();
      if (claims.error || !validRecovery(request.cookies.get(RECOVERY_COOKIE)?.value, data.user, claims.data?.claims.session_id, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "")) return reply({ error: "This reset link is invalid, expired or already used. Request another link." }, 403);
    }
    const changed = await client.auth.updateUser({ password: parsed.data.password, ...(input.mode === "change" ? { current_password: input.currentPassword } : {}) });
    if (changed.error) return reply({ error: changed.error.message }, 400);
    // Revoke refresh sessions using the provider, then ask for a fresh login.
    // A sign-out failure must not report that an already successful change failed.
    let signOutComplete = false;
    try { signOutComplete = !(await client.auth.signOut({ scope: "global" })).error; } catch { /* Show the successful change with a sign-out retry. */ }
    const response = reply({ success: true, signOutComplete });
    response.cookies.set(RECOVERY_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: new URL(browserFacingOrigin(request)).protocol === "https:", path: "/", maxAge: 0 });
    return response;
  } catch { return reply({ error: "Password could not be updated. Please try again." }, 503); }
}
