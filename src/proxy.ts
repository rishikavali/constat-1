import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { canonicalRedirect } from "@/lib/canonical-host";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const canonical = await canonicalRedirect(request);
  if (canonical) return canonical;
  if (process.env.NODE_ENV === "development" && request.nextUrl.pathname === "/interaction-preview") {
    return NextResponse.next();
  }
  return updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
