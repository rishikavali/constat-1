import { NextResponse } from "next/server";
import { siteStartDates } from "@/lib/site-start-date-server";
export const runtime = "nodejs";
export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const headers = { "Cache-Control": "private, no-store" };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId)) return NextResponse.json({ error: "Invalid company." }, { status: 400, headers });
  try { return NextResponse.json(await siteStartDates(organizationId), { headers }); }
  catch { return NextResponse.json({ error: "First-payment dates could not be checked." }, { status: 503, headers }); }
}
