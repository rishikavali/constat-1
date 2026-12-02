import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

export type TrackingGrants = { viewIds: string[]; editIds: string[]; viewWorkValues: boolean };

export async function saveTrackingAccess(client: SupabaseClient<Database>,
  scope: { assignmentId: string; companyId: string; projectId: string; profileId: string },
  opened: TrackingGrants, next: TrackingGrants): Promise<TrackingGrants> {
  const result = await client.from("project_memberships")
    .update({ tracking_metric_ids: next.editIds, tracking_view_metric_ids: next.viewIds, view_work_values: next.viewWorkValues })
    .eq("id", scope.assignmentId).eq("organization_id", scope.companyId)
    .eq("project_id", scope.projectId).eq("profile_id", scope.profileId).eq("status", "active")
    // Compare sets atomically so another administrator's save is not silently
    // overwritten. PostgREST serializes and escapes these array filters.
    .contains("tracking_metric_ids", opened.editIds).containedBy("tracking_metric_ids", opened.editIds)
    .contains("tracking_view_metric_ids", opened.viewIds).containedBy("tracking_view_metric_ids", opened.viewIds)
    .eq("view_work_values", opened.viewWorkValues)
    .select("tracking_metric_ids,tracking_view_metric_ids,view_work_values").maybeSingle();
  if (result.error) throw new Error(result.error.message);
  if (!result.data) throw new Error("Tracking access changed or this assignment is no longer available. Reopen Tracking access to review the latest permissions before saving.");
  return { editIds: result.data.tracking_metric_ids, viewIds: result.data.tracking_view_metric_ids,
    viewWorkValues: result.data.view_work_values };
}
