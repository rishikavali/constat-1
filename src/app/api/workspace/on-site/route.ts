import { NextResponse, type NextRequest } from "next/server";
import { isCalendarDay } from "@/lib/dashboard-date-range";
import { dailyReportActivity } from "@/lib/daily-report";
import { prepareDailySiteReport } from "@/lib/site-reports";
import { createClient } from "@/lib/supabase/server";
import { readDailySite } from "@/lib/supabase/on-site";
import { isWorkspaceSiteId } from "@/lib/workspace-access";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  const params = request.nextUrl.searchParams;
  const siteId = params.get("siteId");
  const day = params.get("date");
  const forReport = params.get("view") === "report";
  if (!isWorkspaceSiteId(siteId) || !day || !isCalendarDay(day))
    return NextResponse.json({ error: "Choose a valid site and date." }, { status: 400, headers });

  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sign in to view site activity." }, { status: 401, headers });
    const site = await readDailySite(supabase, user.id, siteId, day, forReport);
    if (!site) return NextResponse.json({
      error: forReport ? "You don’t have access to the daily site report for this site." : "This site is unavailable.",
    }, { status: 403, headers });

    return NextResponse.json(forReport
      ? prepareDailySiteReport(site.db, siteId, day, site.viewIds, site.fleetNames, site.canViewWorkValues)
      : dailyReportActivity(site.db, siteId, day, site.viewIds, site.fleetNames), { headers });
  } catch {
    return NextResponse.json({ error: "Site activity could not be loaded. Try again." }, { status: 503, headers });
  }
}
