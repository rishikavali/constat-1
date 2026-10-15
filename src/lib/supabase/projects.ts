import { siteUpdatePayload, type ProjectInput } from "@/lib/project-entry";
import type { createClient } from "./client";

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
