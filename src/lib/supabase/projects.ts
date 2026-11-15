import { siteUpdatePayload, type ProjectInput } from "@/lib/project-entry";
import type { createClient } from "./client";
import { projectAssignmentRestriction, renewalState } from "@/lib/site-renewal";

export async function saveProjectAssignment(
  client: ReturnType<typeof createClient>,
  input: { organizationId: string; projectId: string; profileId: string; enabled: boolean; actorId: string | null; existingId?: string },
) {
  // Recheck the row's site at save time, including forms opened before expiry.
  // RLS remains the authority if access changes between this check and the write.
  const access = await client.rpc("project_renewal_status", { target_project_id: input.projectId });
  if (access.error) throw new Error("This site's access could not be checked. No assignment was changed. Please retry.");
  const restriction = projectAssignmentRestriction(renewalState(access.data, input.projectId));
  if (restriction) throw new Error(restriction);
  const status = input.enabled ? "active" : "revoked";
  const query = input.existingId
    ? client.from("project_memberships").update({ status, granted_at: new Date().toISOString() })
      .eq("id", input.existingId).eq("organization_id", input.organizationId)
      .eq("project_id", input.projectId).eq("profile_id", input.profileId)
    : client.from("project_memberships").insert({ organization_id: input.organizationId,
      project_id: input.projectId, profile_id: input.profileId, status, granted_by: input.actorId,
      tracking_metric_ids: [], tracking_view_metric_ids: [] });
  const result = await query.select("id").maybeSingle();
  if (result.error || !result.data) throw new Error("Project access was not saved. Check that you are the company Super Admin and this site has writable access, then reload and retry.");
}

export async function updateSiteDetails(
  client: ReturnType<typeof createClient>,
  project: { id: string; organization_id: string },
  input: ProjectInput,
) {
  // Update only editable details. Never send identity, legacy name or billing fields.
  const { data, error } = await client.from("projects")
    .update(siteUpdatePayload(input))
    .eq("id", project.id)
    .eq("organization_id", project.organization_id)
    .neq("status", "completed")
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("This site could not be edited. Check that you are its company Super Admin and the site has writable access, then reload and try again.");
}
