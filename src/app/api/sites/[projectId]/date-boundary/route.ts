import { NextResponse } from "next/server";
import {
  siteDashboardDateBoundary,
  SiteDateBoundaryError,
} from "@/lib/site-paid-access-date";

export const runtime = "nodejs";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const headers = { "Cache-Control": "private, no-store" };
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      projectId,
    )
  )
    return NextResponse.json(
      { error: "Invalid site." },
      { status: 400, headers },
    );
  try {
    const boundary = await siteDashboardDateBoundary(projectId);
    return NextResponse.json({ projectId, ...boundary }, { headers });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof SiteDateBoundaryError
            ? error.message
            : "Site dates could not be loaded.",
      },
      {
        status: error instanceof SiteDateBoundaryError ? error.status : 503,
        headers,
      },
    );
  }
}
