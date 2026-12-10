import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { emptyDatabase } from "@/lib/models";
import { employeeViewMetricIds, permittedTrackingItems } from "@/lib/tracking-access";
import { expandWorkSheetGrant, WHOLE_WORK_SHEET } from "@/lib/whole-work-sheet-access";
import { workspaceTrackingItems } from "@/lib/tracking-workspace";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { isWorkspaceSiteId } from "@/lib/workspace-access";
import { readAllRows } from "./read-all";
import { attendanceFromRow, customDefinitionFromRow, customEntryFromRow, labourFromRow,
  trackingWorkspaceFromRow, versionedEntryFromRow, workItemRateEventFromRow } from "./operations";
import { machineFromRow } from "./machinery";

const dailyMetrics = ["attendance", "labour", "daily-machinery-usage", "daily-work-notes"];

/** Load the permitted date with the caller's RLS identity. The API only sends
 * the derived card or report. Rates are read for permitted reports only. */
export async function readDailySite(supabase: SupabaseClient<Database>, actorId: string, siteId: string, day: string, forReport: boolean) {
  const project = await supabase.from("projects").select("*").eq("id", siteId).maybeSingle();
  if (project.error) throw project.error;
  if (!project.data) return null;
  const site = project.data;
  const companyId = site.organization_id;
  const [membership, billing] = await Promise.all([
    supabase.from("organization_memberships").select("role,can_view_summaries").eq("organization_id", companyId)
      .eq("profile_id", actorId).eq("status", "approved").maybeSingle(),
    supabase.rpc("project_billing_access_status", { target_project_id: siteId }),
  ]);
  if (membership.error) throw membership.error;
  if (!membership.data || billing.error?.code === "42501") return null;
  if (billing.error) throw billing.error;
  if (!["legacy", "covered", "completed", "history"].includes(billing.data)) return null;
  if (forReport) {
    const allowed = await supabase.rpc("can_view_site_summaries", { target_project_id: siteId });
    if (allowed.error) throw allowed.error;
    if (!allowed.data) return null;
  }

  let viewIds: readonly string[] | null = null;
  let canViewWorkValues = forReport && membership.data.role === "super_admin";
  if (membership.data.role !== "super_admin") {
    const assignment = await supabase.from("project_memberships").select("*")
      .eq("organization_id", companyId).eq("project_id", siteId).eq("profile_id", actorId)
      .eq("status", "active").maybeSingle();
    if (assignment.error) throw assignment.error;
    if (!assignment.data) return null;
    viewIds = employeeViewMetricIds([assignment.data], companyId, siteId, actorId);
    canViewWorkValues = forReport && membership.data.can_view_summaries && assignment.data.view_work_values;
  }
  const db = emptyDatabase();
  db.projects = [{ id: site.id, companyId, name: site.name, siteName: site.site_name, location: site.location,
    legacyMaterialDefaults: site.legacy_material_defaults,
    description: site.description ?? "", startDate: site.start_date ?? "", nextAccountNumber: 1,
    status: site.status === "completed" ? "Completed" : site.status === "on_hold" ? "On Hold" : "Active",
    createdAt: site.created_at, updatedAt: site.updated_at }];
  return readPermittedDailySite(supabase, { siteId, companyId, viewIds, canViewWorkValues }, day, db);
}

/** Call only after checking the site's billing status, membership and assignment. */
export async function readPermittedDailySite(supabase: SupabaseClient<Database>, {
  siteId, companyId, viewIds, canViewWorkValues = false, trackingWorkspace,
}: {
  siteId: string; companyId: string; viewIds: readonly string[] | null; canViewWorkValues?: boolean;
  trackingWorkspace?: Database["public"]["Tables"]["project_tracking_workspaces"]["Row"] | null;
}, day: string, db = emptyDatabase()) {
  if (viewIds?.length === 0) return { db, viewIds, canViewWorkValues };

  const customIds = viewIds?.includes(WHOLE_WORK_SHEET) ? undefined
    : viewIds?.filter(metric => metric.startsWith("custom:")).map(metric => metric.slice(7)).filter(isWorkspaceSiteId);
  const [workspace, definitions] = await Promise.all([
    trackingWorkspace === undefined
      ? readAllRows((from, to) => supabase.from("project_tracking_workspaces").select("*", { count: "exact" })
        .eq("organization_id", companyId).eq("project_id", siteId).order("id").range(from, to))
      : { data: trackingWorkspace ? [trackingWorkspace] : [] },
    !customIds || customIds.length ? readAllRows((from, to) => {
      const query = supabase.from("custom_tracking_definitions").select("*", { count: "exact" })
        .eq("organization_id", companyId).eq("project_id", siteId);
      return (customIds ? query.in("id", customIds) : query).order("id").range(from, to);
    }) : { data: [] },
  ]);
  db.trackingWorkspaces = workspace.data.map(trackingWorkspaceFromRow);
  db.customTrackingDefinitions = definitions.data.map(customDefinitionFromRow);
  viewIds = expandWorkSheetGrant(viewIds, db, siteId);
  const allowedMetrics = permittedTrackingItems(workspaceTrackingItems(db, siteId), viewIds).map(metric => metric.id);
  const allowedDaily = dailyMetrics.filter(metric => allowedMetrics.includes(metric));
  const workItems = visibleWorkItems(db, siteId, viewIds).map(item => item.definition.id);
  const [entries, attendance, labour, work, rates] = await Promise.all([
    allowedDaily.length ? readAllRows((from, to) => supabase.from("default_tracking_entries").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", siteId).eq("record_date", day)
      .in("metric_id", allowedDaily).order("id").range(from, to)) : { data: [] },
    allowedDaily.includes("attendance") ? readAllRows((from, to) => supabase.from("technical_attendance").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", siteId).eq("record_date", day).order("id").range(from, to)) : { data: [] },
    allowedDaily.includes("labour") ? readAllRows((from, to) => supabase.from("labour_attendance").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", siteId).eq("record_date", day).order("id").range(from, to)) : { data: [] },
    workItems.length ? readAllRows((from, to) => supabase.from("custom_tracking_entries").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", siteId).eq("record_date", day)
      .in("definition_id", workItems).order("id").range(from, to)) : { data: [] },
    canViewWorkValues && workItems.length ? readAllRows((from, to) => supabase.from("work_item_rate_events").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", siteId)
      .in("definition_id", workItems).order("id").range(from, to)) : { data: [], error: null },
  ]);
  if (rates.error) throw rates.error;
  db.defaultTrackingEntries = entries.data.map(versionedEntryFromRow);
  db.attendance = attendance.data.map(attendanceFromRow);
  db.labour = labour.data.map(labourFromRow);
  db.customTrackingEntries = work.data.map(customEntryFromRow);
  db.workItemRateEvents = rates.data.map(workItemRateEventFromRow);

  const machineIds = [...new Set(db.defaultTrackingEntries.filter(row => row.metricId === "daily-machinery-usage")
    .map(row => row.values.machineId).filter(isWorkspaceSiteId))];
  if (!machineIds.length) return { db, viewIds, canViewWorkValues };
  if (viewIds !== null && !viewIds.includes("machinery")) {
    // A usage grant already permits these fleet names, without exposing machine records.
    const { data } = await supabase.rpc("daily_usage_fleet", { target_project_id: siteId }).in("id", machineIds);
    return { db, viewIds, canViewWorkValues, fleetNames: new Map(data?.map(row => [row.id, row.name])) };
  }
  const [machines, machineEntries] = await Promise.all([
    readAllRows((from, to) => supabase.from("machines").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", siteId).in("id", machineIds).order("id").range(from, to)),
    readAllRows((from, to) => supabase.from("default_tracking_entries").select("*", { count: "exact" })
      .eq("organization_id", companyId).eq("project_id", siteId).eq("metric_id", "machinery")
      .in("id", machineIds).order("id").range(from, to)),
  ]);
  db.machines = machines.data.map(machineFromRow);
  db.defaultTrackingEntries.push(...machineEntries.data.map(versionedEntryFromRow));
  return { db, viewIds, canViewWorkValues };
}
