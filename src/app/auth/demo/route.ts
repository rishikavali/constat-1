import { NextResponse, type NextRequest } from "next/server";
import { DEMO_MODE_COOKIE } from "@/lib/auth-mode";
import { createClient } from "@/lib/supabase/server";

function sameOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data.session)
      return NextResponse.json({ error: "Sign out before opening the sample workspace." }, { status: 409 });
  } catch {
    return NextResponse.json({ error: "Account status is unavailable." }, { status: 503 });
  }

  const response = NextResponse.json({ demo: true });
  response.cookies.set(DEMO_MODE_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return response;
}

export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }

  const response = NextResponse.json({ demo: false });
  response.cookies.set(DEMO_MODE_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
