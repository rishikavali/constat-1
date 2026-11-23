import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";
import { sameOriginRedirect } from "@/lib/same-origin-redirect";
import { isSummaryRoute, isWorkspaceSiteId, workspaceHome } from "@/lib/workspace-access";
import type { Database } from "./database.types";

const PUBLIC_ROUTES = new Set(["/", "/login", "/forgot-password", "/reset-password", "/api/account/password", "/demo-login", "/signup", "/signup/employee", "/pricing", "/policies/terms", "/policies/privacy", "/policies/support", "/policies/cancellation-refunds"]);

function isPublicRoute(pathname: string) {
  return (
    PUBLIC_ROUTES.has(pathname) ||
    pathname === "/buy" ||
    pathname.startsWith("/buy/") ||
    pathname === "/subscribe" ||
    pathname === "/subscribe/complete" ||
    pathname === "/signup/paid" ||
    pathname.startsWith("/api/registration/") ||
    pathname.startsWith("/auth/")
  );
}

function redirectWithSessionCookies(
  request: NextRequest,
  response: NextResponse,
  destination: string,
) {
  const redirect = sameOriginRedirect(request, destination);
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  for (const header of ["cache-control", "expires", "pragma"]) {
    const value = response.headers.get(header);
    if (value) redirect.headers.set(header, value);
  }
  return redirect;
}

export async function updateSession(request: NextRequest) {
  // Machine-to-machine endpoint: it authenticates the raw body itself, not a
  // browser session. Exact path only; all other API routes retain session checks.
  if (["/api/razorpay/test-webhook", "/api/razorpay/test-reconcile", "/api/razorpay/live-webhook", "/api/razorpay/live-reconcile", "/api/sites/lifecycle-expiry"].includes(request.nextUrl.pathname)) return NextResponse.next();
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

  // A signed JWT can outlive a dashboard-deleted Auth account. Ask Auth for the
  // current user so an old cookie cannot keep opening protected routes.
  const { data: { user } } = await supabase.auth.getUser();
  const isAuthenticated = Boolean(user?.id);
  const isDemo = request.cookies.get(DEMO_MODE_COOKIE)?.value === "1";
  const pathname = request.nextUrl.pathname;

  if (isDemo && pathname.startsWith("/api/razorpay/")) {
    return NextResponse.json({ error: "Billing is unavailable in the demo." }, { status: 403 });
  }

  if (!isPublicRoute(pathname) && !isAuthenticated && !isDemo) {
    const search = new URLSearchParams({ next: pathname });
    return redirectWithSessionCookies(
      request,
      response,
      `/login?${search.toString()}`,
    );
  }

  if (user && isSummaryRoute(pathname)) {
    const site = request.nextUrl.searchParams.get("reportSite");
    const membership = await supabase.from("organization_memberships")
      .select("id, organizations!inner(status)")
      .eq("profile_id", user.id).eq("status", "approved").eq("organizations.status", "active")
      .or("role.eq.super_admin,can_view_summaries.eq.true").limit(1).maybeSingle();
    const siteAccess = site === null ? true : isWorkspaceSiteId(site) &&
      (await supabase.rpc("can_view_site_summaries", { target_project_id: site })).data === true;
    response.headers.set("Cache-Control", "private, no-store");
    if (!membership.data || !siteAccess) {
      const dailyQuery = new URLSearchParams();
      if (site) dailyQuery.set("reportSite", site);
      const day = request.nextUrl.searchParams.get("reportDate");
      if (day) dailyQuery.set("reportDate", day);
      const query = dailyQuery.toString();
      return redirectWithSessionCookies(request, response, workspaceHome(false) + (query ? "?" + query : ""));
    }
  }

  if ((pathname === "/login" || pathname === "/signup" || pathname === "/signup/employee") && (isAuthenticated || isDemo)) {
    return redirectWithSessionCookies(request, response, "/dashboard");
  }

  return response;
}
