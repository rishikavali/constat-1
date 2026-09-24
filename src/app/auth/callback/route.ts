import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import {
  safeSameOriginPath,
  sameOriginRedirect,
} from "@/lib/same-origin-redirect";
import type { Database } from "@/lib/supabase/database.types";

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
  const result = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
      : { error: new Error("Missing confirmation parameters.") };

  if (result.error) {
    response = sameOriginRedirect(
      request,
      "/login?message=confirmation-failed",
    );
  }
  return response;
}
