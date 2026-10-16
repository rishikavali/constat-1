import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import {
  safeSameOriginPath,
  sameOriginRedirect,
  browserFacingOrigin,
} from "@/lib/same-origin-redirect";
import type { Database } from "@/lib/supabase/database.types";
import { RECOVERY_COOKIE, sealRecovery } from "@/lib/password-recovery";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";

function safeDestination(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//")
    ? safeSameOriginPath(value, "/onboarding/company")
    : "/onboarding/company";
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const destination = safeDestination(url.searchParams.get("next"));
  let response = sameOriginRedirect(request, destination);
  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
          Object.entries(headers).forEach(([name, value]) =>
            response.headers.set(name, value),
          );
        },
      },
    },
  );

  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const recovery = destination === "/reset-password" || type === "recovery";
  const flowId = url.searchParams.get("sb_flow_id");
  const result = code
    ? await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
      : { error: new Error("Missing confirmation parameters.") };

  if (result.error) {
    response = sameOriginRedirect(
      request,
      recovery ? "/forgot-password?error=invalid-link" : "/login?message=confirmation-failed",
    );
  } else if (recovery) {
    const verifiedRecovery = code
      ? ("data" in result && "redirectType" in result.data && result.data.redirectType === "recovery")
      : type === "recovery";
    const user = "data" in result ? result.data.user : null;
    try {
      const claims = await supabase.auth.getClaims();
      const sessionId = claims.data?.claims.session_id;
      if (!verifiedRecovery || !user || claims.error || typeof sessionId !== "string") throw new Error("Invalid recovery.");
      const receipt = sealRecovery(user, sessionId, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
      // Keep the provider's session cookies when selecting the recovery destination.
      const next = sameOriginRedirect(request, "/reset-password");
      response.cookies.getAll().forEach(cookie => next.cookies.set(cookie));
      response = next;
      response.cookies.set(RECOVERY_COOKIE, receipt, { httpOnly: true, secure: browserFacingOrigin(request).startsWith("https:"), sameSite: "lax", path: "/", maxAge: 900 });
      response.cookies.set(DEMO_MODE_COOKIE, "", { path: "/", maxAge: 0 });
    } catch { response = sameOriginRedirect(request, "/forgot-password?error=invalid-link"); }
  }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  if (recovery && new URL(response.headers.get("location")!).pathname !== "/reset-password") response.cookies.set(RECOVERY_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
