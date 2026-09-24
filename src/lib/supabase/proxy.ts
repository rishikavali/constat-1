import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";
import type { Database } from "./database.types";

const PUBLIC_ROUTES = new Set(["/", "/login", "/signup", "/pricing"]);

function isPublicRoute(pathname: string) {
  return (
    PUBLIC_ROUTES.has(pathname) ||
    pathname === "/buy" ||
    pathname.startsWith("/buy/") ||
    pathname.startsWith("/auth/")
  );
}

function redirectWithSessionCookies(
  request: NextRequest,
  response: NextResponse,
  pathname: string,
) {
  const redirect = NextResponse.redirect(new URL(pathname, request.url));
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = response.headers.get(header);
    if (value) redirect.headers.set(header, value);
  }
  return redirect;
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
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

  const { data } = await supabase.auth.getClaims();
  const isAuthenticated = Boolean(data?.claims?.sub);
  const isDemo = request.cookies.get(DEMO_MODE_COOKIE)?.value === "1";
  const pathname = request.nextUrl.pathname;

  if (!isPublicRoute(pathname) && !isAuthenticated && !isDemo) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    const redirect = redirectWithSessionCookies(request, response, loginUrl.pathname);
    redirect.headers.set("location", loginUrl.toString());
    return redirect;
  }

  if ((pathname === "/login" || pathname === "/signup") && (isAuthenticated || isDemo)) {
    return redirectWithSessionCookies(request, response, "/dashboard");
  }

  return response;
}
