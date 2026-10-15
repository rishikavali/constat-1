import "server-only";
import { createClient as createBackendClient } from "@supabase/supabase-js";
import { createClient } from "./supabase/server";
import type { Database } from "./supabase/database.types";
import { isCalendarDay, kolkataDay } from "./dashboard-date-range";

export class SiteDateBoundaryError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Read existing site metadata and verified entitlement evidence. No provider or settlement calls. */
export async function siteDashboardDateBoundary(projectId: string) {
  const userClient = await createClient();
  // These session-scoped reads enforce RLS independently and can overlap. The
  // privileged reader is created only after user, site and paid access checks pass.
  const [identity, projectResult, accessResult, modeResult] = await Promise.all(
    [
      userClient.auth.getUser(),
      userClient
        .from("projects")
        .select("organization_id, requires_payment, start_date")
        .eq("id", projectId)
        .maybeSingle(),
      userClient.rpc("project_billing_access_status", {
        target_project_id: projectId,
      }),
      userClient.rpc("billing_runtime_mode"),
    ],
  );
  if (identity.error || !identity.data.user)
    throw new SiteDateBoundaryError("Sign in to view this site.", 401);
  const { data: project, error: projectError } = projectResult;
  if (projectError)
    throw new SiteDateBoundaryError("Site dates could not be loaded.", 503);
  if (!project)
    throw new SiteDateBoundaryError("Site access is not available.", 403);
  const { data: access, error: accessError } = accessResult;
  if (accessError || !["covered", "legacy", "completed", "history"].includes(access ?? ""))
    throw new SiteDateBoundaryError(
      "Site access is not available.",
      accessError && accessError.code !== "42501" ? 503 : 403,
    );
  const { data: mode, error: modeError } = modeResult;
  if (modeError || (mode !== "test" && mode !== "live"))
    throw new SiteDateBoundaryError("Site dates could not be loaded.", 503);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new SiteDateBoundaryError("Site dates could not be loaded.", 503);
  const db = createBackendClient<Database>(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  // Include all historical bindings; filtering to the latest subscription would lose the first period.
  const { data: links, error: linkError } = await db
    .from(`razorpay_${mode}_subscription_sites`)
    .select("link_id")
    .eq("project_id", projectId)
    .eq("organization_id", project.organization_id);
  if (linkError)
    throw new SiteDateBoundaryError("Site dates could not be loaded.", 503);
  let firstStart: string | null = null;
  if (links?.length) {
    const { data: period, error } = await db
      .from(`razorpay_${mode}_entitlement_periods`)
      .select("period_start")
      .eq("organization_id", project.organization_id)
      .in(
        "link_id",
        links.map((link) => link.link_id),
      )
      .lte("period_start", new Date().toISOString())
      .order("period_start", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error)
      throw new SiteDateBoundaryError("Site dates could not be loaded.", 503);
    firstStart = period?.period_start ?? null;
  }
  // A later refund or renewal does not change when historical paid access first began.
  if (firstStart)
    return {
      minimumDate: kolkataDay(firstStart),
      basis: "first_verified_paid_period" as const,
    };
  // Legacy sites predate paid access. Use their own existing calendar start date,
  // explicitly distinguished from payment evidence. Never use this for a paid site
  // or when the entitlement query failed, and never return an unrestricted null.
  if (
    !project.requires_payment &&
    access === "legacy" &&
    project.start_date !== null &&
    isCalendarDay(project.start_date) &&
    project.start_date <= kolkataDay()
  )
    return {
      minimumDate: project.start_date,
      basis: "legacy_site_start" as const,
    };
  throw new SiteDateBoundaryError(
    "The site's date boundary could not be verified.",
    503,
  );
}
